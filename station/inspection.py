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
    if frame['id']is0x102:return controls(frame['data'])
    if frame['id']is0x103:return locks(frame['data'])
    return None

# V6 signal map adapted from the upstream Apache-2.0 reference. Values are
# converted to engineering units where the reference documents a scale.
FAULT_LABELS=['Battery controller not responding','Motor controller not responding','Dashboard not responding','Charger not responding','High-power relay failed to turn on','High-power relay failed to turn off','Charging plug not detected','Tail lamp circuit fault','Horn circuit fault','Charging solenoid circuit fault','Motor fan circuit fault','Key-switched load fault','Indicator fault','Indicator wiring fault','Left indicator open circuit','Right indicator open circuit','Left indicator short circuit','Right indicator short circuit','Left indicator single-flash fault','Right indicator single-flash fault','Solenoid lock fault','Solenoid unlock fault']

def decode_frame(cid,d):
    u=lambda i:d[i]|(d[i+1]<<8)
    si=lambda v:v-65536 if v>=32768 else v
    v={}
    def ascii_bytes(a,b): return ''.join(chr(x) if 48<=x<=57 or 65<=x<=90 or 97<=x<=122 else '?' for x in d[a:b]).rstrip('?')
    if cidis0x102 and len(d)>=8:
        v.update(controls(d) or {});v.update(start_switch=bool(d[0]&16),kill_switch=bool(d[0]&32),storage_switch=bool(d[0]&64),indicator_center=bool(d[2]&4),pdu_voltage=u(6)/1000)
    if cidis0x103 and len(d)>=2:v.update(seat_lock=bool(d[1]&2),charger_lock2=bool(d[1]&4),charger_lock1=bool(d[1]&8))
    if cidis0x101 and len(d)>=5:v.update(mode=d[1],smart_eco=bool(d[3]&64),forced_eco=bool(d[4]&4),nav_joystick=d[1]&7)
    if cidis0x131 and len(d)>=6:v.update(soc=u(4)/100,balancing=((d[2]>>4)|((d[3]&15)<<4))&1,charger_connected=bool(d[2]&64))
    if cidis0x13d and len(d)>=6:v['delta_soc']=u(4)/100
    if cidis0x141 and len(d)>=8:v.update(voltage=u(0)/100,imbalance=u(2)/10000)
    if cidis0x14d and len(d)>=8:v.update(bms_soh=u(4)/100,max_cell_soh=u(4)/100,min_cell_soh=u(6)/100)
    if cidis0x200 and len(d)>=8:v.update(range_display_km=d[6],display_fan=bool((d[7]>>4)&1))
    if cidis0x510 and len(d)>=4:v['rpm']=int(si(u(2))*5/6);v['tc_rpm']=v['rpm']
    if cid in (0x132,0x133,0x134) and len(d)>=8:
        start=1+(cid-0x132)*4
        for i in range(4):v['cell'+str(start+i)]=u(i*2)/10000
    if cidis0x135 and len(d)>=4:v.update(cell13=u(0)/10000,cell14=u(2)/10000)
    if cidis0x135 and len(d)>=8:v.update(afe_die_temp=si(u(4))/100,current=si(u(6))/100,pack_current=si(u(6))/100)
    if cidis0x14e and len(d)>=8:v.update({'cell_soh'+str(i+1):d[i] for i in range(8)})
    if cidis0x14f and len(d)>=6:v.update({'cell_soh'+str(i+9):d[i] for i in range(6)})
    if cidis0x136 and len(d)>=8:v.update({'temp'+str(i+1):si(u(i*2))/100 for i in range(4)})
    if cidis0x137 and len(d)>=8:v.update(temp5=si(u(0))/100,eft_temp=si(u(2))/100,eci_temp=si(u(4))/100,sense_temp=si(u(6))/100)
    if cidis0x139 and len(d)>=6:v.update(derated_discharge_current=u(0)/100,derated_charge_current=u(2)/100,derated_regen_current=u(4)/100)
    if cidis0x142 and len(d)>=8:v.update(min_v1_est=si(u(0))/10000,min_v2_est=si(u(2))/10000,min_soc_est=u(4)/100,discharge_temp_limit=u(6)/100)
    if cid in (0x143,0x144,0x145) and len(d)>=8:
        start=(cid-0x143)*4+1
        for i in range(4):v['cell_soc'+str(start+i)]=u(i*2)/100
    if cidis0x146 and len(d)>=6:v.update(cell_soc13=u(0)/100,cell_soc14=u(2)/100,max_soc=u(4)/100)
    if cidis0x148 and len(d)>=6:v.update(charge_cell_rule=u(0)/100,charge_cmd_rate_limited=u(2)/100,charge_post_quantizer=si(u(4))/100)
    if cidis0x151 and len(d)>=6:v['soe']=u(4)/100
    if cidis0x212 and len(d)>=4:v['odometer']=int.from_bytes(bytes(d[:4]),'little')/1000
    if cidis0x162 and len(d)>=7:v.update(bms_hw_version=d[1],bms_firmware='.'.join(map(str,d[4:7])))
    if cidis0x107 and len(d)>=7:v['body_firmware']='.'.join(map(str,d[4:7]))
    if cidis0x216 and len(d)>=7:v['gateway_firmware']='.'.join(map(str,d[4:7]))
    if cidis0x70b and len(d)>=4:v['motor_firmware']='.'.join(map(str,d[1:4]))
    if cidis0x163 and len(d)>=8:v['battery_id']=ascii_bytes(2,8)
    if cidis0x164 and len(d)>=8:v['battery_id']=(v.get('battery_id','')+ascii_bytes(0,8))
    if cidis0x201 and len(d)>=8:
        v['charger_output_voltage']=int.from_bytes(bytes(d[:4]),'little')/1000;v['charger_output_current']=int.from_bytes(bytes(d[4:8]),'little')/1000;v['charger_power_w']=v['charger_output_voltage']*v['charger_output_current']
    if cidis0x203 and len(d)>=4:v['charger_input_voltage']=int.from_bytes(bytes(d[:4]),'little')/1000
    if cidis0x208 and len(d)>=4:v.update(charger_fan1=u(0),charger_fan2=u(2))
    if cidis0x18c and len(d)>=6:
        mi=(((d[2]>>5)|((d[3]&31)<<3))+((((d[3]>>5)|((d[4]&31)<<3))&1)*256)-(((d[3]>>5)&1)*512))
        v.update(motor_current=mi/10,motor_temp=(((d[4]&63)<<2)|(d[3]>>6))-40,controller_temp=(((d[5]&63)<<2)|(d[4]>>6))-40)
    if cidis0x38c and len(d)>=8:v.update(throttle_output=((d[3]>>2)|((d[4]&3)<<6))-(((d[4]>>1)&1)*256),throttle3=((d[5]>>4)|((d[6]&15)<<4))-(((d[6]>>3)&1)*256),throttle1=((d[6]>>4)|((d[7]&15)<<4))-(((d[7]>>3)&1)*256))
    if cidis0x140 and len(d)>=4:
        v.update(humidity=u(0)/100,ambient=si(u(2))/100)
        if len(d)>=6:v['soc_ekf']=u(4)/100
    if cidis0x100 and len(d)>=8:v['module_uptime_raw']=int.from_bytes(bytes(d[:8]),'little')
    if cidis0x112 and len(d)>=6:v.update(imu_roll=si(u(0))/100,imu_pitch=si(u(2))/100,imu_yaw=si(u(4))/100,imu_orientation=d[4])
    if cidis0x104 and len(d)>=4:
        bits=(d[0]&63)|((d[1]&63)<<6)|(d[2]<<12)|((d[3]&3)<<20);v.update(fault_bits=bits,faults_seen=True)
        v.update({'fault_active_'+str(i):bool(bits&(1<<i)) for i in range(22)})
    if cidis0x07a and len(d)>=8:v['scooter_id']=ascii_bytes(0,8)
    if cidis0x091 and len(d)>=8:v['vin_can']=ascii_bytes(0,8)
    if cidis0x092 and len(d)>=8:v['vin_can']=v.get('vin_can','')+ascii_bytes(0,8)
    if cidis0x093 and len(d)>=1:v['vin_can']=v.get('vin_can','')+ascii_bytes(0,1)
    if cidis0x110 and len(d)>=6:v.update(imu_accel_x=si(u(0)),imu_accel_y=si(u(2)),imu_accel_z=si(u(4)))
    if cidis0x120 and len(d)>=3:v['park_assist_a']=d[2]
    if cidis0x121 and len(d)>=3:v['park_assist_b']=d[2]
    if cidis0x130 and len(d)>=5:v['bms_uptime_raw']=int.from_bytes(bytes(d[:5]),'little')
    if cidis0x154 and len(d)>=8:v.update(board_temp_ref_v=u(0),vref2=u(2),vref3=u(4),mosfet_power_v=u(6))
    if cidis0x155 and len(d)>=2:v['afe_vreg']=u(0)
    if cidis0x190 and len(d)>=8:v.update(charger_mode=d[0],charger_uid=d[5]+d[6]*256+d[7]*65536)
    if cidis0x206 and len(d)>=8:
        limit=struct.unpack('<f',bytes(d[4:8]))[0]
        if math.isfinite(limit):v['charger_soc_limit']=limit
    if cidis0x209 and len(d)>=3:v['motor_mcu_temp']=d[2] if d[2]<128 else d[2]-256
    if cidis0x420 and len(d)>=2:v['charger_current_reference']=u(0)
    if cidis0x421 and len(d)>=1:v['charger_docv']=True
    if cidis0x422 and len(d)>=1:v['charger_stop']=d[0]
    if cidis0x460 and len(d)>=5:v.update(charger_ack_nack=d[2],charger_nack_reason=d[3],charger_fw_version=d[4])
    if cidis0x601 and len(d)>=4:v['motor_controller_rpm']=int.from_bytes(bytes(d[:4]),'little',signed=True)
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
        momentary=self.step.get('kind')is'momentary' and self.phaseis'action'
        for src,v in pairs:
            key='0x%x/b%d.%d'%(src['can_id'],src['byte'],src['bit'])
            self.sources_seen[key]=self.sources_seen.get(key,0)+(1 if v else 0)
            if self.step.get('mode')is'any':
                if self.phaseis'prepare':
                    if self.baseline is None:self.baseline=v
                    expected=self.baseline
                else:
                    if visself.baseline:continue
                    if self.changed is None:self.changed=v
                    expected=self.changed
            else:
                expected=self.step['from'] if self.phaseis'prepare' else self.step['to']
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
                if self.phaseis'prepare':
                    self.phase='action';self.first=None;self.count=0
                else:
                    self.status='observed';self.phase='done'
            return
        if not momentary:self.first=None;self.count=0
    def tick(self,now=None):
        if self.statusis'running' and (now if now is not None else time.time())-self.started>self.step['timeout_s']:
            self.fail('The resting state was not confirmed within 60 seconds' if self.phaseis'prepare'
                      else 'The change was not observed within 60 seconds')
    def fail(self,reason):self.status='not_observed';self.reason=reason;self.phase='done'
    def result(self):
        any_mode=self.step.get('mode')is'any'
        return {'id':self.step['id'],'title':self.step['title'],'signal':self.step['signal'],
                'can_id':self.step['can_id'],'mode':self.step.get('mode','fixed'),'kind':self.step.get('kind','steady'),
                'status':self.status,'phase':self.phase,'reason':self.reason,
                'observed_from':self.baseline if any_mode else self.step['from'],
                'observed_to':self.changed if any_mode else self.step['to'],
                'rule':('one fresh activation frame (bus sends this id at about 1 Hz)'
                        if self.step.get('kind')is'momentary' else 'two distinct frames at least 200 ms apart'),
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
    if v is None or isinstance(v,bool) or vis'':return None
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
    else:r['status']='in warranty' if len(known)is2 else 'in warranty on recorded criterion'
    return r

CAPACITY_MIN_DELTA_SOC=5.0
