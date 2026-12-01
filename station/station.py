#!/usr/bin/env python3
"""Local resale station service; Python standard library; CAN receive only."""
import argparse, base64, csv, io, json, sqlite3, threading, time, uuid, secrets, hashlib, zipfile, bisect
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import build_opener,ProxyHandler
from urllib.parse import urlparse,parse_qs,unquote
from inspection import (PROFILE,STEPS,Check,controls,decode_frame,PHOTO_SLOTS,BOARD_FIELDS,
 warranty_status,estimate_capacity,charger_health,fault_summary,identity_summary,field_stats,photo_coverage,
 set_learned_sources,estimate_charge,assess_health,sort_photos)

FIELDS=['voltage','current','soc','odometer','mode','temp1','temp2','temp3','temp4','temp5','ambient','rpm','bms_soh','imbalance','delta_soc','balancing','charger_connected','range_display_km','display_fan','smart_eco','forced_eco','pdu_voltage','start_switch','kill_switch','storage_switch','indicator_center','seat_lock','charger_lock1','charger_lock2','nav_joystick']+['cell'+str(i) for i in range(1,15)]+['cell_soh'+str(i) for i in range(1,15)]+['cell_soc'+str(i) for i in range(1,15)]+['max_cell_soh','min_cell_soh','afe_die_temp','pack_current','eft_temp','eci_temp','sense_temp','derated_discharge_current','derated_charge_current','derated_regen_current','discharge_temp_limit','charge_cell_rule','charge_cmd_rate_limited','charge_post_quantizer','soe','soc_ekf','max_soc','min_soc_est','min_v1_est','min_v2_est','charger_output_voltage','charger_output_current','charger_input_voltage','charger_power_w','charger_fan1','charger_fan2','motor_current','motor_temp','controller_temp','throttle_output','throttle1','throttle3','humidity','bms_hw_version','bms_firmware','body_firmware','gateway_firmware','motor_firmware','battery_id','module_uptime_raw','imu_roll','imu_pitch','imu_yaw','imu_orientation','fault_bits','faults_seen','vin_can','scooter_id','bms_uptime_raw','imu_accel_x','imu_accel_y','imu_accel_z','park_assist_a','park_assist_b','board_temp_ref_v','vref2','vref3','mosfet_power_v','afe_vreg','charger_mode','charger_uid','charger_ack_nack','charger_nack_reason','charger_fw_version','charger_current_reference','charger_docv','charger_stop','charger_soc_limit','motor_mcu_temp','motor_controller_rpm','tc_rpm','diagnostic_frame']+['fault_active_'+str(i) for i in range(22)]

def canonical(obj):return json.dumps(obj,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()
def csvdata(rows,keys):
    f=io.StringIO(newline='');w=csv.DictWriter(f,fieldnames=keys,extrasaction='ignore');w.writeheader();w.writerows(rows);return f.getvalue()

class Station:
    def __init__(self,root,esp,run=True):
        root.mkdir(parents=True,exist_ok=True);self.db=sqlite3.connect(root/'station.sqlite3',check_same_thread=False)
        self.db.execute('pragma journal_mode=WAL');self.db.execute('pragma synchronous=FULL')
        self.db.executescript('''create table if not exists sessions(id text primary key,intake text,state text,report text);
        create table if not exists frames(session text,boot integer,seq integer,payload text,primary key(session,boot,seq));
        create table if not exists samples(session text,payload text);
        create table if not exists events(session text,payload text);
        create table if not exists fixes(session text,payload text);
        create table if not exists photos(id integer primary key autoincrement,session text,slot text,filename text,
          mime text,bytes integer,sha256 text,captured_ms real,data blob);''')
        self.db.execute("update sessions set state='interrupted' where state='recording'");self.db.commit()
        self.lock=threading.RLock();self.active=None;self.check=None;self.check_logged=False;self.results={};self.phase='stationary'
        self.latest={};self.boot=None;self.cursor=0;self.now_us=0;self.synced=0;self.mid=0;self.rtt=0;self.connected=False;self.error='Waiting for ESP32'
        self.count=0;self.lost=0;self.counters={};self.raw_by_id={};self.charger_test=None;self.learned={};self.esp=esp;self.opener=build_opener(ProxyHandler({}));self.token=secrets.token_urlsafe(24)
        if run:threading.Thread(target=self.worker,daemon=True).start()
    def event(self,kind,**kw):
        if self.active:self.db.execute('insert into events values(?,?)',(self.active,json.dumps({'type':kind,'epoch_ms':time.time()*1000,**kw})))
    def feed(self,boot,f,wall):
        if self.active:
            self.db.execute('insert or ignore into frames values(?,?,?,?)',(self.active,boot,f['seq'],json.dumps(f)))
            if self.check:self.check.observe(boot,f,wall)
        if f['ext'] or f['rtr']:return
        if f['id'] in self.raw_by_id or len(self.raw_by_id)<512:
            prev=self.raw_by_id.get(f['id'])
            self.raw_by_id[f['id']]={'data':list(f['data'][:f['dlc']]),'dlc':f['dlc'],'t':f['t'],
                                     'count':(prev['count']+1) if prev else 1}
        vals=decode_frame(f['id'],f['data'])
        for k,v in vals.items():self.latest[k]={'value':v,'t':f['t'],'seq':f['seq'],'boot':boot}
    def snapshot(self):
        now=self.now_us+max(0,time.monotonic()-self.synced)*1e6
        vals={}
        for k,v in self.latest.items():
            age=max(0,(now-v['t'])/1000);vals[k]={'value':v['value'],'age_ms':round(age),'fresh':self.connected and age<=1500}
        return vals
    def poll(self):
        start=time.time()*1000
        with self.opener.open(self.esp+'/frames?since='+str(self.cursor),timeout=2) as r:j=json.loads(r.read(150000))
        end=time.time()*1000
        if not all(k in j for k in ['boot','now_us','next','cursor','frames','lost','missed','overrun','bus_errors']):raise ValueError('Wrong ESP32 firmware; install StationBridge')
        with self.lock:
            if self.boot is not None and j['boot']!=self.boot:
                self.event('esp_restart');self.latest={}
                if self.check:self.check.fail('ESP32 restarted; retry this check')
                # Discard old cursor once; subsequent request starts at current head.
                self.cursor=j['next'];self.boot=j['boot'];self.db.commit();return
            self.boot=j['boot'];self.now_us=j['now_us'];self.synced=time.monotonic();self.mid=(start+end)/2;self.rtt=end-start;self.connected=True;self.error=''
            self.counters={k:j[k] for k in ['missed','overrun','bus_errors']}
            if j['lost']:
                self.lost+=j['lost'];self.event('transport_gap',frames=j['lost'])
            for a in j['frames']:
                if len(a)<6:raise ValueError('Invalid frame')
                f={'seq':a[0],'t':a[1],'id':a[2],'ext':bool(a[3]),'rtr':bool(a[4]),'dlc':a[5],'data':a[6:]}
                self.feed(j['boot'],f,self.mid-(j['now_us']-f['t'])/1000)
            self.cursor=j['cursor'];self.db.commit()
    def worker(self):
        next_sample=time.monotonic()
        while True:
            try:self.poll()
            except Exception as e:
                with self.lock:self.db.rollback();self.connected=False;self.error=str(e)
            with self.lock:
                if self.check:
                    self.check.tick()
                    if self.check.status!='running' and not self.check_logged:
                        self.event('check_result',result=self.check.result());self.check_logged=True;self.db.commit()
                if self.active and time.monotonic()>=next_sample:
                    snap={'epoch_ms':time.time()*1000,'esp_boot':self.boot,'capture_phase':self.phase,'signals':self.snapshot(),
                          'counters':self.counters,'transport_lost_total':self.lost,'http_round_trip_ms':self.rtt,'connected':self.connected}
                    self.db.execute('insert into samples values(?,?)',(self.active,json.dumps(snap)));self.db.commit();self.count+=1
                    next_sample=time.monotonic()+.1
            time.sleep(.05)
    def intake(self,data):
        with self.lock:
            if self.active:raise ValueError('Finish the current inspection before starting another')
            if data.get('profile_id')!=PROFILE['id']:raise ValueError('Live diagnostics are not mapped for this vehicle')
            for k in ['owner_name','registration','technician','station']:
                if not str(data.get(k,'')).strip():raise ValueError('Complete '+k.replace('_',' '))
            if not data.get('consent'):raise ValueError('Record owner consent first')
            sid='VC-'+time.strftime('%Y%m%d')+'-'+uuid.uuid4().hex[:8].upper()
            data.update(session_id=sid,started_ms=time.time()*1000,profile=PROFILE,initial_counters=self.counters.copy(),initial_transport_lost=self.lost)
            self.db.execute('insert into sessions values(?,?,?,null)',(sid,json.dumps(data),'recording'));self.db.commit()
            self.active=sid;self.results={};self.check=None;self.phase='stationary';self.count=0;self.charger_test=None;self.event('intake');self.db.commit();return sid
    def begin(self,step_id):
        with self.lock:
            if not self.active:raise ValueError('Start an inspection first')
            if not self.connected:raise ValueError('Connect the ESP32 before a live check')
            step=next((s for s in STEPS if s['id']==step_id),None)
            if not step:raise ValueError('Unknown check')
            if self.check and self.check.status=='running':raise ValueError('Complete or skip the current check')
            if self.check:self.results[self.check.step['id']]=self.check.result()
            self.check=Check(step,self.boot,max(-1,self.cursor-1),after_us=int(self.now_us+max(0,time.monotonic()-self.synced)*1e6));self.check_logged=False;self.event('check_started',step_id=step_id);self.db.commit()
    def skip(self,step_id,reason):
        with self.lock:
            if not self.active:raise ValueError('No inspection active')
            if not reason.strip():raise ValueError('A reason is required')
            step=next(s for s in STEPS if s['id']==step_id)
            if self.check and self.check.status=='running' and self.check.step['id']!=step_id:raise ValueError('Finish the active check first')
            self.results[step_id]={'id':step_id,'title':step['title'],'signal':step['signal'],'status':'not_observed','phase':'done','reason':reason,'evidence':[]}
            if self.check and self.check.step['id']==step_id:self.check=None
            self.event('check_skipped',step_id=step_id,reason=reason);self.db.commit()
    def all_results(self):
        out=self.results.copy()
        if self.check:out[self.check.step['id']]=self.check.result()
        return out
    def finish(self,manual,notes):
        with self.lock:
            if not self.active:raise ValueError('No active inspection')
            results=self.all_results()
            if any(results.get(s['id'],{}).get('status') not in ('observed','not_observed') for s in STEPS):raise ValueError('Attempt each check or record why it was not observed')
            for k in ['tyres','brakes','lights','battery_casing','wiring']:
                if manual.get(k) not in ['acceptable','attention','not_inspected']:raise ValueError('Complete manual inspection field '+k)
            sid=self.active;intake=json.loads(self.db.execute('select intake from sessions where id=?',(sid,)).fetchone()[0])
            snap=self.snapshot()
            missing=[k for k in ['voltage','current','soc','odometer'] if not snap.get(k,{}).get('fresh',False)]
            deltas={k:self.counters.get(k,0)-intake.get('initial_counters',{}).get(k,0) for k in ['missed','overrun','bus_errors']}
            gaps=self.lost-intake.get('initial_transport_lost',0)
            samples=[json.loads(x) for x, in self.db.execute('select payload from samples where session=?',(sid,))]
            photos=sort_photos([{k:v for k,v in p.items() if k not in ('key','data_b64')} for p in self.photos(sid,with_data=False)])
            coverage=photo_coverage(photos)
            capacity=estimate_capacity(samples,PROFILE.get('nameplate_kwh',2.9))
            odo=snap.get('odometer',{});warranty=warranty_status(intake,odo.get('value') if odo.get('fresh') else None)
            faults=fault_summary(samples,snap);charger=charger_health(samples,snap,self.charger_test)
            identity=identity_summary(snap);board=field_stats(samples,BOARD_FIELDS)
            charge=estimate_charge(samples,snap,PROFILE.get('nameplate_kwh',2.9))
            health=assess_health(samples,snap,capacity,PROFILE.get('nameplate_kwh',2.9))
            report={'quality':{'missing_or_stale_essential_signals':missing,'can_counter_increases':deltas,'transport_gaps':gaps,
                               'active_fault_count':faults['active_count'],'fault_frame_received':faults['frame_received'],
                               'capacity_status':capacity['status'],'charger_tested':charger['tested'],'health_grade':health['grade'],
                               'health_confidence':health['confidence'],'charge_estimate_basis':charge['best_estimate_basis'],
                               'learned_signal_positions':sorted(self.learned),
                               'key_photo_coverage':coverage['complete_key_coverage'],
                               'key_photos_missing':coverage['key_missing']},
                    'battery_capacity':capacity,'battery_warranty':warranty,'faults':faults,'charger_health':charger,
                    'identity':identity,'bms_board_diagnostics':board,'charge_level':charge,'battery_health':health,
                    'photos':photos,'photo_coverage':coverage,'schema':'voltcheck-inspection-v1','session_id':sid,'intake':intake,'finished_ms':time.time()*1000,
                    'checks':list(results.values()),'manual':manual,'technician_notes':notes,'snapshot':snap,'samples':self.count,
                    'can_counters_final':self.counters.copy(),'transport_lost_total_final':self.lost,
                    'status':'observations_complete' if all(r['status']=='observed' for r in results.values()) and all(v=='acceptable' for v in manual.values()) and not missing and not gaps and not any(deltas.values()) and faults['active_count']==0 else 'attention_or_incomplete',
                    'scope':'Reference-decoded CAN switch observations and technician checks only. No OEM approval, battery capacity certification or roadworthiness certification.',
                    'range':{'city_km':None,'highway_km':None,'mixed_km':None,'reason':'No validated range model attached. Stationary checks do not establish riding consumption.'}}
            # Freeze evidence and digest at finalization, then retain original samples separately.
            report['evidence_payload_json']=canonical(report).decode()
            report['evidence_sha256']=hashlib.sha256(report['evidence_payload_json'].encode()).hexdigest()
            self.event('finalized',evidence_sha256=report['evidence_sha256'])
            self.db.execute('update sessions set state=?,report=? where id=?',('finalized',json.dumps(report),sid));self.db.commit();self.active=None;self.check=None
            return report
    def add_photo(self,slot,data,captured_ms=None,mime='image/jpeg'):
        with self.lock:
            if not self.active:raise ValueError('Start an inspection first')
            if not any(x['id']==slot for x in PHOTO_SLOTS):raise ValueError('Unknown photo slot')
            if not data:raise ValueError('Empty image')
            if len(data)>8*1024*1024:raise ValueError('Image is larger than 8 MB after downscaling')
            captured_ms=float(captured_ms or time.time()*1000)
            filename=f'{slot}-{int(captured_ms)}.jpg'
            digest=hashlib.sha256(data).hexdigest()
            self.db.execute('delete from photos where session=? and slot=?',(self.active,slot))
            self.db.execute('insert into photos(session,slot,filename,mime,bytes,sha256,captured_ms,data) values(?,?,?,?,?,?,?,?)',
                            (self.active,slot,filename,mime,len(data),digest,captured_ms,data))
            self.event('photo_captured',slot=slot,filename=filename,sha256=digest,bytes=len(data))
            self.db.commit()
            return {'ok':True,'slot':slot,'filename':filename,'sha256':digest,'bytes':len(data)}
    def photos(self,sid,with_data=True):
        rows=self.db.execute('select id,slot,filename,mime,bytes,sha256,captured_ms,data from photos where session=? order by slot,captured_ms',(sid,)).fetchall()
        out=[]
        for pid,slot,fn,mime,size,digest,cms,blob in rows:
            rec={'key':pid,'slot':slot,'filename':fn,'mime':mime,'bytes':size,'sha256':digest,'captured_ms':cms}
            if with_data:rec['data_b64']=base64.b64encode(blob).decode()
            out.append(rec)
        return out
    def remove_photo(self,key):
        with self.lock:
            if not self.active:raise ValueError('Start an inspection first')
            row=self.db.execute('select slot,filename,sha256 from photos where id=? and session=?',(key,self.active)).fetchone()
            if not row:raise ValueError('Photograph not found')
            self.db.execute('delete from photos where id=?',(key,))
            self.event('photo_removed',slot=row[0],filename=row[1],sha256=row[2]);self.db.commit()
            return {'ok':True}
    def raw(self):
        with self.lock:
            now=self.now_us+max(0,time.monotonic()-self.synced)*1e6
            return {'connected':self.connected,'captured_ms':time.time()*1000,
                    'ids':{str(k):{'data':v['data'],'dlc':v['dlc'],'count':v['count'],
                                   'age_ms':round(max(0,(now-v['t'])/1000))} for k,v in self.raw_by_id.items()}}
    def report(self,sid):
        row=self.db.execute('select report from sessions where id=?',(sid,)).fetchone()
        if not row or not row[0]:raise ValueError('Finalized report not found')
        return json.loads(row[0])
    def status(self):
        with self.lock:
            if self.check:self.check.tick()
            rows=[{'id':x,'state':s,'registration':json.loads(i).get('registration',''),'owner':json.loads(i).get('owner_name','')} for x,s,i in self.db.execute('select id,state,intake from sessions order by rowid desc limit 50')]
            intake=json.loads(self.db.execute('select intake from sessions where id=?',(self.active,)).fetchone()[0]) if self.active else None
            return {'intake':intake,'local_service':True,'connected':self.connected,'error':self.error,'active':self.active,'profile':PROFILE,'steps':STEPS,
                    'signals':self.snapshot(),'checks':self.all_results(),'phase':self.phase,'charger_test':self.charger_test,'learned':self.learned,'samples':self.count,'counters':self.counters,'lost':self.lost,'sessions':rows}
    def export(self,sid):
        with self.lock:
            row=self.db.execute('select intake,state,report from sessions where id=?',(sid,)).fetchone()
            if not row:raise ValueError('Unknown inspection')
            intake=self.db.execute('select intake,state,report from sessions where id=?',(sid,)).fetchone()
            if not row:raise ValueError('Unknown inspection')
            intake=json.loads(row[0]);fixes=[json.loads(p) for p, in self.db.execute('select payload from fixes where session=?',(sid,))];fixes.sort(key=lambda g:g['fix_ms']);times=[g['fix_ms'] for g in fixes]
            samples=[json.loads(p) for p, in self.db.execute('select payload from samples where session=?',(sid,))]
            rows=[]
            for s in samples:
                d={'session_id':sid,'timestamp_ms':s['epoch_ms'],'esp_boot':s['esp_boot'],'capture_phase':s['capture_phase'],
                   'route_type':intake.get('route_type','mixed'),'carried_load_kg':intake.get('carried_load_kg',''),'http_round_trip_ms':s['http_round_trip_ms'],
                   'transport_lost_cumulative':s['transport_lost_total'],**{'can_'+k:v for k,v in s['counters'].items()}}
                rename={'voltage':'pack_voltage_v','current':'pack_current_a','soc':'soc_pct','odometer':'odometer_km','mode':'drive_mode_code','ambient':'ambient_temp_c','rpm':'motor_rpm','range_display_km':'bms_display_range_km','pdu_voltage':'pdu_voltage_v','charger_output_voltage':'charger_output_voltage_v','charger_output_current':'charger_output_current_a','charger_input_voltage':'charger_input_voltage_v','charger_power_w':'charger_output_power_w','motor_current':'motor_current_a','motor_temp':'motor_temperature_c','controller_temp':'controller_temperature_c','ambient':'ambient_temp_c',**{'temp'+str(i):'battery_temp_'+str(i)+'_c' for i in range(1,6)}}
                for k in FIELDS:
                    v=s['signals'].get(k);d[rename.get(k,k)]=v['value'] if v else '';d[k+'_age_ms']=v['age_ms'] if v else '';d[k+'_fresh']=int(v['fresh']) if v else 0
                d['essential_fresh']=int(all(s['signals'].get(k,{}).get('fresh',False) for k in ['voltage','current','soc','odometer']))
                d.update(gps_latitude='',gps_longitude='',gps_speed_kmh='',gps_accuracy_m='',gps_fix_ms='',gps_offset_ms='')
                ix=bisect.bisect_left(times,s['epoch_ms']);near=[fixes[i] for i in (ix-1,ix) if 0<=i<len(fixes)]
                g=min(near,key=lambda x:abs(x['fix_ms']-s['epoch_ms'])) if near else None
                if g and abs(g['fix_ms']-s['epoch_ms'])<=2000 and g['accuracy_m']<=50:
                    d.update(gps_latitude=g['latitude'],gps_longitude=g['longitude'],gps_speed_kmh=g.get('speed_kmh'),gps_accuracy_m=g['accuracy_m'],gps_fix_ms=g['fix_ms'],gps_offset_ms=g['fix_ms']-s['epoch_ms'])
                rows.append(d)
            buf=io.BytesIO()
            with zipfile.ZipFile(buf,'w',zipfile.ZIP_DEFLATED) as z:
                pics=sort_photos(self.photos(sid,with_data=False))
                for pic in pics:
                    blob=self.db.execute('select data from photos where id=?',(pic['key'],)).fetchone()[0]
                    z.writestr('photos/'+pic['filename'],blob)
                z.writestr('photos.json',json.dumps([{k:v for k,v in p.items() if k!='key'} for p in pics],indent=2))
                z.writestr('intake.json',json.dumps(intake,indent=2));z.writestr('report.json',row[2] or '{}')
                z.writestr('telemetry.csv',csvdata(rows,list(rows[0]) if rows else ['session_id']))
                z.writestr('range_training.csv',csvdata([r for r in rows if r['capture_phase']=='road'],list(rows[0]) if rows else ['session_id']))
                raw=[{'boot':b,**json.loads(p)} for b,p in self.db.execute('select boot,payload from frames where session=? order by rowid',(sid,))]
                z.writestr('raw_can.jsonl','\n'.join(json.dumps(r) for r in raw));z.writestr('gps.json',json.dumps(fixes))
