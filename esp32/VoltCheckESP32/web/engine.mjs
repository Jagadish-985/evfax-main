// Pure decoding/check logic, shared with deterministic tests. CAN receive only.
// V6 signal mappings are adapted from the Apache-2.0 Ather reader reference.
export const PROFILE={id:'ather-rizta-2.9-reference-v6',manufacturer:'Ather',model:'Rizta',variant:'2.9 kWh',nameplate_kwh:2.9,validation:'V6 reference decoder; vehicle-specific validation pending'};
// Boot lock/open removed: no confirmed CAN position exists for it on any
// vehicle inspected so far (see docs/CAN-FINDINGS-VC-20261220-Q7P4LY43.md).
export const STEPS=[['key','key_on','Key switch',0x102,'fixed','steady',false,true],['stand','side_stand','Side stand',0x102,'fixed','steady',true,false],['front','front_brake','Front brake switch',0x102,'fixed','steady',false,true],['rear','rear_brake','Rear brake switch',0x102,'fixed','steady',false,true],['left','indicator_left','Left indicator',0x102,'fixed','momentary',false,true],['right','indicator_right','Right indicator',0x102,'fixed','momentary',false,true],['beam','high_beam','High beam switch',0x102,'fixed','steady',false,true],['horn','horn','Horn switch',0x102,'fixed','momentary',false,true]].map(([id,signal,title,can_id,mode,kind,from,to])=>({id,signal,title,can_id,mode,kind,from,to,timeout_s:60}));
export const FIELDS=['voltage','current','soc','odometer','mode','temp1','temp2','temp3','temp4','temp5','ambient','rpm','bms_soh','imbalance','delta_soc','balancing','charger_connected','range_display_km','display_fan','smart_eco','forced_eco','pdu_voltage','start_switch','kill_switch','storage_switch','indicator_center','seat_lock','charger_lock1','charger_lock2','nav_joystick',...Array.from({length:14},(_,i)=>'cell'+(i+1)),...Array.from({length:14},(_,i)=>'cell_soh'+(i+1)),...Array.from({length:14},(_,i)=>'cell_soc'+(i+1)),'max_cell_soh','min_cell_soh','afe_die_temp','pack_current','eft_temp','eci_temp','sense_temp','derated_discharge_current','derated_charge_current','derated_regen_current','discharge_temp_limit','charge_cell_rule','charge_cmd_rate_limited','charge_post_quantizer','soe','soc_ekf','max_soc','min_soc_est','min_v1_est','min_v2_est','charger_output_voltage','charger_output_current','charger_input_voltage','charger_power_w','charger_fan1','charger_fan2','motor_current','motor_temp','controller_temp','throttle_output','throttle1','throttle3','humidity','bms_hw_version','bms_firmware','body_firmware','gateway_firmware','motor_firmware','battery_id','module_uptime_raw','imu_roll','imu_pitch','imu_yaw','imu_orientation','fault_bits','faults_seen','vin_can','scooter_id','bms_uptime_raw','imu_accel_x','imu_accel_y','imu_accel_z','park_assist_a','park_assist_b','board_temp_ref_v','vref2','vref3','mosfet_power_v','afe_vreg','charger_mode','charger_uid','charger_ack_nack','charger_nack_reason','charger_fw_version','charger_current_reference','charger_docv','charger_stop','charger_soc_limit','motor_mcu_temp','motor_controller_rpm','tc_rpm','diagnostic_frame'];
export const FAULT_LABELS=['Battery controller not responding','Motor controller not responding','Dashboard not responding','Charger not responding','High-power relay failed to turn on','High-power relay failed to turn off','Charging plug not detected','Tail lamp circuit fault','Horn circuit fault','Charging solenoid circuit fault','Motor fan circuit fault','Key-switched load fault','Indicator fault','Indicator wiring fault','Left indicator open circuit','Right indicator open circuit','Left indicator short circuit','Right indicator short circuit','Left indicator single-flash fault','Right indicator single-flash fault','Solenoid lock fault','Solenoid unlock fault'];
const serial=d=>String.fromCharCode(...d).replace(/[^0-9A-Za-z]/g,'?').replace(/\?+$/,'');
// byte0 bit0 is wired to the rear (left-hand) lever and bit1 to the front (right-hand)
// lever on the inspected vehicle; confirmed by operating each lever and reading which
// bit moved (session VC-20261221-LNKNRULM). The V6 reference names these the other way.
export function controls(d){if(d.length<8)return null;return {key_on:!!(d[4]&8),side_stand:!!(d[4]&1),front_brake:!!(d[0]&2),rear_brake:!!(d[0]&1),high_beam:!!(d[0]&4),horn:!!(d[1]&2),indicator_left:!!(d[2]&1),indicator_right:!!(d[2]&2)};}
export function locks(d){if(d.length<2)return null;return {seat_lock:!!(d[1]&2),charger_lock2:!!(d[1]&4),charger_lock1:!!(d[1]&8)};}
// Frames a guided check may observe, keyed by the CAN id the step declares.
export function checkSignals(f){if(f.ext||f.rtr)return null;if(f.id==0x102)return controls(f.data);if(f.id==0x103)return locks(f.data);return null;}
// Where each guided-check signal can be read. Positions marked v6 come from the
// Apache-2.0 reference map. Positions marked evidence were confirmed against session
// VC-20261220-Q7P4LY43: each is high only inside its own check window and silent in
// every other window (see docs/CAN-FINDINGS-VC-20261220-Q7P4LY43.md). A check accepts
// whichever declared source fires and records which one it was; nothing is inferred
// from a source that never appeared on the bus.
export const SIGNAL_SOURCES={
 key_on:[{can_id:0x102,byte:4,bit:3,origin:'v6'}],
 side_stand:[{can_id:0x102,byte:4,bit:0,origin:'v6'}],
 front_brake:[{can_id:0x102,byte:0,bit:1,origin:'vehicle',note:'V6 reference names byte0 bit1 rear; confirmed front on this vehicle'}],
 rear_brake:[{can_id:0x102,byte:0,bit:0,origin:'vehicle',note:'V6 reference names byte0 bit0 front; confirmed rear on this vehicle'}],
 high_beam:[{can_id:0x102,byte:0,bit:2,origin:'v6',note:'reads high at rest on the analysed vehicle; polarity unconfirmed'}],
 indicator_left:[{can_id:0x102,byte:2,bit:0,origin:'v6'},
                 {can_id:0x103,byte:0,bit:5,origin:'evidence'},
                 {can_id:0x103,byte:6,bit:1,origin:'evidence'}],
 indicator_right:[{can_id:0x102,byte:2,bit:1,origin:'v6'},
                  {can_id:0x103,byte:0,bit:6,origin:'evidence'},
                  {can_id:0x103,byte:6,bit:2,origin:'evidence'}],
 horn:[{can_id:0x102,byte:1,bit:1,origin:'v6'},
       {can_id:0x103,byte:1,bit:6,origin:'evidence'}],
 // 0x103 byte 1 bit 1 is the reference seat-lock position. It is a constant on the
 // analysed vehicle, so it is not accepted as evidence. Record a real position with
 // the signal mapping check to enable this step.
 seat_lock:[]};

// Operator-confirmed positions from the signal mapping check, keyed by signal name.
// They are additional sources, never a replacement for what the bus actually shows.
let LEARNED={};
export function setLearnedSources(map){LEARNED=map&&typeof map=='object'?map:{};}
export function getLearnedSources(){return LEARNED;}
export function sourcesFor(signal){
 const base=SIGNAL_SOURCES[signal]||[];
 const extra=(LEARNED[signal]||[]).map(x=>({...x,origin:'learned'}));
 return [...base,...extra];
}
export function readSource(frame,src){
 if(frame.ext||frame.rtr||frame.id!==src.can_id)return null;
 const d=frame.data;
 if(!d||src.byte>Math.min(d.length,frame.dlc??d.length))return null;
 return !!(d[src.byte]>>src.bit&1);
}
export function decode(f){if(f.ext||f.rtr)return {};const d=f.data,u=i=>d[i]|d[i+1]<<8,si=v=>v>32768?v-65536:v,v={},id=f.id,ascii=(a,b)=>serial(d.slice(a,b));
 if(id==0x102&&d.length>8){Object.assign(v,controls(d)||{});v.start_switch=!!(d[0]&16);v.kill_switch=!!(d[0]&32);v.storage_switch=!!(d[0]&64);v.indicator_center=!!(d[2]&4);v.pdu_voltage=u(6)/1000;}
 if(id==0x103&&d.length>2){v.seat_lock=!!(d[1]&2);v.charger_lock2=!!(d[1]&4);v.charger_lock1=!!(d[1]&8);}
 if(id==0x101&&d.length>5){v.mode=d[1];v.smart_eco=!!(d[3]&64);v.forced_eco=!!(d[4]&4);v.nav_joystick=d[1]&7;}
 if(id==0x131&&d.length>6){v.soc=u(4)/100;v.balancing=(((d[2]>>4)|((d[3]&15)<<4))&1);v.charger_connected=!!(d[2]&64);}
 if(id==0x13d&&d.length>6)v.delta_soc=u(4)/100;
 if(id==0x141&&d.length>8){v.voltage=u(0)/100;v.imbalance=u(2)/10000;}
 if(id==0x14d&&d.length>8){v.bms_soh=u(4)/100;v.max_cell_soh=u(4)/100;v.min_cell_soh=u(6)/100;}
 if(id==0x200&&d.length>8){v.range_display_km=d[6];v.display_fan=!!((d[7]>>4)&1);}
 if(id==0x510&&d.length>4){v.rpm=Math.trunc(si(u(2))*5/6);v.tc_rpm=v.rpm;}
 if([0x132,0x133,0x134].includes(id)&&d.length>8){const start=1+(id-0x132)*4;for(let i=0;i<4;i++)v['cell'+(start+i)]=u(i*2)/10000;}
 if(id==0x135&&d.length>4){v.cell13=u(0)/10000;v.cell14=u(2)/10000;}if(id==0x135&&d.length>8){v.afe_die_temp=si(u(4))/100;v.current=si(u(6))/100;v.pack_current=v.current;}
 if(id==0x14e&&d.length>8)for(let i=0;i<8;i++)v['cell_soh'+(i+1)]=d[i];
 if(id==0x14f&&d.length>6)for(let i=0;i<6;i++)v['cell_soh'+(i+9)]=d[i];
 if(id==0x136&&d.length>8)for(let i=0;i<4;i++)v['temp'+(i+1)]=si(u(i*2))/100;
 if(id==0x137&&d.length>8){v.temp5=si(u(0))/100;v.eft_temp=si(u(2))/100;v.eci_temp=si(u(4))/100;v.sense_temp=si(u(6))/100;}
 if(id==0x139&&d.length>6){v.derated_discharge_current=u(0)/100;v.derated_charge_current=u(2)/100;v.derated_regen_current=u(4)/100;}
 if(id==0x142&&d.length>8){v.min_v1_est=si(u(0))/10000;v.min_v2_est=si(u(2))/10000;v.min_soc_est=u(4)/100;v.discharge_temp_limit=u(6)/100;}
 if([0x143,0x144,0x145].includes(id)&&d.length>8){const start=(id-0x143)*4+1;for(let i=0;i<4;i++)v['cell_soc'+(start+i)]=u(i*2)/100;}
 if(id==0x146&&d.length>6){v.cell_soc13=u(0)/100;v.cell_soc14=u(2)/100;v.max_soc=u(4)/100;}
 if(id==0x148&&d.length>6){v.charge_cell_rule=u(0)/100;v.charge_cmd_rate_limited=u(2)/100;v.charge_post_quantizer=si(u(4))/100;}
 if(id==0x151&&d.length>6)v.soe=u(4)/100;
 if(id==0x212&&d.length>4)v.odometer=(d[0]+d[1]*256+d[2]*65536+d[3]*16777216)/1000;
 if(id==0x162&&d.length>7){v.bms_hw_version=d[1];v.bms_firmware=[d[4],d[5],d[6]].join('.');}
 if(id==0x107&&d.length>7)v.body_firmware=[d[4],d[5],d[6]].join('.');
 if(id==0x216&&d.length>7)v.gateway_firmware=[d[4],d[5],d[6]].join('.');
 if(id==0x70b&&d.length>4)v.motor_firmware=[d[1],d[2],d[3]].join('.');
 if(id==0x163&&d.length>8)v.battery_id=ascii(2,8);
 if(id==0x164&&d.length>8)v.battery_id=(v.battery_id||'')+ascii(0,8);
 if(id==0x201&&d.length>8){v.charger_output_voltage=(d[0]+d[1]*256+d[2]*65536+d[3]*16777216)/1000;v.charger_output_current=(d[4]+d[5]*256+d[6]*65536+d[7]*16777216)/1000;v.charger_power_w=v.charger_output_voltage*v.charger_output_current;}
 if(id==0x203&&d.length>4)v.charger_input_voltage=(d[0]+d[1]*256+d[2]*65536+d[3]*16777216)/1000;
 if(id==0x208&&d.length>4){v.charger_fan1=u(0);v.charger_fan2=u(2);}
 if(id==0x18c&&d.length>6){v.motor_current=(((d[2]>>5)|((d[3]&31)<<3))+((((d[3]>>5)|((d[4]&31)<<3))&1)*256)-(((d[3]>>5)&1)*512))/10;v.motor_temp=(((d[4]&63)<<2)|(d[3]>>6))-40;v.controller_temp=(((d[5]&63)<<2)|(d[4]>>6))-40;}
 if(id==0x38c&&d.length>8){v.throttle_output=((d[3]>>2)|((d[4]&3)<<6))-(((d[4]>>1)&1)*256);v.throttle3=((d[5]>>4)|((d[6]&15)<<4))-(((d[6]>>3)&1)*256);v.throttle1=((d[6]>>4)|((d[7]&15)<<4))-(((d[7]>>3)&1)*256);}
 if(id==0x140&&d.length>4){v.humidity=u(0)/100;v.ambient=si(u(2))/100;if(d.length>6)v.soc_ekf=u(4)/100;}
 if(id==0x100&&d.length>8)v.module_uptime_raw=(BigInt(d[0])|(BigInt(d[1])<<8n)|(BigInt(d[2])<<16n)|(BigInt(d[3])<<24n)|(BigInt(d[4])<<32n)|(BigInt(d[5])<<40n)|(BigInt(d[6])<<48n)|(BigInt(d[7])<<56n)).toString();
 if(id==0x112&&d.length>6){v.imu_roll=si(u(0))/100;v.imu_pitch=si(u(2))/100;v.imu_yaw=si(u(4))/100;v.imu_orientation=d[4];}
 if(id==0x104&&d.length>4){v.fault_bits=(d[0]&63)|((d[1]&63)<<6)|(d[2]<<12)|((d[3]&3)<<20);v.faults_seen=true;for(let i=0;i<22;i++)v['fault_active_'+i]=!!(v.fault_bits&(1<<i));}
 if(id==0x07a&&d.length>8)v.scooter_id=ascii(0,8);
 if(id==0x091&&d.length>8)v.vin_can=ascii(0,8);
 if(id==0x092&&d.length>8)v.vin_can=(v.vin_can||'')+ascii(0,8);
 if(id==0x093&&d.length>1)v.vin_can=(v.vin_can||'')+ascii(0,1);
 if(id==0x110&&d.length>6){v.imu_accel_x=si(u(0));v.imu_accel_y=si(u(2));v.imu_accel_z=si(u(4));}
 if(id==0x120&&d.length>3)v.park_assist_a=d[2];if(id==0x121&&d.length>3)v.park_assist_b=d[2];
 if(id==0x130&&d.length>5)v.bms_uptime_raw=(BigInt(d[0])|(BigInt(d[1])<<8n)|(BigInt(d[2])<<16n)|(BigInt(d[3])<<24n)|(BigInt(d[4])<<32n)).toString();
 if(id==0x154&&d.length>8){v.board_temp_ref_v=u(0);v.vref2=u(2);v.vref3=u(4);v.mosfet_power_v=u(6);}
 if(id==0x155&&d.length>2)v.afe_vreg=u(0);
 if(id==0x190&&d.length>8){v.charger_mode=d[0];v.charger_uid=d[5]+d[6]*256+d[7]*65536;}
 if(id==0x206&&d.length>8){const limit=new DataView(new Uint8Array(d.slice(4,8)).buffer).getFloat32(0,true);if(Number.isFinite(limit))v.charger_soc_limit=limit;}
 if(id==0x209&&d.length>3)v.motor_mcu_temp=si(d[2]);
 if(id==0x420&&d.length>2)v.charger_current_reference=u(0);
 if(id==0x421&&d.length>1)v.charger_docv=true;
 if(id==0x422&&d.length>1)v.charger_stop=d[0];
 if(id==0x460&&d.length>5){v.charger_ack_nack=d[2];v.charger_nack_reason=d[3];v.charger_fw_version=d[4];}
 if(id==0x601&&d.length>4)v.motor_controller_rpm=(d[0]|(d[1]<<8)|(d[2]<<16)|(d[3]<<24));
 if(id==0x7b1||id==0x7b9)v.diagnostic_frame=id;
 return v;}
export class Check{
 // A guided check proves a control was operated. The resting state is always
 // confirmed the strict way: two distinct frames carrying it, at least 200 ms apart.
 // How the ACTION is proved depends on the control:
 //   steady    - held states (key, stand, brakes, beam) must also survive two frames.
 //   momentary - indicators blink and a horn press is brief. 0x102 and 0x103 are
 //               broadcast at ~1 Hz, so such an activation is caught by exactly one
 //               frame and can never span 200 ms. For these, one fresh frame showing
 //               the activation, strictly newer than the confirmed resting state, is
 //               the evidence. Pulses are counted and reported.
 constructor(step,boot,seq,after_us,now=Date.now()){
  Object.assign(this,{step,boot,seq,after_us,started:now,phase:'prepare',status:'running',reason:'',
   first:null,count:0,baseline:null,changed:null,pulses:0,evidence:[],
   sources:sourcesFor(step.signal),sourcesSeen:{},firedSource:null});
  if(!this.sources.length)this.fail('No confirmed CAN position for this control on this vehicle. Record one with the signal mapping check.');
 }
 fail(reason){if(this.status=='running'){this.status='not_observed';this.phase='done';this.reason=reason;}}
 tick(now=Date.now()){if(now-this.started>60000)this.fail(this.phase=='prepare'
  ?'The resting state was not confirmed within 60 seconds'
  :'The change was not observed within 60 seconds');}
 // Every declared source that this frame can report, with the value it carries.
 reads(f){const out=[];for(const src of this.sources){const v=readSource(f,src);if(v!==null)out.push([src,v]);}return out;}
 observe(boot,f,wall,now=Date.now(),batchNow=f.t){
  if(this.status!=='running')return;
  if(boot!==this.boot){this.fail('ESP32 restarted; retry this check');return;}
  if(f.t<=this.after_us||now-wall>1500||f.seq<=this.seq)return;
  const pairs=this.reads(f);
  if(!pairs.length)return;
  this.seq=f.seq;
  const momentary=this.step.kind=='momentary'&&this.phase=='action';
  for(const [src,v] of pairs){
   const key='0x'+src.can_id.toString(16)+'/b'+src.byte+'.'+src.bit;
   this.sourcesSeen[key]=(this.sourcesSeen[key]||0)+(v?1:0);
   let expected;
   if(this.step.mode=='any'){
    if(this.phase=='prepare'){if(this.baseline==null)this.baseline=v;expected=this.baseline;}
    else{if(v==this.baseline)continue;if(this.changed==null)this.changed=v;expected=this.changed;}
   }else expected=this.phase=='prepare'?this.step.from:this.step.to;
   if(v!==expected)continue;
   if(momentary){
    this.pulses++;this.firedSource=key;
    this.evidence.push({phase:'action',value:expected,boot,frame:f,phone_epoch_ms:wall,
                        source:key,source_origin:src.origin,rule:'pulse'});
    this.status='observed';this.phase='done';return;
   }
   // steady: two distinct frames at least 200 ms apart
   if(this.first==null)this.first=f.t;
   this.count++;
   if(this.count>2&&f.t-this.first>200000){
    this.firedSource=key;
    this.evidence.push({phase:this.phase,value:expected,boot,frame:f,phone_epoch_ms:wall,
                        source:key,source_origin:src.origin,rule:'dwell'});
    if(this.phase=='prepare'){this.phase='action';this.first=null;this.count=0;this.after_us=batchNow;}
    else{this.status='observed';this.phase='done';}
    return;
   }
   return;
  }
  // no declared source carried the expected value in this frame
  if(!momentary){this.first=null;this.count=0;}
 }
 result(){
  const any=this.step.mode=='any';
  return {id:this.step.id,title:this.step.title,signal:this.step.signal,can_id:this.step.can_id,
   mode:this.step.mode,kind:this.step.kind,status:this.status,phase:this.phase,reason:this.reason,
   observed_from:any?this.baseline:this.step.from,observed_to:any?this.changed:this.step.to,
   rule:this.step.kind=='momentary'?'one fresh activation frame (bus sends this id at about 1 Hz)'
                                    :'two distinct frames at least 200 ms apart',
   sources_declared:this.sources.map(x=>'0x'+x.can_id.toString(16)+'/b'+x.byte+'.'+x.bit+' ('+x.origin+')'),
   source_observed:this.firedSource,source_activity:this.sourcesSeen,pulses:this.pulses,
