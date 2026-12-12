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
export function checkSignals(f){if(f.ext||f.rtr)return null;if(f.id===0x102)return controls(f.data);if(f.id===0x103)return locks(f.data);return null;}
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
export function setLearnedSources(map){LEARNED=map&&typeof map==='object'?map:{};}
export function getLearnedSources(){return LEARNED;}
export function sourcesFor(signal){
 const base=SIGNAL_SOURCES[signal]||[];
 const extra=(LEARNED[signal]||[]).map(x=>({...x,origin:'learned'}));
 return [...base,...extra];
}
export function readSource(frame,src){
 if(frame.ext||frame.rtr||frame.id!==src.can_id)return null;
 const d=frame.data;
 if(!d||src.byte>=Math.min(d.length,frame.dlc??d.length))return null;
 return !!(d[src.byte]>>src.bit&1);
}
export function decode(f){if(f.ext||f.rtr)return {};const d=f.data,u=i=>d[i]|d[i+1]<<8,si=v=>v>=32768?v-65536:v,v={},id=f.id,ascii=(a,b)=>serial(d.slice(a,b));
 if(id===0x102&&d.length>=8){Object.assign(v,controls(d)||{});v.start_switch=!!(d[0]&16);v.kill_switch=!!(d[0]&32);v.storage_switch=!!(d[0]&64);v.indicator_center=!!(d[2]&4);v.pdu_voltage=u(6)/1000;}
 if(id===0x103&&d.length>=2){v.seat_lock=!!(d[1]&2);v.charger_lock2=!!(d[1]&4);v.charger_lock1=!!(d[1]&8);}
 if(id===0x101&&d.length>=5){v.mode=d[1];v.smart_eco=!!(d[3]&64);v.forced_eco=!!(d[4]&4);v.nav_joystick=d[1]&7;}
 if(id===0x131&&d.length>=6){v.soc=u(4)/100;v.balancing=(((d[2]>>4)|((d[3]&15)<<4))&1);v.charger_connected=!!(d[2]&64);}
 if(id===0x13d&&d.length>=6)v.delta_soc=u(4)/100;
 if(id===0x141&&d.length>=8){v.voltage=u(0)/100;v.imbalance=u(2)/10000;}
 if(id===0x14d&&d.length>=8){v.bms_soh=u(4)/100;v.max_cell_soh=u(4)/100;v.min_cell_soh=u(6)/100;}
 if(id===0x200&&d.length>=8){v.range_display_km=d[6];v.display_fan=!!((d[7]>>4)&1);}
 if(id===0x510&&d.length>=4){v.rpm=Math.trunc(si(u(2))*5/6);v.tc_rpm=v.rpm;}
 if([0x132,0x133,0x134].includes(id)&&d.length>=8){const start=1+(id-0x132)*4;for(let i=0;i<4;i++)v['cell'+(start+i)]=u(i*2)/10000;}
 if(id===0x135&&d.length>=4){v.cell13=u(0)/10000;v.cell14=u(2)/10000;}if(id===0x135&&d.length>=8){v.afe_die_temp=si(u(4))/100;v.current=si(u(6))/100;v.pack_current=v.current;}
 if(id===0x14e&&d.length>=8)for(let i=0;i<8;i++)v['cell_soh'+(i+1)]=d[i];
 if(id===0x14f&&d.length>=6)for(let i=0;i<6;i++)v['cell_soh'+(i+9)]=d[i];
 if(id===0x136&&d.length>=8)for(let i=0;i<4;i++)v['temp'+(i+1)]=si(u(i*2))/100;
 if(id===0x137&&d.length>=8){v.temp5=si(u(0))/100;v.eft_temp=si(u(2))/100;v.eci_temp=si(u(4))/100;v.sense_temp=si(u(6))/100;}
 if(id===0x139&&d.length>=6){v.derated_discharge_current=u(0)/100;v.derated_charge_current=u(2)/100;v.derated_regen_current=u(4)/100;}
 if(id===0x142&&d.length>=8){v.min_v1_est=si(u(0))/10000;v.min_v2_est=si(u(2))/10000;v.min_soc_est=u(4)/100;v.discharge_temp_limit=u(6)/100;}
 if([0x143,0x144,0x145].includes(id)&&d.length>=8){const start=(id-0x143)*4+1;for(let i=0;i<4;i++)v['cell_soc'+(start+i)]=u(i*2)/100;}
 if(id===0x146&&d.length>=6){v.cell_soc13=u(0)/100;v.cell_soc14=u(2)/100;v.max_soc=u(4)/100;}
 if(id===0x148&&d.length>=6){v.charge_cell_rule=u(0)/100;v.charge_cmd_rate_limited=u(2)/100;v.charge_post_quantizer=si(u(4))/100;}
 if(id===0x151&&d.length>=6)v.soe=u(4)/100;
 if(id===0x212&&d.length>=4)v.odometer=(d[0]+d[1]*256+d[2]*65536+d[3]*16777216)/1000;
 if(id===0x162&&d.length>=7){v.bms_hw_version=d[1];v.bms_firmware=[d[4],d[5],d[6]].join('.');}
 if(id===0x107&&d.length>=7)v.body_firmware=[d[4],d[5],d[6]].join('.');
 if(id===0x216&&d.length>=7)v.gateway_firmware=[d[4],d[5],d[6]].join('.');
 if(id===0x70b&&d.length>=4)v.motor_firmware=[d[1],d[2],d[3]].join('.');
 if(id===0x163&&d.length>=8)v.battery_id=ascii(2,8);
 if(id===0x164&&d.length>=8)v.battery_id=(v.battery_id||'')+ascii(0,8);
 if(id===0x201&&d.length>=8){v.charger_output_voltage=(d[0]+d[1]*256+d[2]*65536+d[3]*16777216)/1000;v.charger_output_current=(d[4]+d[5]*256+d[6]*65536+d[7]*16777216)/1000;v.charger_power_w=v.charger_output_voltage*v.charger_output_current;}
 if(id===0x203&&d.length>=4)v.charger_input_voltage=(d[0]+d[1]*256+d[2]*65536+d[3]*16777216)/1000;
 if(id===0x208&&d.length>=4){v.charger_fan1=u(0);v.charger_fan2=u(2);}
 if(id===0x18c&&d.length>=6){v.motor_current=(((d[2]>>5)|((d[3]&31)<<3))+((((d[3]>>5)|((d[4]&31)<<3))&1)*256)-(((d[3]>>5)&1)*512))/10;v.motor_temp=(((d[4]&63)<<2)|(d[3]>>6))-40;v.controller_temp=(((d[5]&63)<<2)|(d[4]>>6))-40;}
 if(id===0x38c&&d.length>=8){v.throttle_output=((d[3]>>2)|((d[4]&3)<<6))-(((d[4]>>1)&1)*256);v.throttle3=((d[5]>>4)|((d[6]&15)<<4))-(((d[6]>>3)&1)*256);v.throttle1=((d[6]>>4)|((d[7]&15)<<4))-(((d[7]>>3)&1)*256);}
 if(id===0x140&&d.length>=4){v.humidity=u(0)/100;v.ambient=si(u(2))/100;if(d.length>=6)v.soc_ekf=u(4)/100;}
 if(id===0x100&&d.length>=8)v.module_uptime_raw=(BigInt(d[0])|(BigInt(d[1])<<8n)|(BigInt(d[2])<<16n)|(BigInt(d[3])<<24n)|(BigInt(d[4])<<32n)|(BigInt(d[5])<<40n)|(BigInt(d[6])<<48n)|(BigInt(d[7])<<56n)).toString();
 if(id===0x112&&d.length>=6){v.imu_roll=si(u(0))/100;v.imu_pitch=si(u(2))/100;v.imu_yaw=si(u(4))/100;v.imu_orientation=d[4];}
 if(id===0x104&&d.length>=4){v.fault_bits=(d[0]&63)|((d[1]&63)<<6)|(d[2]<<12)|((d[3]&3)<<20);v.faults_seen=true;for(let i=0;i<22;i++)v['fault_active_'+i]=!!(v.fault_bits&(1<<i));}
 if(id===0x07a&&d.length>=8)v.scooter_id=ascii(0,8);
 if(id===0x091&&d.length>=8)v.vin_can=ascii(0,8);
 if(id===0x092&&d.length>=8)v.vin_can=(v.vin_can||'')+ascii(0,8);
 if(id===0x093&&d.length>=1)v.vin_can=(v.vin_can||'')+ascii(0,1);
 if(id===0x110&&d.length>=6){v.imu_accel_x=si(u(0));v.imu_accel_y=si(u(2));v.imu_accel_z=si(u(4));}
 if(id===0x120&&d.length>=3)v.park_assist_a=d[2];if(id===0x121&&d.length>=3)v.park_assist_b=d[2];
 if(id===0x130&&d.length>=5)v.bms_uptime_raw=(BigInt(d[0])|(BigInt(d[1])<<8n)|(BigInt(d[2])<<16n)|(BigInt(d[3])<<24n)|(BigInt(d[4])<<32n)).toString();
 if(id===0x154&&d.length>=8){v.board_temp_ref_v=u(0);v.vref2=u(2);v.vref3=u(4);v.mosfet_power_v=u(6);}
 if(id===0x155&&d.length>=2)v.afe_vreg=u(0);
 if(id===0x190&&d.length>=8){v.charger_mode=d[0];v.charger_uid=d[5]+d[6]*256+d[7]*65536;}
 if(id===0x206&&d.length>=8){const limit=new DataView(new Uint8Array(d.slice(4,8)).buffer).getFloat32(0,true);if(Number.isFinite(limit))v.charger_soc_limit=limit;}
 if(id===0x209&&d.length>=3)v.motor_mcu_temp=si(d[2]);
 if(id===0x420&&d.length>=2)v.charger_current_reference=u(0);
 if(id===0x421&&d.length>=1)v.charger_docv=true;
 if(id===0x422&&d.length>=1)v.charger_stop=d[0];
 if(id===0x460&&d.length>=5){v.charger_ack_nack=d[2];v.charger_nack_reason=d[3];v.charger_fw_version=d[4];}
 if(id===0x601&&d.length>=4)v.motor_controller_rpm=(d[0]|(d[1]<<8)|(d[2]<<16)|(d[3]<<24));
 if(id===0x7b1||id===0x7b9)v.diagnostic_frame=id;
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
 fail(reason){if(this.status==='running'){this.status='not_observed';this.phase='done';this.reason=reason;}}
 tick(now=Date.now()){if(now-this.started>60000)this.fail(this.phase==='prepare'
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
  const momentary=this.step.kind==='momentary'&&this.phase==='action';
  for(const [src,v] of pairs){
   const key='0x'+src.can_id.toString(16)+'/b'+src.byte+'.'+src.bit;
   this.sourcesSeen[key]=(this.sourcesSeen[key]||0)+(v?1:0);
   let expected;
   if(this.step.mode==='any'){
    if(this.phase==='prepare'){if(this.baseline===null)this.baseline=v;expected=this.baseline;}
    else{if(v===this.baseline)continue;if(this.changed===null)this.changed=v;expected=this.changed;}
   }else expected=this.phase==='prepare'?this.step.from:this.step.to;
   if(v!==expected)continue;
   if(momentary){
    this.pulses++;this.firedSource=key;
    this.evidence.push({phase:'action',value:expected,boot,frame:f,phone_epoch_ms:wall,
                        source:key,source_origin:src.origin,rule:'pulse'});
    this.status='observed';this.phase='done';return;
   }
   // steady: two distinct frames at least 200 ms apart
   if(this.first===null)this.first=f.t;
   this.count++;
   if(this.count>=2&&f.t-this.first>=200000){
    this.firedSource=key;
    this.evidence.push({phase:this.phase,value:expected,boot,frame:f,phone_epoch_ms:wall,
                        source:key,source_origin:src.origin,rule:'dwell'});
    if(this.phase==='prepare'){this.phase='action';this.first=null;this.count=0;this.after_us=batchNow;}
    else{this.status='observed';this.phase='done';}
    return;
   }
   return;
  }
  // no declared source carried the expected value in this frame
  if(!momentary){this.first=null;this.count=0;}
 }
 result(){
  const any=this.step.mode==='any';
  return {id:this.step.id,title:this.step.title,signal:this.step.signal,can_id:this.step.can_id,
   mode:this.step.mode,kind:this.step.kind,status:this.status,phase:this.phase,reason:this.reason,
   observed_from:any?this.baseline:this.step.from,observed_to:any?this.changed:this.step.to,
   rule:this.step.kind==='momentary'?'one fresh activation frame (bus sends this id at about 1 Hz)'
                                    :'two distinct frames at least 200 ms apart',
   sources_declared:this.sources.map(x=>'0x'+x.can_id.toString(16)+'/b'+x.byte+'.'+x.bit+' ('+x.origin+')'),
   source_observed:this.firedSource,source_activity:this.sourcesSeen,pulses:this.pulses,
   evidence:this.evidence};
 }
}
export const canonical=v=>JSON.stringify(sort(v));
function sort(v){return Array.isArray(v)?v.map(sort):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,sort(v[k])])):v;}
// SHA-256 fallback works on plain HTTP, where WebCrypto subtle is unavailable.
export function sha256(input){const bytes=typeof input==='string'?new TextEncoder().encode(input):input,k=new Uint32Array(64),h=new Uint32Array(8);let primes=0;for(let n=2;primes<64;n++){let prime=true;for(let d=2;d*d<=n;d++)if(n%d===0){prime=false;break;}if(prime){if(primes<8)h[primes]=(Math.sqrt(n)%1)*2**32;k[primes++]=(Math.cbrt(n)%1)*2**32;}}const data=new Uint8Array(Math.ceil((bytes.length+9)/64)*64);data.set(bytes);data[bytes.length]=128;const dv=new DataView(data.buffer);const bits=bytes.length*8;dv.setUint32(data.length-8,Math.floor(bits/2**32));dv.setUint32(data.length-4,bits>>>0);const rr=(x,n)=>(x>>>n)|(x<<(32-n)),w=new Uint32Array(64);for(let off=0;off<data.length;off+=64){for(let i=0;i<16;i++)w[i]=dv.getUint32(off+i*4);for(let i=16;i<64;i++){let a=w[i-15],b=w[i-2];w[i]=(w[i-16]+(rr(a,7)^rr(a,18)^(a>>>3))+w[i-7]+(rr(b,17)^rr(b,19)^(b>>>10)))>>>0;}let [a,b,c,d,e,f,g,j]=h;for(let i=0;i<64;i++){let t1=(j+(rr(e,6)^rr(e,11)^rr(e,25))+((e&f)^(~e&g))+k[i]+w[i])>>>0,t2=((rr(a,2)^rr(a,13)^rr(a,22))+((a&b)^(a&c)^(b&c)))>>>0;j=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;}[a,b,c,d,e,f,g,j].forEach((v,i)=>h[i]=(h[i]+v)>>>0);}return [...h].map(v=>v.toString(16).padStart(8,'0')).join('');}
export function csv(rows,keys=rows.length?Object.keys(rows[0]):['session_id']){const cell=v=>'"'+String(v??'').replace(/"/g,'""')+'"';return [keys.map(cell).join(','),...rows.map(r=>keys.map(k=>cell(r[k])).join(','))].join('\r\n')+'\r\n';}
export function crc32(data){let c=0xffffffff;for(const b of data){c^=b;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
export function zip(files){let parts=[],central=[],offset=0;const enc=new TextEncoder();for(const [name,contents]of Object.entries(files)){const n=enc.encode(name),data=typeof contents==='string'?enc.encode(contents):contents,crc=crc32(data);const hdr=new Uint8Array(30+n.length),v=new DataView(hdr.buffer);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint32(14,crc,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,n.length,true);hdr.set(n,30);parts.push(hdr,data);const ch=new Uint8Array(46+n.length),cv=new DataView(ch.buffer);cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint32(16,crc,true);cv.setUint32(20,data.length,true);cv.setUint32(24,data.length,true);cv.setUint16(28,n.length,true);cv.setUint32(42,offset,true);ch.set(n,46);central.push(ch);offset+=hdr.length+data.length;}const end=new Uint8Array(22),ev=new DataView(end.buffer),cs=central.reduce((a,b)=>a+b.length,0);ev.setUint32(0,0x06054b50,true);ev.setUint16(8,central.length,true);ev.setUint16(10,central.length,true);ev.setUint32(12,cs,true);ev.setUint32(16,offset,true);return new Blob([...parts,...central,end],{type:'application/zip'});}
// --- Report analysis helpers -------------------------------------------------
// Active manufacturer fault bits from 0x104, labelled with the V6 reference list.
export function faultList(bits){if(bits===null||bits===undefined)return null;const out=[];for(let i=0;i<FAULT_LABELS.length;i++)if(bits&(1<<i))out.push({bit:i,label:FAULT_LABELS[i]});return out;}

// Manufacturer battery warranty, computed from operator-entered terms. The terms
// are a transcription of the owner's paperwork; nothing here is verified with Ather.
export function warrantyStatus(intake={},odometer_km=null,now=Date.now()){
 const months=Number(intake.warranty_months),km=Number(intake.warranty_km);
 const startStr=intake.warranty_start||intake.first_registered||'';
 const start=startStr?Date.parse(startStr+'T00:00:00Z'):NaN;
 const r={provider:intake.warranty_provider||'',document_ref:intake.warranty_document_ref||'',
  terms_months:Number.isFinite(months)&&months>0?months:null,
  terms_km:Number.isFinite(km)&&km>0?km:null,
  start_date:Number.isFinite(start)?startStr:null,
  basis:intake.warranty_start?'warranty start date':intake.first_registered?'first registration date':null,
  odometer_km:Number.isFinite(Number(odometer_km))?Number(odometer_km):null,
  months_elapsed:null,months_remaining:null,km_remaining:null,
  time_status:'unknown',distance_status:'unknown',status:'unknown',
  source:'Owner-supplied warranty terms; not verified with the manufacturer.'};
 if(Number.isFinite(start)&&r.terms_months){
  const el=(now-start)/(1000*60*60*24*30.4375);
  r.months_elapsed=Math.round(el*10)/10;
  r.months_remaining=Math.round((r.terms_months-el)*10)/10;
  r.time_status=r.months_remaining>0?'within term':'term expired';
 }
 if(r.terms_km!==null&&r.odometer_km!==null){
  r.km_remaining=Math.round(r.terms_km-r.odometer_km);
  r.distance_status=r.km_remaining>0?'within limit':'limit exceeded';
 }
 const known=[r.time_status,r.distance_status].filter(v=>v!=='unknown');
 if(!known.length)r.status='unknown';
 else if(known.some(v=>v==='term expired'||v==='limit exceeded'))r.status='out of warranty';
 else r.status=known.length===2?'in warranty':'in warranty on recorded criterion';
 return r;
}

// Usable capacity by coulomb counting across the recorded session. This is a
// measurement of what the pack delivered between two BMS-reported SoC values; it
// depends on the BMS current scale and SoC accuracy and is not an OEM capacity test.
export const CAPACITY_MIN_DELTA_SOC=5, CAPACITY_MIN_SPAN_S=60, CAPACITY_MAX_GAP_S=5, CAPACITY_MIN_SAMPLES=120;
// Usable capacity from the recorded session. Charge moved is integrated with the
// trapezoidal rule over the BMS current channel, energy over V(t)xI(t), and the result
// is scaled by the state-of-charge actually traversed. Charge and discharge are kept
// apart so a mixed session cannot cancel itself out. Thresholds exist because dividing
// a small throughput by a near-zero SoC change produces a meaningless number: a 0.07 %
// movement would have to be multiplied by 1400 to reach a full pack.
export function estimateCapacity(samples,nameplate_kwh=2.9){
 const r={status:'insufficient_data',method:'trapezoidal integration of BMS pack current and power, scaled by the state of charge traversed',
  nameplate_kwh,reason:'',unmet:[],used_samples:0,rejected_samples:0,span_s:0,
  soc_start:null,soc_end:null,delta_soc_pct:null,direction:null,
  charge_throughput_ah:null,energy_throughput_wh:null,
  discharge_ah:null,discharge_wh:null,charge_ah:null,charge_wh:null,
  usable_capacity_ah:null,usable_capacity_kwh:null,capacity_soh_pct:null,
  mean_current_a:null,excluded_gap_s:0,
  thresholds:{min_delta_soc_pct:CAPACITY_MIN_DELTA_SOC,min_span_s:CAPACITY_MIN_SPAN_S,
              min_samples:CAPACITY_MIN_SAMPLES,max_gap_s:CAPACITY_MAX_GAP_S},
  limits:'Depends on BMS current scaling and SoC accuracy. Not an OEM capacity test. Reported separately from BMS-reported SoH.'};
 const all=samples||[];
 const pts=all.filter(s=>s&&s.signals&&s.signals.current?.fresh&&s.signals.soc?.fresh
   &&Number.isFinite(Number(s.signals.current.value))&&Number.isFinite(Number(s.signals.soc.value)))
  .map(s=>({t:s.epoch_ms,i:Number(s.signals.current.value),soc:Number(s.signals.soc.value),
   v:s.signals.voltage?.fresh?Number(s.signals.voltage.value):null}))
  .sort((a,b)=>a.t-b.t);
 r.used_samples=pts.length;r.rejected_samples=all.length-pts.length;
 if(pts.length<2){
  r.unmet.push('fresh samples');
  r.reason='Fewer than two samples carried a fresh current and state-of-charge reading.';return r;}
 r.span_s=Math.round((pts[pts.length-1].t-pts[0].t)/100)/10;
 r.soc_start=pts[0].soc;r.soc_end=pts[pts.length-1].soc;
 r.delta_soc_pct=Math.round((r.soc_end-r.soc_start)*100)/100;
 let ah=0,wh=0,dAh=0,dWh=0,cAh=0,cWh=0,gap=0,isum=0,isamp=0;
 for(let n=1;n<pts.length;n++){
  const dt=(pts[n].t-pts[n-1].t)/1000;
  if(dt<=0)continue;
  if(dt>CAPACITY_MAX_GAP_S){gap+=dt;continue;}
  const i=(pts[n].i+pts[n-1].i)/2;            // trapezoidal in current
  const q=i*dt/3600;
  ah+=q;isum+=i;isamp++;
  const va=pts[n].v,vb=pts[n-1].v;
  const e=(va!==null&&vb!==null)?i*((va+vb)/2)*dt/3600:0;   // trapezoidal in power
  wh+=e;
  if(i<0){dAh-=q;dWh-=e;}else{cAh+=q;cWh+=e;}
 }
 r.excluded_gap_s=Math.round(gap*10)/10;
 r.mean_current_a=isamp?Math.round(isum/isamp*1000)/1000:null;
 const rd=(x,p)=>Math.round(x*p)/p;
 r.charge_throughput_ah=rd(Math.abs(ah),1000);r.energy_throughput_wh=rd(Math.abs(wh),10);
 r.discharge_ah=rd(dAh,1000);r.discharge_wh=rd(dWh,10);
 r.charge_ah=rd(cAh,1000);r.charge_wh=rd(cWh,10);
 const d=Math.abs(r.delta_soc_pct);
 r.direction=r.delta_soc_pct<0?'discharge':r.delta_soc_pct>0?'charge':'none';
 if(r.span_s<CAPACITY_MIN_SPAN_S)r.unmet.push(`recording of at least ${CAPACITY_MIN_SPAN_S} s (had ${r.span_s} s)`);
 if(pts.length<CAPACITY_MIN_SAMPLES)r.unmet.push(`at least ${CAPACITY_MIN_SAMPLES} usable samples (had ${pts.length})`);
 if(d<CAPACITY_MIN_DELTA_SOC)r.unmet.push(`a state-of-charge change of at least ${CAPACITY_MIN_DELTA_SOC} % (had ${d.toFixed(2)} %)`);
 if(r.unmet.length){
  r.reason='Insufficient measurement data: this inspection did not meet '+r.unmet.join(', ')+'. '
   +`Over ${r.span_s} s the pack moved ${r.charge_throughput_ah.toFixed(3)} Ah and ${r.energy_throughput_wh.toFixed(1)} Wh `
   +`while the reported state of charge changed by ${d.toFixed(2)} %. Scaling that to a full pack would multiply the `
   +`measurement error by about ${d>0?Math.round(100/d):'infinity'}x, so no capacity figure is reported. `
   +'Run a guided capacity measurement: ride or charge until the state of charge has moved at least '
   +CAPACITY_MIN_DELTA_SOC+' % while recording.';
  return r;}
 // scale the dominant direction's throughput to a full charge
 const useAh=r.direction==='discharge'?dAh:cAh, useWh=r.direction==='discharge'?dWh:cWh;
 r.usable_capacity_ah=rd(useAh/(d/100),100);
 if(useWh>0){r.usable_capacity_kwh=rd(useWh/(d/100)/1000,1000);
  r.capacity_soh_pct=rd(r.usable_capacity_kwh/nameplate_kwh*100,10);}
 r.status='measured';
 r.reason=`Measured from ${r.used_samples} samples over ${r.span_s} s during ${r.direction}, `
  +`with the state of charge moving ${d.toFixed(2)} % (${r.soc_start} % to ${r.soc_end} %).`;
 return r;
}

// Fields grouped for the report sections below.
export const CHARGER_FIELDS=['charger_connected','charger_output_voltage','charger_output_current','charger_power_w','charger_input_voltage','charger_fan1','charger_fan2','charger_mode','charger_uid','charger_soc_limit','charger_current_reference','charger_docv','charger_stop','charger_ack_nack','charger_nack_reason','charger_fw_version','charger_lock1','charger_lock2','derated_charge_current','charge_cell_rule','charge_cmd_rate_limited','charge_post_quantizer'];
export const IDENTITY_FIELDS=['vin_can','scooter_id','battery_id','bms_hw_version','bms_firmware','body_firmware','gateway_firmware','motor_firmware'];
export const BOARD_FIELDS=['board_temp_ref_v','vref2','vref3','mosfet_power_v','afe_vreg','afe_die_temp','eft_temp','eci_temp','sense_temp'];

const num=v=>v===null||v===undefined||v===''||typeof v==='boolean'?null:(Number.isFinite(Number(v))?Number(v):null);
// Per-field observation across the recorded samples: was it ever fresh, and its range.
export function fieldStats(samples,keys){
 const out={};
 for(const k of keys)out[k]={observed:false,last:null,min:null,max:null,samples:0};
 for(const s of samples||[]){
  for(const k of keys){
   const sig=s?.signals?.[k];if(!sig||!sig.fresh)continue;
   const e=out[k];e.observed=true;e.samples++;e.last=sig.value;
   const n=num(sig.value);
   if(n!==null){e.min=e.min===null?n:Math.min(e.min,n);e.max=e.max===null?n:Math.max(e.max,n);}
  }
 }
 return out;
}

// Charger behaviour seen during the inspection. Absence of a charging session is
// reported as not observed rather than as a pass.
// Charger behaviour. This is an optional guided test, separate from the main
// inspection: a charger that was never connected is "not tested", never a failure,
// and it has no bearing on the battery health result.
export function chargerHealth(samples,snapshot={},test=null){
 const window_=test&&Number.isFinite(test.started_ms)
  ?(samples||[]).filter(s=>s.epoch_ms>=test.started_ms&&(!test.stopped_ms||s.epoch_ms<=test.stopped_ms))
  :(samples||[]);
 const fields=fieldStats(window_,CHARGER_FIELDS);
 const connected=window_.some(s=>s?.signals?.charger_connected?.fresh&&!!s.signals.charger_connected.value);
 const delivering=(num(fields.charger_output_current.max)||0)>0.1;
 const performed=!!(test&&test.started_ms);
 const r={tested:performed,
  status:!performed?'not_tested':delivering?'charging_observed':connected?'connected_not_charging':'no_output_observed',
  outcome_label:!performed?'Not tested':delivering?'Charging observed':connected?'Connected, no output':'No charging observed',
  test_started_ms:test?.started_ms??null,test_stopped_ms:test?.stopped_ms??null,
  test_duration_s:test?.started_ms&&test?.stopped_ms?Math.round((test.stopped_ms-test.started_ms)/100)/10:null,
  samples_in_window:window_.length,
  charging_observed:delivering,connector_seen_connected:connected,
  peak_output_power_w:num(fields.charger_power_w.max),
  peak_output_current_a:num(fields.charger_output_current.max),
  peak_output_voltage_v:num(fields.charger_output_voltage.max),
  input_voltage_v:num(fields.charger_input_voltage.last),
  handshake_observed:['charger_mode','charger_uid','charger_ack_nack','charger_fw_version'].some(k=>fields[k].observed),
  stop_command_seen:fields.charger_stop.observed?fields.charger_stop.last:null,
  nack_reason_seen:fields.charger_nack_reason.observed?fields.charger_nack_reason.last:null,
  affects_battery_result:false,fields,notes:[]};
 if(!performed){
  r.notes.push('The optional charger test was not performed, so charger behaviour is not assessed. This does not count against the battery result.');
  if(connected||delivering)r.notes.push('Charger activity was nonetheless seen on the bus during the inspection; the figures below are incidental observations.');
 }else if(!connected)r.notes.push('No charger connection was reported on the bus during the test window.');
 else if(!delivering)r.notes.push('A charger connection was reported but no output current was observed.');
 if(performed&&!r.handshake_observed)r.notes.push('No charger handshake frames (0x190, 0x420-0x422, 0x460) were received.');
 r.notes.push('Charger fields are reference interpretations of the V6 map and are not a charger conformance test.');
 return r;
}

// Manufacturer fault bits across the whole session, not only the closing snapshot.
export function faultSummary(samples,snapshot={}){
 let bits=0,seen=false;const first={},last={};
 for(const s of samples||[]){
  const fb=s?.signals?.fault_bits,fs=s?.signals?.faults_seen;
  if(!fb||!fb.fresh)continue;
  seen=true;void fs;
  const v=Number(fb.value)||0;bits|=v;
  for(let i=0;i<FAULT_LABELS.length;i++)if(v&(1<<i)){if(first[i]===undefined)first[i]=s.epoch_ms;last[i]=s.epoch_ms;}
 }
 const snapBits=Number(snapshot?.fault_bits?.value);
 if(snapshot?.fault_bits?.fresh&&Number.isFinite(snapBits)){seen=true;bits|=snapBits;}
 const active=(faultList(bits)||[]).map(f=>({...f,first_seen_ms:first[f.bit]??null,last_seen_ms:last[f.bit]??null}));
 return {status:!seen?'not_observed':active.length?'faults_reported':'no_faults_reported',
  frame_received:seen,fault_bits:seen?bits:null,active_count:active.length,active,
  labels_source:'V6 reference fault list; labels require vehicle-specific validation.',
  note:seen?'':'Fault frame 0x104 was not received, so no fault state could be read.'};
}

export function identitySummary(snapshot={}){
 const out={};for(const k of IDENTITY_FIELDS){const s=snapshot[k];out[k]=s&&s.fresh?s.value:null;}
 out.note='Identifiers are read from the bus and may differ from the registration document.';
 return out;
}

// Vehicle photographs attached to an inspection. Capture is optional; coverage is
// reported so a reader can see which views were and were not recorded.
export const PHOTO_SLOTS=[
 {id:'vin_plate',title:'VIN / chassis plate',hint:'Frame or plate stamping, readable',key:true},
 {id:'front',title:'Front',hint:'Whole front, level',key:true},
 {id:'left',title:'Left side',hint:'Full profile',key:true},
 {id:'right',title:'Right side',hint:'Full profile',key:true},
 {id:'rear',title:'Rear',hint:'Whole rear, level',key:true},
 {id:'odometer',title:'Odometer / display',hint:'Key ON, reading visible',key:true},
 {id:'battery',title:'Battery casing',hint:'Casing and seals',key:false},
 {id:'charge_port',title:'Charging port',hint:'Connector and surround',key:false},
 {id:'boot',title:'Boot / under seat',hint:'Opened boot',key:false},
 {id:'damage',title:'Damage or defect',hint:'Anything marked for attention',key:false}];
// The order the slots are offered in, so the report never lists them alphabetically.
export const PHOTO_ORDER=PHOTO_SLOTS.map(s=>s.id);
export function sortPhotos(photos){
 const rank=id=>{const i=PHOTO_ORDER.indexOf(id);return i<0?PHOTO_ORDER.length:i;};
 return [...(photos||[])].sort((a,b)=>rank(a.slot)-rank(b.slot)||(a.captured_ms||0)-(b.captured_ms||0));
}
export function photoCoverage(photos){
 const have=new Set((photos||[]).map(p=>p.slot));
 const key=PHOTO_SLOTS.filter(s=>s.key).map(s=>s.id);
 return {captured:(photos||[]).length,slots_captured:[...have],
  key_slots:key,key_missing:key.filter(id=>!have.has(id)),
  complete_key_coverage:key.every(id=>have.has(id))};
}

// --- Display-time formatting -------------------------------------------------
// Stored timestamps stay ISO/epoch. These convert only for display, in 12-hour
// clock with AM/PM, so the report and the screens read the same way.
export function fmtTime(ms,opts={}){
 if(ms===null||ms===undefined||!Number.isFinite(Number(ms)))return '';
 return new Date(Number(ms)).toLocaleTimeString('en-US',
  {hour:'numeric',minute:'2-digit',hour12:true,...opts})
  .replace(/\u202f/g,' ');
}
export function fmtDateTime(ms,opts={}){
 if(ms===null||ms===undefined||!Number.isFinite(Number(ms)))return '';
 return new Date(Number(ms)).toLocaleString('en-US',
  {day:'2-digit',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',hour12:true,...opts})
  .replace(/\u202f/g,' ');
}

// === Charge level and state of health estimation ============================
// Independent estimators that do not simply repeat what the BMS reports. Every
// output carries the basis it was computed from and is omitted when the recording
// cannot support it; nothing here is interpolated or assumed.

// Resting open-circuit voltage against depth of charge for a 4.2 V graphite/NMC
// cell. This is a generic reference curve, not a curve measured for this pack, so
// the result is a cross-check on the BMS figure rather than a replacement.
export const OCV_CURVE=[[3.30,0],[3.50,5],[3.60,10],[3.70,20],[3.75,30],[3.79,40],
 [3.82,50],[3.87,60],[3.95,70],[4.00,80],[4.10,90],[4.15,95],[4.20,100]];
export const REST_CURRENT_A=1.0;        // |I| below this counts as at rest
export const IR_MIN_STEP_A=5.0;         // a current step smaller than this cannot resolve IR
export const IR_MAX_STEP_S=2.0;
export const IMBALANCE_BANDS=[[10,'tight'],[25,'normal'],[50,'watch'],[Infinity,'attention']];

export function socFromOcv(cellV){
 if(!Number.isFinite(cellV))return null;
 const c=OCV_CURVE;
 if(cellV<=c[0][0])return 0;
 if(cellV>=c[c.length-1][0])return 100;
 for(let i=1;i<c.length;i++){
  if(cellV<=c[i][0]){
   const [v0,s0]=c[i-1],[v1,s1]=c[i];
   return Math.round((s0+(cellV-v0)/(v1-v0)*(s1-s0))*10)/10;
  }
 }
 return null;
}

const freshVal=(sig)=>sig&&sig.fresh&&Number.isFinite(Number(sig.value))?Number(sig.value):null;
function cellArray(sigs,prefix){
 const out=[];
 for(let i=1;i<=14;i++){const v=freshVal(sigs?.[prefix+i]);if(v!==null)out.push(v);}
 return out;
}

// How many cells sit in series, derived from the pack voltage and the cell
// channels rather than assumed, so a different pack does not silently mis-scale.
export function seriesCount(snapshot={}){
 const cells=cellArray(snapshot,'cell'),pack=freshVal(snapshot.voltage);
 if(cells.length){
  const mean=cells.reduce((a,b)=>a+b,0)/cells.length;
  if(pack&&mean>2.5){
   const n=Math.round(pack/mean);
   if(n>=4&&n<=32)return {count:n,basis:'pack voltage divided by the mean fresh cell voltage',channels:cells.length};
  }
  return {count:cells.length,basis:'number of fresh cell channels',channels:cells.length};
 }
 return {count:null,basis:'no fresh cell channels',channels:0};
}

// --- Charge level ------------------------------------------------------------
export function estimateCharge(samples,snapshot={},nameplate_kwh=2.9){
 const r={method:'resting open-circuit voltage, cross-checked against coulomb counting and the BMS figure',
  series:seriesCount(snapshot),rest_threshold_a:REST_CURRENT_A,
  ocv:{status:'unavailable',cell_v:null,soc_pct:null,samples_at_rest:0,reason:''},
  coulomb:{status:'unavailable',soc_pct:null,ah_moved:null,reason:''},
  bms:{soc_pct:freshVal(snapshot.soc),soe_pct:freshVal(snapshot.soe)},
  agreement:null,best_estimate_pct:null,best_estimate_basis:null,
  usable_energy_remaining_wh:null,
  limits:'The open-circuit curve is a generic 4.2 V cell reference, not a curve measured for this pack. Treat the result as a cross-check on the BMS figure.'};
 const rows=(samples||[]).filter(s=>s?.signals);
 // rest samples: current near zero, with a fresh pack or cell voltage
 const rest=rows.filter(s=>{const i=freshVal(s.signals.current);return i!==null&&Math.abs(i)<=REST_CURRENT_A;});
 r.ocv.samples_at_rest=rest.length;
 const n=r.series.count;
 let cellV=null;
 const snapCells=cellArray(snapshot,'cell');
 if(snapCells.length>=8)cellV=snapCells.reduce((a,b)=>a+b,0)/snapCells.length;
 else if(n&&freshVal(snapshot.voltage))cellV=freshVal(snapshot.voltage)/n;
 const atRest=Math.abs(freshVal(snapshot.current)??999)<=REST_CURRENT_A;
 if(cellV===null)r.ocv.reason='No fresh cell channels or pack voltage to derive a cell voltage from.';
 else if(!atRest)r.ocv.reason=`The pack was not at rest at the end of the recording (${freshVal(snapshot.current)} A); open-circuit voltage needs |current| below ${REST_CURRENT_A} A.`;
 else{
  r.ocv.cell_v=Math.round(cellV*10000)/10000;
  r.ocv.soc_pct=socFromOcv(cellV);
  r.ocv.status='estimated';
  r.ocv.reason=`Mean of ${snapCells.length||0} fresh cell channels at ${freshVal(snapshot.current)} A.`;
 }
 // coulomb counting referenced to the first rest point
 const pts=rows.filter(s=>freshVal(s.signals.current)!==null).map(s=>({t:s.epoch_ms,i:freshVal(s.signals.current)})).sort((a,b)=>a.t-b.t);
 if(pts.length>=2){
  let ah=0;
  for(let k=1;k<pts.length;k++){
   const dt=(pts[k].t-pts[k-1].t)/1000;
   if(dt>0&&dt<=CAPACITY_MAX_GAP_S)ah+=(pts[k].i+pts[k-1].i)/2*dt/3600;
  }
  r.coulomb.ah_moved=Math.round(ah*1000)/1000;
  r.coulomb.status='reference_only';
  r.coulomb.reason='Charge moved during the recording. Converting this to a charge level needs a known pack capacity in Ah, which requires a completed capacity measurement.';
 }else r.coulomb.reason='Fewer than two samples with a fresh current reading.';
 // agreement between the independent estimate and the BMS
 if(r.ocv.soc_pct!==null&&r.bms.soc_pct!==null){
  const d=Math.round((r.ocv.soc_pct-r.bms.soc_pct)*10)/10;
  r.agreement={difference_pct:d,abs_difference_pct:Math.abs(d),
   verdict:Math.abs(d)<=5?'consistent':Math.abs(d)<=10?'minor divergence':'significant divergence',
   note:Math.abs(d)>10?'The BMS figure and the open-circuit estimate disagree by more than 10 points. Check the cell voltages and re-read after a longer rest.':''};
 }
 // EKF uses the whole moving recording, not just a resting instant, so it is
 // preferred whenever it has enough samples to converge; OCV is the fallback
 // at rest, and the BMS figure is the last resort when neither measured.
 r.ekf=estimateChargeEKF(samples,snapshot,nameplate_kwh,estimateResistance(samples));
 r.best_estimate_pct=r.ekf.soc_pct??r.ocv.soc_pct??r.bms.soc_pct;
 r.best_estimate_basis=r.ekf.soc_pct!==null?'EKF (2nd-order RC model)':r.ocv.soc_pct!==null?'resting open-circuit voltage':r.bms.soc_pct!==null?'BMS-reported value':null;
 if(r.best_estimate_pct!==null&&Number.isFinite(nameplate_kwh))
  r.usable_energy_remaining_wh=Math.round(nameplate_kwh*1000*r.best_estimate_pct/100);
 return r;
}

// --- Internal resistance -----------------------------------------------------
// Needs a real load step. A parked scooter drawing a fraction of an amp cannot
// resolve it: the voltage channel is quantised in tens of millivolts, so a small
// step produces a resistance dominated by rounding.
export function estimateResistance(samples){
 const r={status:'not_measurable',median_mohm:null,samples_used:0,largest_step_a:0,
  voltage_quantum_mv:null,min_step_a:IR_MIN_STEP_A,reason:'',
  method:'median of dV/dI across current steps of at least '+IR_MIN_STEP_A+' A, discharge negative'};
 const pts=(samples||[]).filter(s=>s?.signals&&freshVal(s.signals.current)!==null&&freshVal(s.signals.voltage)!==null)
  .map(s=>({t:s.epoch_ms,i:freshVal(s.signals.current),v:freshVal(s.signals.voltage)})).sort((a,b)=>a.t-b.t);
 if(pts.length<2){r.reason='Fewer than two samples carried fresh current and voltage.';return r;}
 // The channel's resolution, measured only while the current is steady. Taking it
 // from the load steps themselves would set the noise floor above the very signal
 // the measurement depends on, and reject every usable step.
 const quiet=[];
 for(let k=1;k<pts.length;k++){
  const di=Math.abs(pts[k].i-pts[k-1].i),d=Math.abs(pts[k].v-pts[k-1].v);
  if(di<IR_MIN_STEP_A&&d>1e-9)quiet.push(d);
 }
 const quantum=quiet.length?Math.min(...quiet):null;
 r.voltage_quantum_mv=quantum!==null?Math.round(quantum*10000)/10:null;
 const ok=[];
 for(let k=1;k<pts.length;k++){
  const dt=(pts[k].t-pts[k-1].t)/1000,di=pts[k].i-pts[k-1].i,dv=pts[k].v-pts[k-1].v;
  r.largest_step_a=Math.max(r.largest_step_a,Math.abs(di));
  if(dt<=0||dt>IR_MAX_STEP_S)continue;
  if(Math.abs(di)<IR_MIN_STEP_A)continue;
  if(quantum!==null&&Math.abs(dv)<quantum*3)continue;   // below the noise floor
  const R=dv/di*1000;
  if(R>0&&R<1000)ok.push(R);   // a negative or absurd value is noise, not a measurement
 }
 r.samples_used=ok.length;
 r.largest_step_a=Math.round(r.largest_step_a*1000)/1000;
 if(!ok.length){
  r.reason=r.largest_step_a>=IR_MIN_STEP_A
   ?`Current steps of at least ${IR_MIN_STEP_A} A were seen, but none produced a usable voltage response.`
   :`No current step of at least ${IR_MIN_STEP_A} A was recorded; the largest was ${r.largest_step_a} A`
   +(r.voltage_quantum_mv?`, and the voltage channel resolves to ${r.voltage_quantum_mv} mV`:'')
   +'. Internal resistance needs a load step, such as accelerating from rest while recording.';
  return r;
 }
 ok.sort((a,b)=>a-b);
 r.median_mohm=Math.round(ok[Math.floor(ok.length/2)]*10)/10;
 r.status='estimated';
 r.reason=`Median of ${ok.length} qualifying current steps.`;
 return r;
}

// --- Overall health ----------------------------------------------------------
// A verdict is only formed from indicators that were actually measured, and the
// report says which measurement would raise the confidence.
export function assessHealth(samples,snapshot={},capacity=null,nameplate_kwh=2.9){
 const cells=cellArray(snapshot,'cell');
 const cellSoh=cellArray(snapshot,'cell_soh');
 const temps=[];for(let i=1;i<=5;i++){const v=freshVal(snapshot['temp'+i]);if(v!==null)temps.push(v);}
 const spread=cells.length>=2?(Math.max(...cells)-Math.min(...cells))*1000:null;
 let band=null;
 if(spread!==null)for(const [limit,name] of IMBALANCE_BANDS){if(spread<limit){band=name;break;}}
 const resistance=estimateResistance(samples);
 const indicators=[];
 // 1. measured capacity against nameplate
 if(capacity&&capacity.status==='measured'&&capacity.capacity_soh_pct!=null)
  indicators.push({id:'capacity',label:'Usable capacity against nameplate',weight:'primary',
   value:capacity.capacity_soh_pct+' %',verdict:capacity.capacity_soh_pct>=80?'within normal service range':'below the usual replacement threshold',
   basis:'measured this inspection'});
 else indicators.push({id:'capacity',label:'Usable capacity against nameplate',weight:'primary',
   value:null,verdict:'not measured',basis:capacity?.reason||'no capacity measurement in this recording'});
 // 2. internal resistance
 indicators.push({id:'resistance',label:'Pack internal resistance',weight:'primary',
  value:resistance.median_mohm!==null?resistance.median_mohm+' mOhm':null,
  verdict:resistance.status==='estimated'?'measured, no new-pack baseline to compare against':'not measurable',
  basis:resistance.reason});
 // 3. cell balance
 indicators.push({id:'imbalance',label:'Cell voltage spread',weight:'screening',
  value:spread!==null?Math.round(spread*10)/10+' mV across '+cells.length+' channels':null,
  verdict:band?({tight:'tight',normal:'normal',watch:'wider than typical, worth rechecking',attention:'wide, needs attention'})[band]:'not assessed',
  basis:spread!==null?'resting cell channels at the end of the recording':'fewer than two fresh cell channels'});
 // 4. BMS-reported figures, kept separate
 indicators.push({id:'bms_soh',label:'BMS-reported state of health',weight:'reported',
  value:freshVal(snapshot.bms_soh)!==null?freshVal(snapshot.bms_soh)+' %':null,
  verdict:'vehicle-reported, not independently verified',
  basis:cellSoh.length?`${cellSoh.length} per-cell channels, ${Math.min(...cellSoh)}-${Math.max(...cellSoh)} %`:'pack-level channel only'});
 // 5. temperature spread
 indicators.push({id:'temperature',label:'Battery temperature spread',weight:'screening',
  value:temps.length>=2?Math.round((Math.max(...temps)-Math.min(...temps))*10)/10+' °C across '+temps.length+' channels':null,
  verdict:temps.length>=2?((Math.max(...temps)-Math.min(...temps))<=5?'even':'uneven, recheck under load'):'not assessed',
  basis:temps.length?'temperature channels at the end of the recording':'no fresh temperature channels'});
 const measured=indicators.filter(x=>x.value!==null);
 const primary=indicators.filter(x=>x.weight==='primary'&&x.value!==null);
 const concerns=indicators.filter(x=>/attention|below the usual/.test(x.verdict||''));
 // Confidence is how many of the two primary measurements (capacity, internal
 // resistance) actually completed this inspection - 0, 1 or 2 - independent of
 // which grade that produced. A concern found from screening alone (for example
 // a wide cell spread with neither primary measurement taken) is still reported
 // at low confidence: the grade says what was found, confidence says how much
 // was actually measured to find it.
 const primaryTotal=indicators.filter(x=>x.weight==='primary').length;
 const confidence=primary.length>=primaryTotal?'high':primary.length===1?'moderate':'low';
 const confidence_basis=`${primary.length} of ${primaryTotal} primary measurements completed `
  +'(usable capacity, internal resistance)'+(primary.length?': '+primary.map(x=>x.label.toLowerCase()).join(', '):'');
 let grade,summary;
 if(concerns.length){grade='attention';
  summary='One or more indicators need attention: '+concerns.map(c=>c.label.toLowerCase()).join(', ')+'.';}
 else if(primary.length>=1){grade='no_degradation_indicators';
  summary='No degradation indicator exceeded its threshold on the measurements this inspection could take.';}
 else{grade='insufficient_evidence';
  summary='Neither usable capacity nor internal resistance could be measured, so overall health was not established. '
   +'The screening indicators below are consistent with a pack in service but cannot establish its condition.';}
 const missing=[];
 if(!primary.some(x=>x.id==='capacity'))missing.push('a capacity measurement: ride or charge until the state of charge has moved at least '+CAPACITY_MIN_DELTA_SOC+' % while recording');
 if(!primary.some(x=>x.id==='resistance'))missing.push('a load step of at least '+IR_MIN_STEP_A+' A while recording, for internal resistance');
 return {grade,confidence,confidence_basis,summary,indicators,measured_count:measured.length,
  series:seriesCount(snapshot),resistance,
  cell_spread_mv:spread!==null?Math.round(spread*10)/10:null,imbalance_band:band,
  to_raise_confidence:missing,
  limits:'Screening indicators cannot replace a capacity or resistance measurement. Thresholds are general service-screening values, not manufacturer limits. No single health percentage is reported unless it was measured.'};
}

// === EKF-based state of charge (second-order RC equivalent-circuit model) ===
// Supersedes the single-sample open-circuit reading as the primary charge-level
// estimate whenever the recording has enough moving samples to run a filter.
// This follows the direction of the cited literature review (Fu et al. 2022:
// second-order ECM with EKF; Zhang et al. 2023: adaptive EKF with an improved
// residual-covariance estimator) rather than any one paper's tuned parameters,
// which were not available to reproduce. R0 (series resistance) is taken from
// estimateResistance() when a real load step occurred this inspection; R1/C1/
// R2/C2 (polarization) are generic Li-ion defaults, since identifying two RC
// time constants needs a dedicated pulse-relaxation test this inspection does
// not run. The filter still outputs a result without that test - it is just
// less certain away from rest, which is why its own uncertainty (soc_stddev_pct)
// is reported alongside the estimate rather than hidden.
export const EKF_PARAMS={R1:0.010,C1:1500,R2:0.020,C2:15000,R0_fallback_ohm:0.040,
 q_soc:1e-6,q_v1:1e-7,q_v2:1e-7,r_meas:0.0009,min_samples:3};

function cellOcv(socPct){ // inverse of socFromOcv: cell voltage at a given SoC %
 const c=OCV_CURVE,s=Math.max(0,Math.min(100,socPct));
 for(let i=1;i<c.length;i++){const [v0,s0]=c[i-1],[v1,s1]=c[i];if(s<=s1)return v0+(s-s0)/(s1-s0)*(v1-v0);}
 return c[c.length-1][0];
}
function cellOcvSlope(socPct){ // d(cell OCV)/d(SoC), V per 1 %
 const c=OCV_CURVE,s=Math.max(0.01,Math.min(99.99,socPct));
 for(let i=1;i<c.length;i++){const [v0,s0]=c[i-1],[v1,s1]=c[i];if(s<=s1)return (v1-v0)/(s1-s0);}
 return (c[c.length-1][0]-c[c.length-2][0])/(c[c.length-1][1]-c[c.length-2][1]);
}
const m3mul=(A,B)=>A.map((row,i)=>B[0].map((_,j)=>row.reduce((sum,_,k)=>sum+A[i][k]*B[k][j],0)));
const m3T=A=>A[0].map((_,j)=>A.map(row=>row[j]));

export function estimateChargeEKF(samples,snapshot={},nameplate_kwh=2.9,resistanceEstimate=null){
 const series=seriesCount(snapshot).count||14;
 const nominalPackV=cellOcv(50)*series;
 const Qn_ah=Math.max(0.1,(nameplate_kwh*1000)/nominalPackV);
 const measuredR0=resistanceEstimate&&resistanceEstimate.status==='estimated'?resistanceEstimate.median_mohm/1000:null;
 const R0=measuredR0!==null?measuredR0:EKF_PARAMS.R0_fallback_ohm;
 const {R1,C1,R2,C2,q_soc,q_v1,q_v2,r_meas,min_samples}=EKF_PARAMS;
 const pts=(samples||[]).filter(s=>s?.signals&&freshVal(s.signals.current)!==null&&freshVal(s.signals.voltage)!==null)
  .map(s=>({t:s.epoch_ms,i:freshVal(s.signals.current),v:freshVal(s.signals.voltage),soc:freshVal(s.signals.soc)}))
  .sort((a,b)=>a.t-b.t);
 const r={status:'unavailable',soc_pct:null,soc_stddev_pct:null,samples_used:pts.length,
  series_cells:series,nameplate_ah:Math.round(Qn_ah*100)/100,
  r0_mohm_used:Math.round(R0*1000*10)/10,r0_source:measuredR0!==null?'measured this inspection (load step)':'generic default, not identified for this pack',
  method:'Extended Kalman Filter, second-order RC equivalent circuit model',reason:'',
  limits:'R1/C1/R2/C2 are generic Li-ion polarization defaults. Only R0 can be data-derived, and only when a real load step occurred. The filter is most certain near the samples it was given and less certain extrapolating far from them.'};
 if(pts.length<min_samples){r.reason=`Fewer than ${min_samples} samples carried fresh current and voltage.`;return r;}
 let soc0=Number.isFinite(pts[0].soc)?pts[0].soc:50;
 let x=[soc0,0,0];
 let P=[[25,0,0],[0,0.01,0],[0,0,0.01]];
 const Q=[[q_soc,0,0],[0,q_v1,0],[0,0,q_v2]];
 for(let k=1;k<pts.length;k++){
  const dt=(pts[k].t-pts[k-1].t)/1000;
  if(dt<=0||dt>CAPACITY_MAX_GAP_S*4)continue;
  const I=pts[k].i,Idis=-I; // Idis positive during discharge; I follows the project's negative-on-discharge convention
  const a1=Math.exp(-dt/(R1*C1)),a2=Math.exp(-dt/(R2*C2));
  const xp=[x[0]-(I*dt)/(3600*Qn_ah)*100, x[1]*a1+Idis*R1*(1-a1), x[2]*a2+Idis*R2*(1-a2)];
  const F=[[1,0,0],[0,a1,0],[0,0,a2]];
  const Pp=(()=>{const FP=m3mul(F,P),FPFt=m3mul(FP,m3T(F));return FPFt.map((row,i)=>row.map((v,j)=>v+Q[i][j]));})();
  const hx=series*cellOcv(xp[0])-xp[1]-xp[2]+I*R0;
  const H=[series*cellOcvSlope(xp[0]),-1,-1];
  const PHt=[0,1,2].map(i=>Pp[i][0]*H[0]+Pp[i][1]*H[1]+Pp[i][2]*H[2]);
  const S=H[0]*PHt[0]+H[1]*PHt[1]+H[2]*PHt[2]+r_meas;
  const K=PHt.map(v=>v/S);
  const y=pts[k].v-hx;
  x=[xp[0]+K[0]*y,xp[1]+K[1]*y,xp[2]+K[2]*y];
  x[0]=Math.max(0,Math.min(100,x[0]));
  const KH=K.map(k_i=>H.map(h_j=>k_i*h_j));
  const ImKH=[0,1,2].map(i=>[0,1,2].map(j=>(i===j?1:0)-KH[i][j]));
  P=m3mul(ImKH,Pp);
 }
 r.status='estimated';r.soc_pct=Math.round(x[0]*10)/10;
 r.soc_stddev_pct=Math.round(Math.sqrt(Math.max(0,P[0][0]))*100)/100;
 r.v1_v=Math.round(x[1]*1000)/1000;r.v2_v=Math.round(x[2]*1000)/1000;
 r.reason=`Converged over ${pts.length} samples spanning the recording; R0 ${r.r0_source}.`;
 return r;
}
