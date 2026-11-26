"""Inspection rules. Observations establish CAN transitions, not OEM certification."""
import time, math, struct
PROFILE={'id':'ather-rizta-2.9-reference-v6','manufacturer':'Ather','model':'Rizta','variant':'2.9 kWh','nameplate_kwh':2.9,'validation':'V6 reference decoder; vehicle-specific validation pending'}
STEPS=[
 {'id':'key','signal':'key_on','title':'Key switch','prepare':'Switch the key OFF. Wait for an OFF message.','action':'Turn the key ON. Leave the scooter stationary.','from':False,'to':True,'kind':'steady'},
 {'id':'stand','signal':'side_stand','title':'Side stand','prepare':'Lower the side stand fully.','action':'Sit securely with both feet supporting the stationary scooter, then raise the side stand. Do not touch the throttle.','from':True,'to':False,'kind':'steady'},
 {'id':'front','signal':'front_brake','title':'Front brake switch','prepare':'Release the front brake lever.','action':'Squeeze and hold the front brake lever.','from':False,'to':True,'kind':'steady'},
 {'id':'rear','signal':'rear_brake','title':'Rear brake switch','prepare':'Release the rear brake lever.','action':'Squeeze and hold the rear brake lever.','from':False,'to':True,'kind':'steady'},
 {'id':'left','signal':'indicator_left','title':'Left indicator','prepare':'Switch indicators OFF.','action':'Switch the LEFT indicator ON and leave it blinking.','from':False,'to':True,'kind':'momentary'},
 {'id':'right','signal':'indicator_right','title':'Right indicator','prepare':'Switch indicators OFF.','action':'Switch the RIGHT indicator ON and leave it blinking.','from':False,'to':True,'kind':'momentary'},
 {'id':'beam','signal':'high_beam','title':'High beam switch','prepare':'Select low beam.','action':'Select and hold high beam.','from':False,'to':True,'kind':'steady'},
 {'id':'horn','signal':'horn','title':'Horn switch','prepare':'Release the horn button.','action':'Press the horn firmly for about a second.','from':False,'to':True,'kind':'momentary'},
 # Boot lock/open removed: no confirmed CAN position exists for it on any
 # vehicle inspected so far.
]
for s in STEPS:s.setdefault('can_id',0x102);s.setdefault('mode','fixed');s.setdefault('kind','steady');s.update(timeout_s=60)

def controls(data):
    # byte0 bit0 is wired to the rear (left-hand) lever and bit1 to the front
    # (right-hand) lever on the inspected vehicle; confirmed by operating each
    # lever and reading which bit moved (session VC-20261221-LNKNRULM). The V6
    # reference names these the other way.
    if len(data)<8:return None
    return {'key_on':bool(data[4]&8),'side_stand':bool(data[4]&1),'front_brake':bool(data[0]&2),
            'rear_brake':bool(data[0]&1),'high_beam':bool(data[0]&4),'horn':bool(data[1]&2),
            'indicator_left':bool(data[2]&1),'indicator_right':bool(data[2]&2)}


def locks(data):
    if len(data)<2:return None
    return {'seat_lock':bool(data[1]&2),'charger_lock2':bool(data[1]&4),'charger_lock1':bool(data[1]&8)}

# Where each guided-check signal can be read. Positions marked v6 come from the
# Apache-2.0 reference map. Positions marked evidence were confirmed against session
# VC-20261220-Q7P4LY43: each is high only inside its own check window and silent in
# every other window (see docs/CAN-FINDINGS-VC-20261220-Q7P4LY43.md). Mirrors
# SIGNAL_SOURCES in esp32/VoltCheckESP32/web/engine.mjs; keep the two in step.
SIGNAL_SOURCES={
 'key_on':[{'can_id':0x102,'byte':4,'bit':3,'origin':'v6'}],
 'side_stand':[{'can_id':0x102,'byte':4,'bit':0,'origin':'v6'}],
 'front_brake':[{'can_id':0x102,'byte':0,'bit':1,'origin':'vehicle'}],
 'rear_brake':[{'can_id':0x102,'byte':0,'bit':0,'origin':'vehicle'}],
 'high_beam':[{'can_id':0x102,'byte':0,'bit':2,'origin':'v6','note':'reads high at rest on the analysed vehicle; polarity unconfirmed'}],
 'indicator_left':[{'can_id':0x102,'byte':2,'bit':0,'origin':'v6'},
                   {'can_id':0x103,'byte':0,'bit':5,'origin':'evidence'},
                   {'can_id':0x103,'byte':6,'bit':1,'origin':'evidence'}],
 'indicator_right':[{'can_id':0x102,'byte':2,'bit':1,'origin':'v6'},
                    {'can_id':0x103,'byte':0,'bit':6,'origin':'evidence'},
                    {'can_id':0x103,'byte':6,'bit':2,'origin':'evidence'}],
 'horn':[{'can_id':0x102,'byte':1,'bit':1,'origin':'v6'},
         {'can_id':0x103,'byte':1,'bit':6,'origin':'evidence'}],
 # 0x103 byte 1 bit 1 is the reference seat-lock position. It is a constant on the
 # analysed vehicle, so it is not accepted as evidence.
 'seat_lock':[]}
LEARNED_SOURCES={}
def set_learned_sources(m):
    global LEARNED_SOURCES
    LEARNED_SOURCES=m if isinstance(m,dict) else {}
def sources_for(signal):
    return list(SIGNAL_SOURCES.get(signal,[]))+[{**x,'origin':'learned'} for x in LEARNED_SOURCES.get(signal,[])]
def read_source(frame,src):
    if frame['ext'] or frame['rtr'] or frame['id']!=src['can_id']:return None
    d=frame['data'];n=min(len(d),frame.get('dlc',len(d)))
    if src['byte']>=n:return None
    return bool(d[src['byte']]>>src['bit']&1)


def check_signals(frame):
    """Signals a guided check may read, keyed by the CAN id the step declares."""
    if frame['ext'] or frame['rtr']:return None
    if frame['id']==0x102:return controls(frame['data'])
    if frame['id']==0x103:return locks(frame['data'])
    return None

# V6 signal map adapted from the upstream Apache-2.0 reference. Values are
# converted to engineering units where the reference documents a scale.
FAULT_LABELS=['Battery controller not responding','Motor controller not responding','Dashboard not responding','Charger not responding','High-power relay failed to turn on','High-power relay failed to turn off','Charging plug not detected','Tail lamp circuit fault','Horn circuit fault','Charging solenoid circuit fault','Motor fan circuit fault','Key-switched load fault','Indicator fault','Indicator wiring fault','Left indicator open circuit','Right indicator open circuit','Left indicator short circuit','Right indicator short circuit','Left indicator single-flash fault','Right indicator single-flash fault','Solenoid lock fault','Solenoid unlock fault']

def decode_frame(cid,d):
    u=lambda i:d[i]|(d[i+1]<<8)
    si=lambda v:v-65536 if v>=32768 else v
    v={}
    def ascii_bytes(a,b): return ''.join(chr(x) if 48<=x<=57 or 65<=x<=90 or 97<=x<=122 else '?' for x in d[a:b]).rstrip('?')
    if cid==0x102 and len(d)>=8:
        v.update(controls(d) or {});v.update(start_switch=bool(d[0]&16),kill_switch=bool(d[0]&32),storage_switch=bool(d[0]&64),indicator_center=bool(d[2]&4),pdu_voltage=u(6)/1000)
    if cid==0x103 and len(d)>=2:v.update(seat_lock=bool(d[1]&2),charger_lock2=bool(d[1]&4),charger_lock1=bool(d[1]&8))
    if cid==0x101 and len(d)>=5:v.update(mode=d[1],smart_eco=bool(d[3]&64),forced_eco=bool(d[4]&4),nav_joystick=d[1]&7)
    if cid==0x131 and len(d)>=6:v.update(soc=u(4)/100,balancing=((d[2]>>4)|((d[3]&15)<<4))&1,charger_connected=bool(d[2]&64))
    if cid==0x13d and len(d)>=6:v['delta_soc']=u(4)/100
    if cid==0x141 and len(d)>=8:v.update(voltage=u(0)/100,imbalance=u(2)/10000)
    if cid==0x14d and len(d)>=8:v.update(bms_soh=u(4)/100,max_cell_soh=u(4)/100,min_cell_soh=u(6)/100)
    if cid==0x200 and len(d)>=8:v.update(range_display_km=d[6],display_fan=bool((d[7]>>4)&1))
    if cid==0x510 and len(d)>=4:v['rpm']=int(si(u(2))*5/6);v['tc_rpm']=v['rpm']
    if cid in (0x132,0x133,0x134) and len(d)>=8:
        start=1+(cid-0x132)*4
        for i in range(4):v['cell'+str(start+i)]=u(i*2)/10000
    if cid==0x135 and len(d)>=4:v.update(cell13=u(0)/10000,cell14=u(2)/10000)
    if cid==0x135 and len(d)>=8:v.update(afe_die_temp=si(u(4))/100,current=si(u(6))/100,pack_current=si(u(6))/100)
    if cid==0x14e and len(d)>=8:v.update({'cell_soh'+str(i+1):d[i] for i in range(8)})
    if cid==0x14f and len(d)>=6:v.update({'cell_soh'+str(i+9):d[i] for i in range(6)})
    if cid==0x136 and len(d)>=8:v.update({'temp'+str(i+1):si(u(i*2))/100 for i in range(4)})
    if cid==0x137 and len(d)>=8:v.update(temp5=si(u(0))/100,eft_temp=si(u(2))/100,eci_temp=si(u(4))/100,sense_temp=si(u(6))/100)
    if cid==0x139 and len(d)>=6:v.update(derated_discharge_current=u(0)/100,derated_charge_current=u(2)/100,derated_regen_current=u(4)/100)
    if cid==0x142 and len(d)>=8:v.update(min_v1_est=si(u(0))/10000,min_v2_est=si(u(2))/10000,min_soc_est=u(4)/100,discharge_temp_limit=u(6)/100)
    if cid in (0x143,0x144,0x145) and len(d)>=8:
        start=(cid-0x143)*4+1
        for i in range(4):v['cell_soc'+str(start+i)]=u(i*2)/100
    if cid==0x146 and len(d)>=6:v.update(cell_soc13=u(0)/100,cell_soc14=u(2)/100,max_soc=u(4)/100)
    if cid==0x148 and len(d)>=6:v.update(charge_cell_rule=u(0)/100,charge_cmd_rate_limited=u(2)/100,charge_post_quantizer=si(u(4))/100)
    if cid==0x151 and len(d)>=6:v['soe']=u(4)/100
    if cid==0x212 and len(d)>=4:v['odometer']=int.from_bytes(bytes(d[:4]),'little')/1000
    if cid==0x162 and len(d)>=7:v.update(bms_hw_version=d[1],bms_firmware='.'.join(map(str,d[4:7])))
    if cid==0x107 and len(d)>=7:v['body_firmware']='.'.join(map(str,d[4:7]))
    if cid==0x216 and len(d)>=7:v['gateway_firmware']='.'.join(map(str,d[4:7]))
    if cid==0x70b and len(d)>=4:v['motor_firmware']='.'.join(map(str,d[1:4]))
    if cid==0x163 and len(d)>=8:v['battery_id']=ascii_bytes(2,8)
    if cid==0x164 and len(d)>=8:v['battery_id']=(v.get('battery_id','')+ascii_bytes(0,8))
    if cid==0x201 and len(d)>=8:
        v['charger_output_voltage']=int.from_bytes(bytes(d[:4]),'little')/1000;v['charger_output_current']=int.from_bytes(bytes(d[4:8]),'little')/1000;v['charger_power_w']=v['charger_output_voltage']*v['charger_output_current']
    if cid==0x203 and len(d)>=4:v['charger_input_voltage']=int.from_bytes(bytes(d[:4]),'little')/1000
    if cid==0x208 and len(d)>=4:v.update(charger_fan1=u(0),charger_fan2=u(2))
    if cid==0x18c and len(d)>=6:
        mi=(((d[2]>>5)|((d[3]&31)<<3))+((((d[3]>>5)|((d[4]&31)<<3))&1)*256)-(((d[3]>>5)&1)*512))
        v.update(motor_current=mi/10,motor_temp=(((d[4]&63)<<2)|(d[3]>>6))-40,controller_temp=(((d[5]&63)<<2)|(d[4]>>6))-40)
    if cid==0x38c and len(d)>=8:v.update(throttle_output=((d[3]>>2)|((d[4]&3)<<6))-(((d[4]>>1)&1)*256),throttle3=((d[5]>>4)|((d[6]&15)<<4))-(((d[6]>>3)&1)*256),throttle1=((d[6]>>4)|((d[7]&15)<<4))-(((d[7]>>3)&1)*256))
    if cid==0x140 and len(d)>=4:
        v.update(humidity=u(0)/100,ambient=si(u(2))/100)
        if len(d)>=6:v['soc_ekf']=u(4)/100
    if cid==0x100 and len(d)>=8:v['module_uptime_raw']=int.from_bytes(bytes(d[:8]),'little')
    if cid==0x112 and len(d)>=6:v.update(imu_roll=si(u(0))/100,imu_pitch=si(u(2))/100,imu_yaw=si(u(4))/100,imu_orientation=d[4])
    if cid==0x104 and len(d)>=4:
        bits=(d[0]&63)|((d[1]&63)<<6)|(d[2]<<12)|((d[3]&3)<<20);v.update(fault_bits=bits,faults_seen=True)
        v.update({'fault_active_'+str(i):bool(bits&(1<<i)) for i in range(22)})
    if cid==0x07a and len(d)>=8:v['scooter_id']=ascii_bytes(0,8)
    if cid==0x091 and len(d)>=8:v['vin_can']=ascii_bytes(0,8)
    if cid==0x092 and len(d)>=8:v['vin_can']=v.get('vin_can','')+ascii_bytes(0,8)
    if cid==0x093 and len(d)>=1:v['vin_can']=v.get('vin_can','')+ascii_bytes(0,1)
    if cid==0x110 and len(d)>=6:v.update(imu_accel_x=si(u(0)),imu_accel_y=si(u(2)),imu_accel_z=si(u(4)))
    if cid==0x120 and len(d)>=3:v['park_assist_a']=d[2]
    if cid==0x121 and len(d)>=3:v['park_assist_b']=d[2]
    if cid==0x130 and len(d)>=5:v['bms_uptime_raw']=int.from_bytes(bytes(d[:5]),'little')
    if cid==0x154 and len(d)>=8:v.update(board_temp_ref_v=u(0),vref2=u(2),vref3=u(4),mosfet_power_v=u(6))
    if cid==0x155 and len(d)>=2:v['afe_vreg']=u(0)
    if cid==0x190 and len(d)>=8:v.update(charger_mode=d[0],charger_uid=d[5]+d[6]*256+d[7]*65536)
    if cid==0x206 and len(d)>=8:
        limit=struct.unpack('<f',bytes(d[4:8]))[0]
        if math.isfinite(limit):v['charger_soc_limit']=limit
    if cid==0x209 and len(d)>=3:v['motor_mcu_temp']=d[2] if d[2]<128 else d[2]-256
    if cid==0x420 and len(d)>=2:v['charger_current_reference']=u(0)
    if cid==0x421 and len(d)>=1:v['charger_docv']=True
    if cid==0x422 and len(d)>=1:v['charger_stop']=d[0]
    if cid==0x460 and len(d)>=5:v.update(charger_ack_nack=d[2],charger_nack_reason=d[3],charger_fw_version=d[4])
    if cid==0x601 and len(d)>=4:v['motor_controller_rpm']=int.from_bytes(bytes(d[:4]),'little',signed=True)
    if cid in (0x7b1,0x7b9):v['diagnostic_frame']=cid
    return v

class Check:
    """Proves a control was operated. The resting state is always confirmed strictly:
    two distinct frames carrying it, at least 200 ms apart. How the ACTION is proved
    depends on the control. Held states (key, stand, brakes, beam) must also survive two
    frames. Indicators blink and a horn press is brief; 0x102 and 0x103 are broadcast at
    about 1 Hz, so such an activation is caught by exactly one frame and can never span
    200 ms. For those, one fresh activation frame strictly newer than the confirmed
    resting state is the evidence, and pulses are counted."""
    def __init__(self,step,boot,after_seq,now=None,after_us=0):
        self.step=step;self.boot=boot;self.after_seq=after_seq
        self.started=now if now is not None else time.time()
        self.after_us=after_us
        self.phase='prepare';self.first=None;self.count=0;self.evidence=[]
        self.status='running';self.reason=''
        self.baseline=None;self.changed=None;self.pulses=0
        self.sources=sources_for(step['signal']);self.sources_seen={};self.fired_source=None
        if not self.sources:
            self.fail('No confirmed CAN position for this control on this vehicle. '
                      'Record one with the signal mapping check.')
    def reads(self,frame):
        out=[]
        for src in self.sources:
            v=read_source(frame,src)
            if v is not None:out.append((src,v))
        return out
    def observe(self,boot,frame,wall=None):
        if self.status!='running':return
        if boot!=self.boot:self.fail('ESP32 restarted during check');return
        if frame['t']<=self.after_us or (wall is not None and time.time()*1000-wall>1500):return
        if frame['seq']<=self.after_seq:return
        pairs=self.reads(frame)
        if not pairs:return
        self.after_seq=frame['seq']
        momentary=self.step.get('kind')=='momentary' and self.phase=='action'
        for src,v in pairs:
            key='0x%x/b%d.%d'%(src['can_id'],src['byte'],src['bit'])
            self.sources_seen[key]=self.sources_seen.get(key,0)+(1 if v else 0)
            if self.step.get('mode')=='any':
                if self.phase=='prepare':
                    if self.baseline is None:self.baseline=v
                    expected=self.baseline
                else:
                    if v==self.baseline:continue
                    if self.changed is None:self.changed=v
                    expected=self.changed
            else:
                expected=self.step['from'] if self.phase=='prepare' else self.step['to']
            if v!=expected:continue
            if momentary:
                self.pulses+=1;self.fired_source=key
                self.evidence.append({'phase':'action','value':expected,'frame':frame,'boot':boot,
                                      'phone_epoch_ms':wall,'source':key,'source_origin':src['origin'],'rule':'pulse'})
                self.status='observed';self.phase='done';return
            if self.first is None:self.first=frame['t']
            self.count+=1
            if self.count>=2 and frame['t']-self.first>=200000:
                self.fired_source=key
                self.evidence.append({'phase':self.phase,'value':expected,'frame':frame,'boot':boot,
                                      'phone_epoch_ms':wall,'source':key,'source_origin':src['origin'],'rule':'dwell'})
                if self.phase=='prepare':
                    self.phase='action';self.first=None;self.count=0
                else:
                    self.status='observed';self.phase='done'
            return
        if not momentary:self.first=None;self.count=0
    def tick(self,now=None):
        if self.status=='running' and (now if now is not None else time.time())-self.started>self.step['timeout_s']:
            self.fail('The resting state was not confirmed within 60 seconds' if self.phase=='prepare'
                      else 'The change was not observed within 60 seconds')
    def fail(self,reason):self.status='not_observed';self.reason=reason;self.phase='done'
    def result(self):
        any_mode=self.step.get('mode')=='any'
        return {'id':self.step['id'],'title':self.step['title'],'signal':self.step['signal'],
                'can_id':self.step['can_id'],'mode':self.step.get('mode','fixed'),'kind':self.step.get('kind','steady'),
                'status':self.status,'phase':self.phase,'reason':self.reason,
                'observed_from':self.baseline if any_mode else self.step['from'],
                'observed_to':self.changed if any_mode else self.step['to'],
                'rule':('one fresh activation frame (bus sends this id at about 1 Hz)'
                        if self.step.get('kind')=='momentary' else 'two distinct frames at least 200 ms apart'),
                'sources_declared':['0x%x/b%d.%d (%s)'%(x['can_id'],x['byte'],x['bit'],x['origin']) for x in self.sources],
                'source_observed':self.fired_source,'source_activity':self.sources_seen,'pulses':self.pulses,
                'evidence':self.evidence}


# --- Report analysis -------------------------------------------------------
# These mirror the browser helpers in esp32/VoltCheckESP32/web/engine.mjs so both
# deployments produce the same report sections. Keep the two in step when editing.

PHOTO_SLOTS=[
 {'id':'vin_plate','title':'VIN / chassis plate','hint':'Frame or plate stamping, readable','key':True},
 {'id':'front','title':'Front','hint':'Whole front, level','key':True},
 {'id':'left','title':'Left side','hint':'Full profile','key':True},
 {'id':'right','title':'Right side','hint':'Full profile','key':True},
 {'id':'rear','title':'Rear','hint':'Whole rear, level','key':True},
 {'id':'odometer','title':'Odometer / display','hint':'Key ON, reading visible','key':True},
 {'id':'battery','title':'Battery casing','hint':'Casing and seals','key':False},
 {'id':'charge_port','title':'Charging port','hint':'Connector and surround','key':False},
 {'id':'boot','title':'Boot / under seat','hint':'Opened boot','key':False},
 {'id':'damage','title':'Damage or defect','hint':'Anything marked for attention','key':False}]

CHARGER_FIELDS=['charger_connected','charger_output_voltage','charger_output_current','charger_power_w','charger_input_voltage','charger_fan1','charger_fan2','charger_mode','charger_uid','charger_soc_limit','charger_current_reference','charger_docv','charger_stop','charger_ack_nack','charger_nack_reason','charger_fw_version','charger_lock1','charger_lock2','derated_charge_current','charge_cell_rule','charge_cmd_rate_limited','charge_post_quantizer']
IDENTITY_FIELDS=['vin_can','scooter_id','battery_id','bms_hw_version','bms_firmware','body_firmware','gateway_firmware','motor_firmware']
BOARD_FIELDS=['board_temp_ref_v','vref2','vref3','mosfet_power_v','afe_vreg','afe_die_temp','eft_temp','eci_temp','sense_temp']
def _num(v):
    if v is None or isinstance(v,bool) or v=='':return None
    try:
        f=float(v)
    except (TypeError,ValueError):return None
    return f if math.isfinite(f) else None

def photo_coverage(photos):
    have={p['slot'] for p in (photos or [])}
    key=[s['id'] for s in PHOTO_SLOTS if s['key']]
    return {'captured':len(photos or []),'slots_captured':sorted(have),'key_slots':key,
            'key_missing':[i for i in key if i not in have],
            'complete_key_coverage':all(i in have for i in key)}

def fault_list(bits):
    if bits is None:return None
    return [{'bit':i,'label':FAULT_LABELS[i]} for i in range(len(FAULT_LABELS)) if bits&(1<<i)]

def warranty_status(intake=None,odometer_km=None,now_ms=None):
    """Remaining manufacturer battery cover from operator-entered terms.
    The terms are a transcription of the owner's paperwork, not a manufacturer check."""
    intake=intake or {};now_ms=now_ms if now_ms is not None else time.time()*1000
    months=_num(intake.get('warranty_months'));km=_num(intake.get('warranty_km'))
    start_str=intake.get('warranty_start') or intake.get('first_registered') or ''
    start_ms=None
    if start_str:
        try:
            start_ms=time.mktime(time.strptime(start_str,'%Y-%m-%d'))*1000
        except (ValueError,OverflowError):start_ms=None
    r={'provider':intake.get('warranty_provider',''),'document_ref':intake.get('warranty_document_ref',''),
       'terms_months':months if months and months>0 else None,'terms_km':km if km and km>0 else None,
       'start_date':start_str if start_ms is not None else None,
       'basis':'warranty start date' if intake.get('warranty_start') else ('first registration date' if intake.get('first_registered') else None),
       'odometer_km':_num(odometer_km),'months_elapsed':None,'months_remaining':None,'km_remaining':None,
       'time_status':'unknown','distance_status':'unknown','status':'unknown',
       'source':'Owner-supplied warranty terms; not verified with the manufacturer.'}
    if start_ms is not None and r['terms_months']:
        elapsed=(now_ms-start_ms)/(1000*60*60*24*30.4375)
        r['months_elapsed']=round(elapsed,1);r['months_remaining']=round(r['terms_months']-elapsed,1)
        r['time_status']='within term' if r['months_remaining']>0 else 'term expired'
    if r['terms_km'] is not None and r['odometer_km'] is not None:
        r['km_remaining']=round(r['terms_km']-r['odometer_km'])
        r['distance_status']='within limit' if r['km_remaining']>0 else 'limit exceeded'
    known=[v for v in (r['time_status'],r['distance_status']) if v!='unknown']
    if not known:r['status']='unknown'
    elif any(v in ('term expired','limit exceeded') for v in known):r['status']='out of warranty'
    else:r['status']='in warranty' if len(known)==2 else 'in warranty on recorded criterion'
    return r

CAPACITY_MIN_DELTA_SOC=5.0
CAPACITY_MIN_SPAN_S=60.0
CAPACITY_MAX_GAP_S=5.0
CAPACITY_MIN_SAMPLES=120

def estimate_capacity(samples,nameplate_kwh=2.9):
    """Usable capacity from the recorded session. Charge moved is integrated with the
    trapezoidal rule over the BMS current channel, energy over V(t)xI(t), and the result
    is scaled by the state of charge actually traversed. Charge and discharge are kept
    apart so a mixed session cannot cancel itself out. Thresholds exist because dividing
    a small throughput by a near-zero SoC change produces a meaningless number.
    Mirrors estimateCapacity in esp32/VoltCheckESP32/web/engine.mjs."""
    r={'status':'insufficient_data',
       'method':'trapezoidal integration of BMS pack current and power, scaled by the state of charge traversed',
       'nameplate_kwh':nameplate_kwh,'reason':'','unmet':[],'used_samples':0,'rejected_samples':0,'span_s':0,
       'soc_start':None,'soc_end':None,'delta_soc_pct':None,'direction':None,
       'charge_throughput_ah':None,'energy_throughput_wh':None,
       'discharge_ah':None,'discharge_wh':None,'charge_ah':None,'charge_wh':None,
       'usable_capacity_ah':None,'usable_capacity_kwh':None,'capacity_soh_pct':None,
       'mean_current_a':None,'excluded_gap_s':0,
       'thresholds':{'min_delta_soc_pct':CAPACITY_MIN_DELTA_SOC,'min_span_s':CAPACITY_MIN_SPAN_S,
                     'min_samples':CAPACITY_MIN_SAMPLES,'max_gap_s':CAPACITY_MAX_GAP_S},
       'limits':'Depends on BMS current scaling and SoC accuracy. Not an OEM capacity test. Reported separately from BMS-reported SoH.'}
    all_rows=samples or []
    pts=[]
    for s_ in all_rows:
        sig=(s_ or {}).get('signals') or {}
        cur,soc=sig.get('current'),sig.get('soc')
        if not cur or not soc or not cur.get('fresh') or not soc.get('fresh'):continue
        ci,si_=_num(cur.get('value')),_num(soc.get('value'))
        if ci is None or si_ is None:continue
        volt=sig.get('voltage')
        pts.append((s_['epoch_ms'],ci,si_,_num(volt.get('value')) if volt and volt.get('fresh') else None))
    pts.sort(key=lambda x:x[0])
    r['used_samples']=len(pts);r['rejected_samples']=len(all_rows)-len(pts)
    if len(pts)<2:
        r['unmet'].append('fresh samples')
        r['reason']='Fewer than two samples carried a fresh current and state-of-charge reading.'
        return r
    r['span_s']=round((pts[-1][0]-pts[0][0])/1000,1)
    r['soc_start'],r['soc_end']=pts[0][2],pts[-1][2]
    r['delta_soc_pct']=round(r['soc_end']-r['soc_start'],2)
    ah=wh=d_ah=d_wh=c_ah=c_wh=gap=isum=0.0;isamp=0
    for a,b in zip(pts,pts[1:]):
        dt=(b[0]-a[0])/1000
        if dt<=0:continue
        if dt>CAPACITY_MAX_GAP_S:gap+=dt;continue
        i=(a[1]+b[1])/2
        q=i*dt/3600
        ah+=q;isum+=i;isamp+=1
        e=i*((a[3]+b[3])/2)*dt/3600 if (a[3] is not None and b[3] is not None) else 0.0
        wh+=e
        if i<0:d_ah-=q;d_wh-=e
        else:c_ah+=q;c_wh+=e
    r['excluded_gap_s']=round(gap,1)
    r['mean_current_a']=round(isum/isamp,3) if isamp else None
    r['charge_throughput_ah']=round(abs(ah),3);r['energy_throughput_wh']=round(abs(wh),1)
    r['discharge_ah']=round(d_ah,3);r['discharge_wh']=round(d_wh,1)
    r['charge_ah']=round(c_ah,3);r['charge_wh']=round(c_wh,1)
    d=abs(r['delta_soc_pct'])
    r['direction']='discharge' if r['delta_soc_pct']<0 else ('charge' if r['delta_soc_pct']>0 else 'none')
    if r['span_s']<CAPACITY_MIN_SPAN_S:
        r['unmet'].append('recording of at least %d s (had %s s)'%(CAPACITY_MIN_SPAN_S,r['span_s']))
    if len(pts)<CAPACITY_MIN_SAMPLES:
        r['unmet'].append('at least %d usable samples (had %d)'%(CAPACITY_MIN_SAMPLES,len(pts)))
    if d<CAPACITY_MIN_DELTA_SOC:
        r['unmet'].append('a state-of-charge change of at least %d %% (had %.2f %%)'%(CAPACITY_MIN_DELTA_SOC,d))
    if r['unmet']:
        r['reason']=('Insufficient measurement data: this inspection did not meet '+', '.join(r['unmet'])+'. '
            +'Over %s s the pack moved %.3f Ah and %.1f Wh while the reported state of charge changed by %.2f %%. '%(
                r['span_s'],r['charge_throughput_ah'],r['energy_throughput_wh'],d)
            +'Scaling that to a full pack would multiply the measurement error by about %s, so no capacity figure is reported. '%(
                ('%dx'%round(100/d)) if d>0 else 'infinity')
            +'Run a guided capacity measurement: ride or charge until the state of charge has moved at least %d %% while recording.'%CAPACITY_MIN_DELTA_SOC)
        return r
    use_ah=d_ah if r['direction']=='discharge' else c_ah
    use_wh=d_wh if r['direction']=='discharge' else c_wh
    r['usable_capacity_ah']=round(use_ah/(d/100),2)
    if use_wh>0:
        r['usable_capacity_kwh']=round(use_wh/(d/100)/1000,3)
        r['capacity_soh_pct']=round(r['usable_capacity_kwh']/nameplate_kwh*100,1)
    r['status']='measured'
    r['reason']='Measured from %d samples over %s s during %s, with the state of charge moving %.2f %% (%s %% to %s %%).'%(
        r['used_samples'],r['span_s'],r['direction'],d,r['soc_start'],r['soc_end'])
    return r

def field_stats(samples,keys):
    out={k:{'observed':False,'last':None,'min':None,'max':None,'samples':0} for k in keys}
    for s in samples or []:
        sig=(s or {}).get('signals') or {}
        for k in keys:
            v=sig.get(k)
            if not v or not v.get('fresh'):continue
            e=out[k];e['observed']=True;e['samples']+=1;e['last']=v.get('value')
            n=_num(v.get('value'))
            if n is not None:
                e['min']=n if e['min'] is None else min(e['min'],n)
                e['max']=n if e['max'] is None else max(e['max'],n)
    return out

def charger_health(samples,snapshot=None,test=None):
    """Charger behaviour. This is an optional guided test, separate from the main
    inspection: a charger that was never connected is "not tested", never a failure,
    and it has no bearing on the battery health result."""
    rows=samples or []
    if test and test.get('started_ms'):
        lo=test['started_ms'];hi=test.get('stopped_ms')
        rows=[s_ for s_ in rows if s_.get('epoch_ms',0)>=lo and (hi is None or s_.get('epoch_ms',0)<=hi)]
    f=field_stats(rows,CHARGER_FIELDS)
    connected=any(((s_ or {}).get('signals') or {}).get('charger_connected',{}).get('fresh') and
                  bool(s_['signals']['charger_connected'].get('value')) for s_ in rows)
    delivering=(f['charger_output_current']['max'] or 0)>0.1
    performed=bool(test and test.get('started_ms'))
    status=('not_tested' if not performed else
            'charging_observed' if delivering else
            'connected_not_charging' if connected else 'no_output_observed')
    label={'not_tested':'Not tested','charging_observed':'Charging observed',
           'connected_not_charging':'Connected, no output','no_output_observed':'No charging observed'}[status]
    dur=None
    if performed and test.get('stopped_ms'):
        dur=round((test['stopped_ms']-test['started_ms'])/1000,1)
    r={'tested':performed,'status':status,'outcome_label':label,
       'test_started_ms':(test or {}).get('started_ms'),'test_stopped_ms':(test or {}).get('stopped_ms'),
       'test_duration_s':dur,'samples_in_window':len(rows),
       'charging_observed':delivering,'connector_seen_connected':connected,
       'peak_output_power_w':f['charger_power_w']['max'],'peak_output_current_a':f['charger_output_current']['max'],
       'peak_output_voltage_v':f['charger_output_voltage']['max'],'input_voltage_v':_num(f['charger_input_voltage']['last']),
       'handshake_observed':any(f[k]['observed'] for k in ['charger_mode','charger_uid','charger_ack_nack','charger_fw_version']),
       'stop_command_seen':f['charger_stop']['last'] if f['charger_stop']['observed'] else None,
       'nack_reason_seen':f['charger_nack_reason']['last'] if f['charger_nack_reason']['observed'] else None,
       'affects_battery_result':False,'fields':f,'notes':[]}
    if not performed:
        r['notes'].append('The optional charger test was not performed, so charger behaviour is not assessed. '
                          'This does not count against the battery result.')
        if connected or delivering:
            r['notes'].append('Charger activity was nonetheless seen on the bus during the inspection; '
                              'the figures below are incidental observations.')
    elif not connected:
        r['notes'].append('No charger connection was reported on the bus during the test window.')
    elif not delivering:
        r['notes'].append('A charger connection was reported but no output current was observed.')
    if performed and not r['handshake_observed']:
        r['notes'].append('No charger handshake frames (0x190, 0x420-0x422, 0x460) were received.')
    r['notes'].append('Charger fields are reference interpretations of the V6 map and are not a charger conformance test.')
    return r

def fault_summary(samples,snapshot=None):
    """Manufacturer fault bits across the whole session, not only the closing snapshot."""
    bits=0;seen=False;first={};last={}
    for s in samples or []:
        fb=((s or {}).get('signals') or {}).get('fault_bits')
        if not fb or not fb.get('fresh'):continue
        seen=True
        v=int(_num(fb.get('value')) or 0);bits|=v
        for i in range(len(FAULT_LABELS)):
            if v&(1<<i):
                first.setdefault(i,s['epoch_ms']);last[i]=s['epoch_ms']
    snap=(snapshot or {}).get('fault_bits')
    if snap and snap.get('fresh'):
        sb=_num(snap.get('value'))
        if sb is not None:seen=True;bits|=int(sb)
    active=[{**x,'first_seen_ms':first.get(x['bit']),'last_seen_ms':last.get(x['bit'])} for x in (fault_list(bits) or [])]
    return {'status':'not_observed' if not seen else ('faults_reported' if active else 'no_faults_reported'),
            'frame_received':seen,'fault_bits':bits if seen else None,'active_count':len(active),'active':active,
            'labels_source':'V6 reference fault list; labels require vehicle-specific validation.',
            'note':'' if seen else 'Fault frame 0x104 was not received, so no fault state could be read.'}

def identity_summary(snapshot=None):
    snapshot=snapshot or {}
    out={k:(snapshot[k]['value'] if snapshot.get(k,{}).get('fresh') else None) for k in IDENTITY_FIELDS}
    out['note']='Identifiers are read from the bus and may differ from the registration document.'
    return out


# === Charge level and state of health estimation ============================
# Mirrors the estimators in esp32/VoltCheckESP32/web/engine.mjs; keep the two in
# step. Every output carries the basis it was computed from and is omitted when
# the recording cannot support it.

OCV_CURVE=[(3.30,0),(3.50,5),(3.60,10),(3.70,20),(3.75,30),(3.79,40),
           (3.82,50),(3.87,60),(3.95,70),(4.00,80),(4.10,90),(4.15,95),(4.20,100)]
REST_CURRENT_A=1.0
IR_MIN_STEP_A=5.0
IR_MAX_STEP_S=2.0
IMBALANCE_BANDS=[(10,'tight'),(25,'normal'),(50,'watch'),(float('inf'),'attention')]

def soc_from_ocv(cell_v):
    if cell_v is None or not math.isfinite(cell_v):return None
    if cell_v<=OCV_CURVE[0][0]:return 0
    if cell_v>=OCV_CURVE[-1][0]:return 100
    for (v0,s0),(v1,s1) in zip(OCV_CURVE,OCV_CURVE[1:]):
        if cell_v<=v1:return round(s0+(cell_v-v0)/(v1-v0)*(s1-s0),1)
    return None

def _fresh(sig):
    if not sig or not sig.get('fresh'):return None
    return _num(sig.get('value'))

def _cells(sigs,prefix):
    out=[]
    for i in range(1,15):
        v=_fresh((sigs or {}).get(prefix+str(i)))
        if v is not None:out.append(v)
    return out

def series_count(snapshot=None):
    snapshot=snapshot or {}
    cells=_cells(snapshot,'cell');pack=_fresh(snapshot.get('voltage'))
    if cells:
        mean=sum(cells)/len(cells)
        if pack and mean>2.5:
            n=round(pack/mean)
            if 4<=n<=32:
                return {'count':n,'basis':'pack voltage divided by the mean fresh cell voltage','channels':len(cells)}
        return {'count':len(cells),'basis':'number of fresh cell channels','channels':len(cells)}
    return {'count':None,'basis':'no fresh cell channels','channels':0}

def estimate_charge(samples,snapshot=None,nameplate_kwh=2.9):
    snapshot=snapshot or {}
    r={'method':'resting open-circuit voltage, cross-checked against coulomb counting and the BMS figure',
       'series':series_count(snapshot),'rest_threshold_a':REST_CURRENT_A,
       'ocv':{'status':'unavailable','cell_v':None,'soc_pct':None,'samples_at_rest':0,'reason':''},
       'coulomb':{'status':'unavailable','soc_pct':None,'ah_moved':None,'reason':''},
       'bms':{'soc_pct':_fresh(snapshot.get('soc')),'soe_pct':_fresh(snapshot.get('soe'))},
       'agreement':None,'best_estimate_pct':None,'best_estimate_basis':None,
       'usable_energy_remaining_wh':None,
       'limits':'The open-circuit curve is a generic 4.2 V cell reference, not a curve measured for this pack. '
                'Treat the result as a cross-check on the BMS figure.'}
    rows=[s for s in (samples or []) if s and s.get('signals')]
    rest=[s for s in rows if (_fresh(s['signals'].get('current')) is not None
                              and abs(_fresh(s['signals'].get('current')))<=REST_CURRENT_A)]
    r['ocv']['samples_at_rest']=len(rest)
    snap_cells=_cells(snapshot,'cell');n=r['series']['count'];cell_v=None
    if len(snap_cells)>=8:cell_v=sum(snap_cells)/len(snap_cells)
    elif n and _fresh(snapshot.get('voltage')):cell_v=_fresh(snapshot['voltage'])/n
    cur=_fresh(snapshot.get('current'))
    at_rest=cur is not None and abs(cur)<=REST_CURRENT_A
    if cell_v is None:
        r['ocv']['reason']='No fresh cell channels or pack voltage to derive a cell voltage from.'
    elif not at_rest:
        r['ocv']['reason']=('The pack was not at rest at the end of the recording (%s A); open-circuit voltage '
                            'needs |current| below %s A.'%(cur,REST_CURRENT_A))
    else:
        r['ocv'].update(cell_v=round(cell_v,4),soc_pct=soc_from_ocv(cell_v),status='estimated',
                        reason='Mean of %d fresh cell channels at %s A.'%(len(snap_cells),cur))
    pts=sorted(((s['epoch_ms'],_fresh(s['signals'].get('current'))) for s in rows
                if _fresh(s['signals'].get('current')) is not None),key=lambda x:x[0])
    if len(pts)>=2:
        ah=0.0
        for a,b in zip(pts,pts[1:]):
            dt=(b[0]-a[0])/1000
            if 0<dt<=CAPACITY_MAX_GAP_S:ah+=(a[1]+b[1])/2*dt/3600
        r['coulomb'].update(ah_moved=round(ah,3),status='reference_only',
            reason='Charge moved during the recording. Converting this to a charge level needs a known pack '
                   'capacity in Ah, which requires a completed capacity measurement.')
    else:
        r['coulomb']['reason']='Fewer than two samples with a fresh current reading.'
    if r['ocv']['soc_pct'] is not None and r['bms']['soc_pct'] is not None:
        d=round(r['ocv']['soc_pct']-r['bms']['soc_pct'],1)
        r['agreement']={'difference_pct':d,'abs_difference_pct':abs(d),
            'verdict':'consistent' if abs(d)<=5 else ('minor divergence' if abs(d)<=10 else 'significant divergence'),
            'note':('The BMS figure and the open-circuit estimate disagree by more than 10 points. '
                    'Check the cell voltages and re-read after a longer rest.') if abs(d)>10 else ''}
    r['ekf']=estimate_charge_ekf(samples,snapshot,nameplate_kwh,estimate_resistance(samples))
    r['best_estimate_pct']=r['ekf']['soc_pct'] if r['ekf']['soc_pct'] is not None else (
        r['ocv']['soc_pct'] if r['ocv']['soc_pct'] is not None else r['bms']['soc_pct'])
    r['best_estimate_basis']=('EKF (2nd-order RC model)' if r['ekf']['soc_pct'] is not None
        else ('resting open-circuit voltage' if r['ocv']['soc_pct'] is not None
              else ('BMS-reported value' if r['bms']['soc_pct'] is not None else None)))
    if r['best_estimate_pct'] is not None and nameplate_kwh:
        r['usable_energy_remaining_wh']=round(nameplate_kwh*1000*r['best_estimate_pct']/100)
    return r

def estimate_resistance(samples):
    r={'status':'not_measurable','median_mohm':None,'samples_used':0,'largest_step_a':0,
       'voltage_quantum_mv':None,'min_step_a':IR_MIN_STEP_A,'reason':'',
       'method':'median of dV/dI across current steps of at least %s A, discharge negative'%IR_MIN_STEP_A}
    pts=sorted(((s['epoch_ms'],_fresh(s['signals'].get('current')),_fresh(s['signals'].get('voltage')))
                for s in (samples or []) if s and s.get('signals')
                and _fresh(s['signals'].get('current')) is not None
                and _fresh(s['signals'].get('voltage')) is not None),key=lambda x:x[0])
    if len(pts)<2:
        r['reason']='Fewer than two samples carried fresh current and voltage.';return r
    # The channel's resolution, measured only while the current is steady. Taking it
    # from the load steps themselves would set the noise floor above the very signal
    # the measurement depends on, and reject every usable step.
    quiet=[abs(b[2]-a[2]) for a,b in zip(pts,pts[1:])
           if abs(b[1]-a[1])<IR_MIN_STEP_A and abs(b[2]-a[2])>1e-9]
    quantum=min(quiet) if quiet else None
    r['voltage_quantum_mv']=round(quantum*1000,1) if quantum is not None else None
    ok=[]
    for a,b in zip(pts,pts[1:]):
        dt=(b[0]-a[0])/1000;di=b[1]-a[1];dv=b[2]-a[2]
        r['largest_step_a']=max(r['largest_step_a'],abs(di))
        if dt<=0 or dt>IR_MAX_STEP_S:continue
        if abs(di)<IR_MIN_STEP_A:continue
        if quantum is not None and abs(dv)<quantum*3:continue
        R=dv/di*1000
        if 0<R<1000:ok.append(R)   # a negative or absurd value is noise, not a measurement
    r['samples_used']=len(ok);r['largest_step_a']=round(r['largest_step_a'],3)
    if not ok:
        r['reason']=(('Current steps of at least %s A were seen, but none produced a usable voltage response.'%IR_MIN_STEP_A)
            if r['largest_step_a']>=IR_MIN_STEP_A else
            'No current step of at least %s A was recorded; the largest was %s A'%(IR_MIN_STEP_A,r['largest_step_a'])
            +(', and the voltage channel resolves to %s mV'%r['voltage_quantum_mv'] if r['voltage_quantum_mv'] else '')
            +'. Internal resistance needs a load step, such as accelerating from rest while recording.')
        return r
    ok.sort()
    r['median_mohm']=round(ok[len(ok)//2],1);r['status']='estimated'
    r['reason']='Median of %d qualifying current steps.'%len(ok)
    return r

def assess_health(samples,snapshot=None,capacity=None,nameplate_kwh=2.9):
    snapshot=snapshot or {}
    cells=_cells(snapshot,'cell');cell_soh=_cells(snapshot,'cell_soh')
    temps=[v for v in (_fresh(snapshot.get('temp'+str(i))) for i in range(1,6)) if v is not None]
    spread=(max(cells)-min(cells))*1000 if len(cells)>=2 else None
    band=None
    if spread is not None:
        for limit,name in IMBALANCE_BANDS:
            if spread<limit:band=name;break
    resistance=estimate_resistance(samples)
    ind=[]
    if capacity and capacity.get('status')=='measured' and capacity.get('capacity_soh_pct') is not None:
        ind.append({'id':'capacity','label':'Usable capacity against nameplate','weight':'primary',
            'value':'%s %%'%capacity['capacity_soh_pct'],
            'verdict':'within normal service range' if capacity['capacity_soh_pct']>=80 else 'below the usual replacement threshold',
            'basis':'measured this inspection'})
    else:
        ind.append({'id':'capacity','label':'Usable capacity against nameplate','weight':'primary','value':None,
            'verdict':'not measured','basis':(capacity or {}).get('reason') or 'no capacity measurement in this recording'})
    ind.append({'id':'resistance','label':'Pack internal resistance','weight':'primary',
        'value':('%s mOhm'%resistance['median_mohm']) if resistance['median_mohm'] is not None else None,
        'verdict':'measured, no new-pack baseline to compare against' if resistance['status']=='estimated' else 'not measurable',
        'basis':resistance['reason']})
    ind.append({'id':'imbalance','label':'Cell voltage spread','weight':'screening',
        'value':('%s mV across %d channels'%(round(spread,1),len(cells))) if spread is not None else None,
        'verdict':{'tight':'tight','normal':'normal','watch':'wider than typical, worth rechecking',
                   'attention':'wide, needs attention'}.get(band,'not assessed'),
        'basis':'resting cell channels at the end of the recording' if spread is not None else 'fewer than two fresh cell channels'})
    ind.append({'id':'bms_soh','label':'BMS-reported state of health','weight':'reported',
        'value':('%s %%'%_fresh(snapshot.get('bms_soh'))) if _fresh(snapshot.get('bms_soh')) is not None else None,
        'verdict':'vehicle-reported, not independently verified',
        'basis':('%d per-cell channels, %g-%g %%'%(len(cell_soh),min(cell_soh),max(cell_soh))) if cell_soh else 'pack-level channel only'})
    ind.append({'id':'temperature','label':'Battery temperature spread','weight':'screening',
        'value':('%s °C across %d channels'%(round(max(temps)-min(temps),1),len(temps))) if len(temps)>=2 else None,
        'verdict':('even' if (max(temps)-min(temps))<=5 else 'uneven, recheck under load') if len(temps)>=2 else 'not assessed',
        'basis':'temperature channels at the end of the recording' if temps else 'no fresh temperature channels'})
    measured=[x for x in ind if x['value'] is not None]
    primary=[x for x in ind if x['weight']=='primary' and x['value'] is not None]
    concerns=[x for x in ind if 'attention' in (x['verdict'] or '') or 'below the usual' in (x['verdict'] or '')]
    # Confidence is how many of the two primary measurements (capacity, internal
    # resistance) actually completed this inspection - 0, 1 or 2 - independent of
    # which grade that produced. A concern found from screening alone is still
    # reported at low confidence: grade says what was found, confidence says how
    # much was actually measured to find it. Mirrors engine.mjs; keep in step.
    primary_total=sum(1 for x in ind if x['weight']=='primary')
    confidence='high' if len(primary)>=primary_total else ('moderate' if len(primary)==1 else 'low')
    confidence_basis=('%d of %d primary measurements completed (usable capacity, internal resistance)'%(len(primary),primary_total)
                      +(': '+', '.join(x['label'].lower() for x in primary) if primary else ''))
    if concerns:
        grade='attention'
        summary='One or more indicators need attention: '+', '.join(c['label'].lower() for c in concerns)+'.'
    elif primary:
        grade='no_degradation_indicators'
        summary='No degradation indicator exceeded its threshold on the measurements this inspection could take.'
    else:
        grade='insufficient_evidence'
        summary=('Neither usable capacity nor internal resistance could be measured, so overall health was not '
                 'established. The screening indicators below are consistent with a pack in service but cannot '
                 'establish its condition.')
    missing=[]
    if not any(x['id']=='capacity' for x in primary):
        missing.append('a capacity measurement: ride or charge until the state of charge has moved at least %d %% while recording'%CAPACITY_MIN_DELTA_SOC)
    if not any(x['id']=='resistance' for x in primary):
        missing.append('a load step of at least %s A while recording, for internal resistance'%IR_MIN_STEP_A)
    return {'grade':grade,'confidence':confidence,'confidence_basis':confidence_basis,'summary':summary,'indicators':ind,
            'measured_count':len(measured),'series':series_count(snapshot),'resistance':resistance,
            'cell_spread_mv':round(spread,1) if spread is not None else None,'imbalance_band':band,
            'to_raise_confidence':missing,
            'limits':'Screening indicators cannot replace a capacity or resistance measurement. Thresholds are '
                     'general service-screening values, not manufacturer limits. No single health percentage is '
                     'reported unless it was measured.'}

def sort_photos(photos):
    order=[s['id'] for s in PHOTO_SLOTS]
    rank=lambda i:order.index(i) if i in order else len(order)
    return sorted(photos or [],key=lambda p:(rank(p.get('slot')),p.get('captured_ms') or 0))


# === EKF-based state of charge (second-order RC equivalent circuit model) ===
# Mirrors estimateChargeEKF in esp32/VoltCheckESP32/web/engine.mjs; keep in step.
EKF_PARAMS={'R1':0.010,'C1':1500,'R2':0.020,'C2':15000,'R0_fallback_ohm':0.040,
            'q_soc':1e-6,'q_v1':1e-7,'q_v2':1e-7,'r_meas':0.0009,'min_samples':3}

def cell_ocv(soc_pct):
    c=OCV_CURVE;s=max(0,min(100,soc_pct))
    for (v0,s0),(v1,s1) in zip(c,c[1:]):
        if s<=s1:return v0+(s-s0)/(s1-s0)*(v1-v0)
    return c[-1][0]

def cell_ocv_slope(soc_pct):
    c=OCV_CURVE;s=max(0.01,min(99.99,soc_pct))
    for (v0,s0),(v1,s1) in zip(c,c[1:]):
        if s<=s1:return (v1-v0)/(s1-s0)
    return (c[-1][0]-c[-2][0])/(c[-1][1]-c[-2][1])

def _m3mul(A,B):
    return [[sum(A[i][k]*B[k][j] for k in range(3)) for j in range(3)] for i in range(3)]
def _m3t(A):
    return [[A[j][i] for j in range(3)] for i in range(3)]

def estimate_charge_ekf(samples,snapshot=None,nameplate_kwh=2.9,resistance_estimate=None):
    snapshot=snapshot or {}
    series=series_count(snapshot)['count'] or 14
    nominal_pack_v=cell_ocv(50)*series
    qn_ah=max(0.1,(nameplate_kwh*1000)/nominal_pack_v)
    measured_r0=(resistance_estimate['median_mohm']/1000 if resistance_estimate
                 and resistance_estimate.get('status')=='estimated' else None)
    r0=measured_r0 if measured_r0 is not None else EKF_PARAMS['R0_fallback_ohm']
    R1,C1,R2,C2=EKF_PARAMS['R1'],EKF_PARAMS['C1'],EKF_PARAMS['R2'],EKF_PARAMS['C2']
    q_soc,q_v1,q_v2,r_meas=EKF_PARAMS['q_soc'],EKF_PARAMS['q_v1'],EKF_PARAMS['q_v2'],EKF_PARAMS['r_meas']
    pts=sorted(((s['epoch_ms'],_fresh(s['signals'].get('current')),_fresh(s['signals'].get('voltage')),
                 _fresh(s['signals'].get('soc')))
                for s in (samples or []) if s and s.get('signals')
                and _fresh(s['signals'].get('current')) is not None
                and _fresh(s['signals'].get('voltage')) is not None),key=lambda x:x[0])
    r={'status':'unavailable','soc_pct':None,'soc_stddev_pct':None,'samples_used':len(pts),
       'series_cells':series,'nameplate_ah':round(qn_ah,2),
       'r0_mohm_used':round(r0*1000,1),
       'r0_source':'measured this inspection (load step)' if measured_r0 is not None else 'generic default, not identified for this pack',
       'method':'Extended Kalman Filter, second-order RC equivalent circuit model','reason':'',
       'limits':'R1/C1/R2/C2 are generic Li-ion polarization defaults. Only R0 can be data-derived, and only when a '
                'real load step occurred. The filter is most certain near the samples it was given.'}
    if len(pts)<EKF_PARAMS['min_samples']:
        r['reason']='Fewer than %d samples carried fresh current and voltage.'%EKF_PARAMS['min_samples'];return r
    soc0=pts[0][3] if pts[0][3] is not None else 50
    x=[soc0,0.0,0.0]
    P=[[25,0,0],[0,0.01,0],[0,0,0.01]]
    Q=[[q_soc,0,0],[0,q_v1,0],[0,0,q_v2]]
    for (t0,i0,v0,_),(t1,i1,v1,_) in zip(pts,pts[1:]):
        dt=(t1-t0)/1000
        if dt<=0 or dt>CAPACITY_MAX_GAP_S*4:continue
        I=i1;idis=-I
        a1=math.exp(-dt/(R1*C1));a2=math.exp(-dt/(R2*C2))
        xp=[x[0]-(I*dt)/(3600*qn_ah)*100, x[1]*a1+idis*R1*(1-a1), x[2]*a2+idis*R2*(1-a2)]
        F=[[1,0,0],[0,a1,0],[0,0,a2]]
        FP=_m3mul(F,P);FPFt=_m3mul(FP,_m3t(F))
        Pp=[[FPFt[i][j]+Q[i][j] for j in range(3)] for i in range(3)]
        hx=series*cell_ocv(xp[0])-xp[1]-xp[2]+I*r0
        H=[series*cell_ocv_slope(xp[0]),-1,-1]
        PHt=[Pp[i][0]*H[0]+Pp[i][1]*H[1]+Pp[i][2]*H[2] for i in range(3)]
        S=H[0]*PHt[0]+H[1]*PHt[1]+H[2]*PHt[2]+r_meas
        K=[v/S for v in PHt]
        y=v1-hx
        x=[xp[0]+K[0]*y,xp[1]+K[1]*y,xp[2]+K[2]*y]
        x[0]=max(0,min(100,x[0]))
        KH=[[K[i]*H[j] for j in range(3)] for i in range(3)]
        ImKH=[[(1 if i==j else 0)-KH[i][j] for j in range(3)] for i in range(3)]
        P=_m3mul(ImKH,Pp)
    r['status']='estimated';r['soc_pct']=round(x[0],1)
    r['soc_stddev_pct']=round(math.sqrt(max(0,P[0][0])),2)
    r['v1_v']=round(x[1],3);r['v2_v']=round(x[2],3)
    r['reason']='Converged over %d samples spanning the recording; R0 %s.'%(len(pts),r['r0_source'])
    return r
