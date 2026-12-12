import {fmtDateTime,fmtTime,FIELDS} from './engine.mjs';
// Every field the decoder knows about, already shown on the standard report, so
// the detailed report lists only what the standard one leaves out.
const STANDARD_FIELDS=new Set(['voltage','current','soc','odometer','temp1','bms_soh',
 'soe','range_display_km','max_cell_soh','min_cell_soh','charger_output_voltage','charger_output_current',
 'motor_temp','controller_temp','vin_can','scooter_id',
 ...Array.from({length:14},(_,i)=>'cell'+(i+1)),...Array.from({length:14},(_,i)=>'cell_soh'+(i+1)),
 ...Array.from({length:14},(_,i)=>'cell_soc'+(i+1))]);
const FIELD_LABELS={pdu_voltage:'PDU voltage',start_switch:'Start switch',kill_switch:'Kill switch',
 storage_switch:'Storage switch',indicator_center:'Hazard / centre indicator',seat_lock:'Seat/boot lock',
 charger_lock1:'Charger lock 1',charger_lock2:'Charger lock 2',nav_joystick:'Nav joystick',mode:'Drive mode code',
 smart_eco:'Smart Eco',forced_eco:'Forced Eco',afe_die_temp:'AFE die temperature',pack_current:'Pack current (0x135)',
 eft_temp:'FET temperature',eci_temp:'ECI temperature',sense_temp:'Sense resistor temperature',
 derated_discharge_current:'Derated discharge current limit',derated_charge_current:'Derated charge current limit',
 derated_regen_current:'Derated regen current limit',discharge_temp_limit:'Discharge temperature limit',
 charge_cell_rule:'Charge cell rule',charge_cmd_rate_limited:'Charge command (rate-limited)',
 charge_post_quantizer:'Charge post-quantizer',soc_ekf:'BMS internal SoC (EKF)',max_soc:'Max cell SoC',
 min_soc_est:'Min SoC estimate',min_v1_est:'Min cell V estimate 1',min_v2_est:'Min cell V estimate 2',
 charger_input_voltage:'Charger input voltage',charger_power_w:'Charger output power',
 charger_fan1:'Charger fan 1',charger_fan2:'Charger fan 2',motor_current:'Motor current',
 throttle_output:'Throttle output',throttle1:'Throttle sensor 1',throttle3:'Throttle sensor 3',
 humidity:'Cabin humidity',bms_hw_version:'BMS hardware version',bms_firmware:'BMS firmware',
 body_firmware:'Body ECU firmware',gateway_firmware:'Gateway firmware',motor_firmware:'Motor controller firmware',
 battery_id:'Battery pack ID',module_uptime_raw:'Vehicle module uptime (raw)',imu_roll:'IMU roll',
 imu_pitch:'IMU pitch',imu_yaw:'IMU yaw',imu_orientation:'IMU orientation code',fault_bits:'Fault bitmask (raw)',
 bms_uptime_raw:'BMS uptime (raw)',imu_accel_x:'IMU accel X',imu_accel_y:'IMU accel Y',imu_accel_z:'IMU accel Z',
 park_assist_a:'Park assist channel A',park_assist_b:'Park assist channel B',
 board_temp_ref_v:'Board temp reference V',vref2:'Board Vref 2',vref3:'Board Vref 3',
 mosfet_power_v:'MOSFET power rail V',afe_vreg:'AFE regulator V',charger_mode:'Charger mode code',
 charger_uid:'Charger unit ID',charger_ack_nack:'Charger ACK/NACK',charger_nack_reason:'Charger NACK reason',
 charger_fw_version:'Charger firmware version',charger_current_reference:'Charger current reference',
 charger_docv:'Charger DoCV flag',charger_stop:'Charger stop command',charger_soc_limit:'Charger SoC limit',
 motor_mcu_temp:'Motor MCU temperature',motor_controller_rpm:'Motor controller RPM (0x601)',
 tc_rpm:'Wheel-speed RPM (0x510)',diagnostic_frame:'Last diagnostic frame ID',delta_soc:'Delta SoC',
 balancing:'Cell balancing active',imbalance:'BMS-reported imbalance',charger_connected:'Charger connected',
 display_fan:'Display-reported fan state'};
function fieldLabel(k){return FIELD_LABELS[k]||k.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());}
// Reference-style A4 certificate. Fonts and libraries are bundled for offline use.
export function buildCertificate(report,{jsPDF,qr,fonts,photos=[]},{appendix=true,detailed=false}={}){
 const doc=new jsPDF({unit:'pt',format:[595.92,842.88],compress:true});
 doc.addFileToVFS('Montserrat-Regular.ttf',fonts.regular);doc.addFont('Montserrat-Regular.ttf','Montserrat','normal');
 doc.addFileToVFS('Montserrat-Bold.ttf',fonts.bold);doc.addFont('Montserrat-Bold.ttf','Montserrat','bold');
 const W=595.92,H=842.88,L=30,R=W-30,BLUE='#203FD5',GREY='#727A8C',BLACK='#101113',LIGHT='#E5E8F1';
 const s0=report.snapshot||{};
 const detailedFields=detailed?FIELDS.filter(k=>!STANDARD_FIELDS.has(k)&&s0[k]&&s0[k].fresh):[];
 const DETAIL_ROWS_PER_PAGE=24,DETAIL_PAGES=detailed?Math.max(1,Math.ceil(detailedFields.length/DETAIL_ROWS_PER_PAGE)):0;
 const PHOTO_PAGES=Math.ceil((photos?.length||0)/4),TOTAL=appendix?5+DETAIL_PAGES+PHOTO_PAGES:2;
 const d=report.intake||{},s=report.snapshot||{},make=d.manufacturer||d.profile?.manufacturer||'Not recorded',model=d.model||d.profile?.model||'Not recorded',variant=d.variant||d.profile?.variant||'Not recorded';
 const fresh=k=>s[k]&&s[k].fresh&&Number.isFinite(Number(s[k].value));
 const value=(k,unit='',digits=1)=>fresh(k)?Number(s[k].value).toFixed(digits)+(unit?' '+unit:''):'Not assessed';
 const date=new Date(report.finished_ms||Date.now()),day=date.toLocaleDateString('en-GB',{timeZone:'Asia/Kolkata'}),clock=date.toLocaleTimeString('en-US',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit',hour12:true}).replace(/\u202f/g,' ');
 function text(str,x,y,size=12,bold=false,color=BLACK,align='left') {doc.setFont('Montserrat',bold?'bold':'normal');doc.setFontSize(size);doc.setTextColor(color);doc.text(String(str??''),x,y,{baseline:'top',align});}
 function fit(str,x,y,width,size=12,bold=false,color=BLACK,align='left'){str=String(str??'');doc.setFont('Montserrat',bold?'bold':'normal');let n=size;while(doc.getTextWidth(String(str))*n/doc.getFontSize()>width&&n>6)n-=.25;while(doc.getTextWidth(str)*n/doc.getFontSize()>width&&str.length>3)str=str.slice(0,-4)+'...';text(str,x,y,n,bold,color,align)}
 function para(str,x,y,width,size=8.5,color=GREY,maxLines=10,justify=false){doc.setFont('Montserrat','normal');doc.setFontSize(size);let lines=doc.splitTextToSize(String(str??''),width);if(lines.length>maxLines)lines=[...lines.slice(0,maxLines-1),'See the full inspection record for additional details.'];doc.setTextColor(color);if(justify)doc.text(lines,x,y,{baseline:'top',align:'justify',maxWidth:width,lineHeightFactor:1.45});else lines.forEach((v,i)=>text(v,x,y+i*size*1.45,size,false,color));return y+lines.length*size*1.45}
 function line(x1,y,x2,width=1.2,color=BLACK){doc.setDrawColor(color);doc.setLineWidth(width);doc.line(x1,y,x2,y)}
 function heading(str,x,y,width=R-L,size=15){fit(str,x,y,width,size,true);line(x,y+25,x+width)}
 function row(label,val,x,y,width,size=12){text(label,x,y,size,false,GREY);fit(val,x+width,y,width*.59,size,true,BLACK,'right')}
 function band(y){doc.setFillColor(BLUE);doc.rect(0,y,W,50,'F');
  // Small calendar and shield symbols drawn as vectors.
  doc.setDrawColor('#FFFFFF');doc.setLineWidth(1.4);doc.roundedRect(31,y+18,12,14,1,1);doc.line(31,y+22,43,y+22);doc.line(34,y+15,34,y+20);doc.line(40,y+15,40,y+20);for(let a=0;a<2;a++)for(let b=0;b<2;b++){doc.setFillColor('#FFFFFF');doc.rect(34+a*5,y+25+b*4,1.4,1.4,'F')}
  text('Test date:',49,y+20,10,false,'#FFFFFF');text(day,104,y+20,10,true,'#FFFFFF');text('['+clock+']',173,y+20,10,false,'#FFFFFF');
  doc.setFillColor('#FFFFFF');doc.lines([[6,-2],[6,2],[0,9],[-6,6],[-6,-6],[0,-9]],338,y+18,[1,1],'F',true);doc.setDrawColor(BLUE);doc.setLineWidth(1.2);doc.line(344,y+20,344,y+27);doc.line(341,y+23,347,y+23);
  text('Tested at:',355,y+20,10,false,'#FFFFFF');fit(d.station||'Local inspection station',R,y+20,147,10,true,'#FFFFFF','right');
 }
 function footer(page){fit(d.station_url||d.station||'VoltCheck inspection station',W/2,800,500,12,true,GREY,'center');text('VoltCheck Station 1.0  |  '+page+' / '+TOTAL+(report.demo?'  |  LAYOUT SAMPLE - SYNTHETIC DATA':''),W/2,820,7.4,false,GREY,'center')}
 function subHeader(){fit('Assessment ID: '+report.session_id,L,27,340,11);text('Powered by',402,15,11);text('VOLT CHECK',401,38,18,false,BLUE);band(66)}
 function arc(cx,cy,r,start,end,color,width){doc.setDrawColor(color);doc.setLineWidth(width);let steps=Math.max(2,Math.ceil(Math.abs(end-start)/3)),pts=[];let x0=cx+r*Math.cos(start*Math.PI/180),y0=cy+r*Math.sin(start*Math.PI/180),px=x0,py=y0;for(let i=1;i<=steps;i++){let a=(start+(end-start)*i/steps)*Math.PI/180,x=cx+r*Math.cos(a),y=cy+r*Math.sin(a);pts.push([x-px,y-py]);px=x;py=y}doc.lines(pts,x0,y0,[1,1],'S',false)}
 // Page 1 mirrors the reference's title, band, two columns, gauge and range table.
 text(report.demo?'Diagnostics report - LAYOUT SAMPLE':'Diagnostics report',L,27,12,false,GREY);
 fit('Battery Health Check',L,43,445,36,true,BLUE);text('Powered by',L,95,12,false,GREY);text('VOLT CHECK',L,117,25,false,BLUE);
 if(qr){const q=qr(0,'M');q.addData('VOLTCHECK|'+report.session_id+'|'+(report.evidence_sha256||'DEMO'));q.make();let count=q.getModuleCount(),sz=72/count;doc.setFillColor(BLACK);for(let r=0;r<count;r++)for(let c=0;c<count;c++)if(q.isDark(r,c))doc.rect(487+c*sz,30+r*sz,sz+.03,sz+.03,'F')}
 text('Scan to verify',523,112,8,true,BLUE,'center');text('Assessment ID',523,134,8.4,false,GREY,'center');fit(report.session_id,523,146,95,8.4,false,GREY,'center');band(169);
 heading('Vehicle information',L,233);
 row('Make',make,L,270,260);row('Model',model,L,294,260);
 row('Registration',d.registration||'Not recorded',306,270,259);row('First registered',(d.first_registered||'Not recorded').replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$3/$2/$1'),306,294,259);
 row('Odometer Reading',value('odometer','km',1),306,318,259);
 heading('Battery health',L,378,260);heading('Manufacturer battery warranty',306,378,259);
 {const cap=report.battery_capacity||{};
  const ch=report.charge_level||{};
  row('Battery variant',variant,L,406,260,10.5);
  row('Usable energy',cap.status==='measured'&&cap.usable_capacity_kwh!=null?cap.usable_capacity_kwh.toFixed(3)+' kWh':'Not measured',L,428,260,10.5);
  para(cap.status==='measured'?'Measured this inspection; variant shown for comparison.'
       :'Nameplate variant; usable energy not measured.',L,447,260,7.4,GREY,1);}
 text('State of health*',L,472,12,false,GREY);
 para('BMS-reported value; not an independent capacity test.',L,487,260,7.4,GREY,1);
 const pct=fresh('bms_soh')&&s.bms_soh.value>=0&&s.bms_soh.value<=100?Number(s.bms_soh.value):null;
 arc(160,552,45,135,405,LIGHT,15);if(pct!==null)arc(160,552,45,135,135+270*pct/100,'#AEC1F2',15);
 text(pct===null?'N/A':Math.round(pct)+'%',160,542,pct===null?24:26,true,BLACK,'center');
 const cells=Array.from({length:14},(_,i)=>fresh('cell'+(i+1))?Number(s['cell'+(i+1)].value):null),complete=cells.every(x=>x!==null),actual=cells.filter(x=>x!==null),delta=complete?(Math.max(...actual)-Math.min(...actual))*1000:null;
 row('Cell voltage difference',delta===null?'Not assessed':(Math.round(delta*10)/10)+' mV',L,600,260,11.5);para('Calculated only when all 14 reference channels are fresh.',L,618,260,7.4,GREY,1);
 {const w=report.battery_warranty||{};
  const nv=v=>(v===null||v===undefined||v==='')?'Not verified':String(v);
  const km=v=>(v===null||v===undefined)?'Not verified':Math.round(v).toLocaleString()+' km';
  const mo=v=>(v===null||v===undefined)?'Not verified':v+' months';
  para('Owner-supplied warranty terms, recorded at intake. Not independently verified with the manufacturer; '
       +'confirm the applicable terms, registration date, distance and transfer conditions before relying on them.',306,409,259,7.6,GREY,4);
  const wrows=[['Distance limit',km(w.terms_km)],['Duration',mo(w.terms_months)],['Provider',nv(w.provider)],
               ['In warranty period',nv(w.status==='unknown'?null:w.status)],
               ['Remaining duration',mo(w.months_remaining)],['Remaining distance',km(w.km_remaining)]];
  for(const [i,[label,v]] of wrows.entries())row(label,v,306,460+i*24,259,11.3);}
 heading('Real range',L,639);
 para('Estimated range depends on usable energy and future riding conditions. No validated range prediction model is attached to this assessment.',L,674,R-L,8.1,GREY,2);
 const columns=[218,374,530];['Urban riding','Mixed riding','Highway riding'].forEach((v,i)=>text(v,columns[i],707,11,false,GREY,'center'));
 ['Summer','Winter'].forEach((season,i)=>{text(season,L,731+i*24,12,false,GREY);columns.forEach(x=>text('Not assessed',x,732+i*24,10,true,BLACK,'center'))});footer(1);
 // Page 2: cell bars, measured spread and pack data in the same positions as reference.
 doc.addPage();subHeader();heading('Cell voltage balance',L,138);
 {// Right-aligned under the heading rule (at y+25=163), with a clear gap below it.
  const ly=178,sz=7.6,gapSwatchText=5,gapEntries=16;
  doc.setFont('Montserrat','normal');doc.setFontSize(sz);
  const lbl1='Fresh cell reading',lbl2='Missing or stale channel ("n/a")';
  const w1=9+gapSwatchText+doc.getTextWidth(lbl1),w2=9+gapSwatchText+doc.getTextWidth(lbl2);
  let bx=R-w1-gapEntries-w2;
  doc.setFillColor(BLUE);doc.rect(bx,ly,9,9,'F');
  text(lbl1,bx+9+gapSwatchText,ly-1,sz,false,GREY);
  bx+=w1+gapEntries;
  doc.setDrawColor('#D7DCE7');doc.setLineWidth(.8);doc.rect(bx,ly,9,9);
  text(lbl2,bx+9+gapSwatchText,ly-1,sz,false,GREY);}
 const chart={x:78,y:197,w:482,h:119};let min=actual.length?Math.min(...actual):0,max=actual.length?Math.max(...actual):0;
 // A 1 mV spread is invisible on a 0-to-4.5 V axis, so the axis is zoomed to the
 // readings themselves with at least 2 mV of headroom. The baseline is therefore
 // not zero and is labelled as such directly under the chart.
 const spread=actual.length?max-min:0,pad=Math.max(spread*0.3,0.002);
 let lo=actual.length?min-pad:0,hi=actual.length?max+pad:4.5;
 doc.setDrawColor(GREY);doc.setLineWidth(1);doc.line(chart.x,chart.y,chart.x,chart.y+chart.h);doc.line(chart.x,chart.y+chart.h,chart.x+chart.w,chart.y+chart.h);
 text(actual.length?hi.toFixed(3)+' V':'V',72,chart.y-2,7,false,GREY,'right');text(actual.length?lo.toFixed(3)+' V':'No data',72,chart.y+chart.h-5,7,false,GREY,'right');
 if(actual.length){const midv=(lo+hi)/2;text(midv.toFixed(3)+' V',72,chart.y+chart.h/2-3,7,false,GREY,'right');
  doc.setDrawColor('#E5E8F1');doc.setLineWidth(.5);doc.line(chart.x,chart.y+chart.h/2,chart.x+chart.w,chart.y+chart.h/2);}
 doc.setFont('Montserrat','normal');doc.setFontSize(10);doc.setTextColor(GREY);doc.text('Voltage (V)',40,290,{angle:90});
 text('Cell channel',319,chart.y+chart.h+22,9,false,GREY,'center');
 const gap=chart.w/14,bw=gap*.52;
 cells.forEach((v,i)=>{const x=chart.x+i*gap+gap*.24;
  if(v!==null){const h=Math.max(2,(v-lo)/(hi-lo)*chart.h);
   doc.setFillColor(BLUE);doc.rect(x,chart.y+chart.h-h,bw,h,'F');
   text(v.toFixed(4),x+bw/2,chart.y+chart.h-h-9,5.3,true,BLACK,'center');}
  else{doc.setDrawColor('#D7DCE7');doc.setLineWidth(.8);doc.rect(x,chart.y+8,bw,chart.h-8);
   text('n/a',x+bw/2,chart.y+chart.h/2,5.6,false,GREY,'center');}
  text(i+1,x+bw/2,chart.y+chart.h+5,6.5,false,GREY,'center');});
 if(actual.length)para('Vertical axis starts at '+lo.toFixed(3)+' V, not zero, so millivolt differences between cells are visible. '
  +'Channels without a fresh reading are drawn empty and are never averaged or interpolated.',L,chart.y+chart.h+38,R-L,7.2,GREY,2);
 if(!actual.length)text('No fresh cell-voltage channels were recorded.',314,260,11,false,GREY,'center');
 heading('Voltage difference between cells',L,396,260,12);heading('Battery pack data',306,396,259,12);
 row('Min voltage',complete?min.toFixed(4)+' V':'Not assessed',L,424,260,11);row('Max voltage',complete?max.toFixed(4)+' V':'Not assessed',L,446,260,11);
 doc.setFillColor('#DCE1EA');doc.roundedRect(38,480,245,20,10,10,'F');if(delta!==null){let x=38+Math.min(100,delta)/100*245;doc.setDrawColor(BLUE);doc.setLineWidth(2.5);doc.line(x,480,x,500);text((Math.round(delta*10)/10)+' mV',Math.min(260,Math.max(50,x)),466,8,false,GREY,'center')}else text('Not assessed',160,485,9,false,GREY,'center');
 text('0 mV',L,505,8,false,GREY);text('100 mV',290,505,8,false,GREY,'right');
 para('A voltage spread is a snapshot, not an internal-resistance or capacity test.',L,524,260,7.4,GREY,2);
 const pack=[['Fresh reference channels',actual.length+' / 14'],['State of charge*',value('soc','%',1)],['Pack temperature*',value('temp1','°C',1)],['Pack voltage*',value('voltage','V',2)],['Pack current*',value('current','A',2)]];
 pack.forEach(([k,v],i)=>row(k,v,306,424+i*22,259,11));text('*As observed at time of test; reference units.',306,524,7.4,false,GREY);
 heading('About This Assessment',L,552);
 {let ay=590;   // gap below the heading rule at 577
  const ap=t=>{ay=para(t,L,ay,R-L,7.1,GREY,8,true)+6;};
  ap('This assessment provides a structured technical overview of the inspected electric two-wheeler, combining vehicle identification details, battery-management-system observations, individual cell-voltage information, guided electrical checks and technician-recorded physical inspection findings. The objective is to document the vehicle\u2019s observable condition at the time of inspection and provide a consolidated reference for evaluating its battery and selected electrical systems.');
  ap('Diagnostic information is obtained through passive vehicle communication monitoring and interpreted using the configured Ather CAN reference decoder. Reported parameters, signal names, units and channel mappings are dependent on the accuracy and compatibility of the supplied reference definitions. The validity of these interpretations must therefore be considered in the context of the inspected vehicle, available communication data and measurement quality.');
  ap('Battery-related indicators must be interpreted according to their actual measurement source. State of health and other battery-management parameters may represent values reported by the vehicle\u2019s BMS rather than independently established laboratory measurements. Usable battery energy, internal resistance and actual driving range require appropriate measurement procedures and cannot be conclusively established from a limited passive diagnostic observation. Cell-voltage balance represents the difference between the available individual cell readings at the time of inspection and should not, by itself, be treated as proof of overall battery condition.');
  ap('The inspection also documents guided switch-response observations, manual physical checks, available fault information and other diagnostic findings. Missing, stale or inconclusive readings are identified rather than treated as confirmed results. Warranty information is recorded separately according to its available source and verification status, and must not be interpreted as manufacturer confirmation unless independently validated.');
  ap('Photographic evidence, captured inspection observations, diagnostic records and associated data files are retained as part of the station\u2019s assessment record. Together, these provide a traceable account of the inspection and its findings, supporting subsequent review, comparison and follow-up testing where required.');}
 footer(2);
 if(appendix){
  doc.addPage();subHeader();heading('Diagnostic inspection record',L,138);
  row('Owner',d.owner_name||'Not recorded',L,175,260,10);row('Technician',d.technician||'Not recorded',306,175,259,10);
  row('Contact',d.owner_phone||'Not recorded',L,195,260,10);row('VIN / chassis',d.vin||'Not recorded',306,195,259,10);
  text('Guided CAN observations',L,230,13,true);let y=256;
  text('CHECK',L,y,8,true,GREY);text('RESULT',220,y,8,true,GREY);text('EVIDENCE / REASON',330,y,8,true,GREY);line(L,y+15,R,.7,LIGHT);y+=25;
  for(let c of report.checks||[]){text(c.title,L,y,10);text(c.status==='observed'?'Observed':'Not observed',220,y,9,true,c.status==='observed'?BLUE:GREY);para(c.status==='observed'?(report.demo?'Simulated transition':'Confirmed rest state then '+(c.kind==='momentary'?'activation':'change')+(c.source_observed?' on '+c.source_observed:'')):(c.reason||'Not recorded'),330,y,235,8,GREY,2);y+=35}
  heading('Manual checks',L,595,260,12);heading('Technician notes',306,595,259,12);
  Object.entries(report.manual||{}).forEach(([k,v],i)=>row(k.replaceAll('_',' '),v.replaceAll('_',' '),L,627+i*19,260,9));
  para(report.technician_notes&&report.technician_notes.trim()?report.technician_notes:'No notes were recorded for this inspection.',306,627,259,8.5,GREY,9);
  text('Report integrity checksum (not an issuer signature)',L,741,7.5,false,GREY);fit(report.evidence_sha256||'DEMONSTRATION - NO LIVE EVIDENCE',L,756,R-L,7,false,GREY);footer(3);
  // Page 4: the battery analysis - charge level, health, measured capacity.
  // Page 5: fault register, charger behaviour and data quality. Fixed positions,
  // because the earlier cascading layout overflowed once the health block grew.
  const C4=report.battery_capacity||{},F4=report.faults||{},G4=report.charger_health||{},Q4=report.quality||{};
  const CH=report.charge_level||{},HE=report.battery_health||{};
  const na=v=>(v===null||v===undefined||v==='')?'Not recorded':String(v);
  const nu=(v,suf,dp)=>(v===null||v===undefined)?'Not recorded':(dp!==undefined?Number(v).toFixed(dp):String(v))+(suf||'');

  doc.addPage();subHeader();heading('Battery analysis',L,138);
  text('Charge level estimate',L,168,12,true);
  row('Best estimate',CH.best_estimate_pct!=null?CH.best_estimate_pct+' %':'Not established',L,192,260,9.5);
  row('Basis',na(CH.best_estimate_basis),306,192,259,9.5);
  row('Open-circuit estimate',CH.ocv&&CH.ocv.soc_pct!=null?CH.ocv.soc_pct+' % at '+CH.ocv.cell_v+' V/cell':'Not available',L,211,260,9.5);
  row('BMS-reported',CH.bms&&CH.bms.soc_pct!=null?CH.bms.soc_pct+' %':'Not available',306,211,259,9.5);
  row('Agreement',CH.agreement?CH.agreement.verdict+' ('+(CH.agreement.difference_pct>0?'+':'')+CH.agreement.difference_pct+' points)':'Not comparable',L,230,260,9.5);
  row('Cells in series',CH.series&&CH.series.count?String(CH.series.count):'Not determined',306,230,259,9.5);
  row('Energy remaining at this level',nu(CH.usable_energy_remaining_wh,' Wh'),L,249,260,9.5);
  row('Samples at rest',CH.ocv?String(CH.ocv.samples_at_rest):'0',306,249,259,9.5);
  para((CH.limits||'')+' '+((CH.ocv&&CH.ocv.reason)||''),L,270,R-L,7.4,GREY,3);

  text('Battery health assessment',L,316,12,true);
  // Result and Confidence are short labelled values, set left-aligned like the
  // indicator table below rather than right-aligned in a narrow column - a long
  // grade such as "insufficient evidence" had almost no room before "Confidence"
  // and read as cramped.
  text('Result',L,340,9,false,GREY);
  fit(String(HE.grade||'').replaceAll('_',' ')||'Not assessed',100,340,175,9.5,true,BLACK);
  text('Confidence',306,340,9,false,GREY);
  fit(na(HE.confidence),384,340,90,9.5,true,BLACK);
  let hy=362;
  if(HE.confidence_basis)hy=para('Confidence basis: '+HE.confidence_basis,L,358,R-L,7.2,GREY,2)+10;
  text('INDICATOR',L,hy,7.6,true,GREY);text('MEASUREMENT / VERDICT',260,hy,7.6,true,GREY);
  line(L,hy+12,R,.7,LIGHT);hy+=22;
  for(const ind of (HE.indicators||[]).slice(0,5)){
   text(ind.label,L,hy,8.4,false,BLACK);
   fit(ind.value?ind.value+' - '+ind.verdict:ind.verdict,260,hy,R-260,8.4,false,GREY);
   hy+=15.5;}
  hy+=8;
  hy=para(HE.summary||'',L,hy,R-L,7.6,GREY,3)+8;
  if((HE.to_raise_confidence||[]).length)hy=para('To raise confidence: '+HE.to_raise_confidence.join('; ')+'.',L,hy,R-L,7.6,GREY,3)+8;
  hy=para(HE.limits||'',L,hy,R-L,7.2,GREY,3)+20;

  // The rest of the page follows wherever the health block actually ended,
  // instead of a fixed y that left a large empty gap or risked overlap.
  text('Usable capacity measurement',L,hy,12,true);hy+=24;
  row('Result',C4.status==='measured'?'Measured this inspection':'Insufficient measurement data',L,hy,260,9.5);
  row('Usable capacity',nu(C4.usable_capacity_kwh,' kWh',3),306,hy,259,9.5);hy+=19;
  row('Usable charge',nu(C4.usable_capacity_ah,' Ah',2),L,hy,260,9.5);
  row('Against nameplate',nu(C4.capacity_soh_pct,' %'),306,hy,259,9.5);hy+=19;
  row('State of charge span',C4.delta_soc_pct===null||C4.delta_soc_pct===undefined?'Not recorded':C4.soc_start+' to '+C4.soc_end+' % ('+C4.delta_soc_pct+' %)',L,hy,260,9.5);
  row('Energy moved',nu(C4.energy_throughput_wh,' Wh',1),306,hy,259,9.5);hy+=22;
  para((C4.reason||'')+' '+(C4.limits||''),L,hy,R-L,7.4,GREY,6);
  footer(4);

  doc.addPage();subHeader();heading('Diagnostic detail',L,138);
  text('Manufacturer fault codes',L,168,12,true);
  row('Fault frame 0x104',F4.frame_received?'Received':'Not received',L,192,260,9.5);
  row('Active faults',F4.frame_received?String(F4.active_count||0):'Unknown',306,192,259,9.5);
  let fy=218;
  if(F4.active&&F4.active.length){for(const x of F4.active.slice(0,10)){
    text('bit '+x.bit,L,fy,8.4,false,GREY);fit(x.label,L+48,fy,R-L-48,8.4,false,BLACK);fy+=14;}
   if(F4.active.length>10){text('and '+(F4.active.length-10)+' more; see report.json',L,fy,8,false,GREY);fy+=14;}}
  else{para(F4.frame_received?'No fault bits were set at any point during this inspection.':(F4.note||'Fault state could not be read.'),L,fy,R-L,8.4,GREY,2);fy+=22;}
  para(na(F4.labels_source)+' A clear fault register is not a mechanical or safety clearance.',L,fy+6,R-L,7.4,GREY,2);

  text('Charger health',L,470,12,true);
  row('Result',G4.outcome_label||'Not tested',L,494,260,9.5);
  row('Handshake frames',G4.handshake_observed?'Received':'Not received',306,494,259,9.5);
  row('Peak output power',nu(G4.peak_output_power_w,' W',0),L,513,260,9.5);
  row('Peak output current',nu(G4.peak_output_current_a,' A',2),306,513,259,9.5);
  para((G4.notes||[]).join(' '),L,535,R-L,7.4,GREY,4);

  text('Data quality',L,600,12,true);
  row('Overall result',String(report.status||'').replaceAll('_',' '),L,624,260,9.5);
  row('Recorder interruptions',na(Q4.recorder_interruptions),306,624,259,9.5);
  row('Missing or stale essentials',(Q4.missing_or_stale_essential_signals||[]).join(', ')||'None',L,643,260,9.5);
  row('Transport gaps',na(Q4.transport_gaps),306,643,259,9.5);
  text('Report integrity checksum (not an issuer signature)',L,741,7.5,false,GREY);
  fit(report.evidence_sha256||'DEMONSTRATION - NO LIVE EVIDENCE',L,756,R-L,7,false,GREY);
  footer(5);
  // Detailed parameters: every decoded V6 field the standard report does not
  // already surface, for a reader who wants the full bus dump rather than the
  // curated summary. Source: the V6 CAN map (ATHER-OBD-READER, SAM0-0/github).
  let detailPage=6;
  if(detailed&&detailedFields.length){
   for(let p0=0;p0<detailedFields.length;p0+=DETAIL_ROWS_PER_PAGE){
    doc.addPage();subHeader();heading('Detailed parameters',L,138);
    if(p0===0)para('Every additional V6-decoded field that was fresh at the end of this inspection and is not already shown earlier in this report. Values are as decoded; none are independently verified.',L,160,R-L,7.6,GREY,2);
    let dy=p0===0?188:160;
    for(const k of detailedFields.slice(p0,p0+DETAIL_ROWS_PER_PAGE)){
     const v=s0[k];let val=v.value;if(typeof val==='number')val=Number.isInteger(val)?val:Math.round(val*1000)/1000;
     text(fieldLabel(k),L,dy,8.4,false,GREY);fit(String(val),330,dy,R-330,8.4,true,BLACK,'right');dy+=16;
    }
    footer(detailPage++);
   }
  }
  // Pages after that: operator photographs, four to a page.
  if(photos&&photos.length){
   const cols=2,cw=(R-L-18)/cols,chh=cw*0.75;let idx=0,page=detailPage;
   while(idx<photos.length){
    doc.addPage();subHeader();heading('Vehicle photographs',L,138);
    for(let i=0;i<4&&idx<photos.length;i++,idx++){
     const ph=photos[idx],cx=L+(i%cols)*(cw+18),cy=175+Math.floor(i/cols)*(chh+58);
     try{doc.addImage(ph.dataUrl,'JPEG',cx,cy,cw,chh);}
     catch(e){doc.setDrawColor(LIGHT);doc.setLineWidth(1);doc.rect(cx,cy,cw,chh);text('Image unavailable',cx+8,cy+chh/2,8,false,GREY);}
     fit(ph.title||ph.slot||'Photograph',cx,cy+chh+6,cw,10,true);
     text(ph.captured_ms?fmtDateTime(ph.captured_ms):'Time not recorded',cx,cy+chh+20,7.5,false,GREY);
     fit('SHA-256 '+String(ph.sha256||'').slice(0,32),cx,cy+chh+31,cw,7,false,GREY);
    }
    para('Operator-captured photographs, downscaled in this browser. Their hashes are covered by the report checksum. Images record appearance at the time of inspection and do not authenticate the vehicle or its history.',L,742,R-L,7.5,GREY,2);
    footer(page++);
   }
  }
 }
 doc.setProperties({title:'Battery Health Check - '+report.session_id,subject:'Passive inspection record; reference decoding',author:d.station||'VoltCheck Station',creator:'VoltCheck Station 1.0'});return doc;
}
let fontsPromise;
async function browserFonts(){if(!fontsPromise)fontsPromise=Promise.all(['Regular','Bold'].map(async name=>{let r=await fetch('fonts/Montserrat-'+name+'.ttf');if(!r.ok)throw Error('Bundled certificate font unavailable');let b=new Uint8Array(await r.arrayBuffer()),str='';for(let i=0;i<b.length;i+=8192)str+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(str)})).then(([regular,bold])=>({regular,bold}));return fontsPromise}
export async function downloadCertificate(report,photos=[],detailed=false){let doc=buildCertificate(report,{jsPDF:window.jspdf.jsPDF,qr:window.qrcode,fonts:await browserFonts(),photos},{detailed});doc.save(report.session_id+(detailed?'-detailed':'')+'-certificate.pdf')}
