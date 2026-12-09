import {downloadCertificate} from './certificate.mjs';
import {PHOTO_SLOTS,photoCoverage,fmtTime,fmtDateTime} from './engine.mjs';
const $=s=>document.querySelector(s),E=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icons={arrow:'<path d="M4 12h15M13 6l6 6-6 6"/>',check:'<path d="m5 12 4 4L19 6"/>',switch:'<path d="M12 3v9M6.3 5.5a8 8 0 1 0 11.4 0"/>',stand:'<path d="M7 5h7v9l-5 6M14 14l5 6M6 20h14"/>',document:'<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6M9 16h6"/>',listening:'<path d="M4 12h3l3-7 4 14 3-7h3"/>'};
function icon(name){return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]||icons.arrow}</svg>`}
function arrow(){return icon('arrow')}function checkIcon(){return icon('check')}function switchIcon(){return icon('switch')}function standIcon(){return icon('stand')}function documentIcon(){return icon('document')}function listeningIcon(){return icon('listening')}
function openInfo(title,body,drawer=false){let m=$('#modal');m.className=drawer?'drawer':'';$('#modalContent').innerHTML=`<h2>${E(title)}</h2>${body}`;$('#closeModal').onclick=()=>m.close();m.oncancel=()=>m.close();m.showModal()}
function connectDevice(){openInfo('Connect device',`<p class="dialog-copy">Live checks run through the local station service.</p><ol class="setup-steps"><li><span>01</span><div><h3>Join VoltCheck-CAN</h3><p>Password: <code>VoltCheck29</code></p></div></li><li><span>02</span><div><h3>Run the service</h3><div class="command"><code>python3 station.py</code><button class="text-button" data-action="copy-command">Copy</button></div></div></li><li><span>03</span><div><h3>Open the local station</h3><p><a href="http://127.0.0.1:8765/" target="_blank">127.0.0.1:8765</a></p></div></li></ol><a class="primary" href="VoltCheck-Station.zip" download>Download package ${arrow()}</a><div class="drawer-footer"><button class="text-button" data-action="demo">Try without a vehicle</button><a class="text-button" href="START-HERE.md">Setup guide</a></div>`,true)}
function profileInfo(){openInfo('Diagnostic profile',`<dl class="profile-info"><div><dt>Vehicle</dt><dd>Ather Rizta · 2.9 kWh</dd></div><div><dt>Source</dt><dd>V6 reference CAN map</dd></div><div><dt>Validation</dt><dd>Vehicle-specific signal validation pending</dd></div><div><dt>Interface</dt><dd>Passive CAN · 500 kbps</dd></div></dl><p class="dialog-copy">Decoded battery, cell, charger, motor, identity, control, motion and reference fault fields are shown as observations. They do not independently establish usable capacity, diagnostic accuracy, physical brake performance or remaining warranty.</p><p class="dialog-copy">The dashboard range is the vehicle-reported display value; no validated range model is attached.</p>`)}
const vehicleImages={'Rizta':{src:'images/rizta-grey.png',label:'Model reference'},'Rizta S':{src:'images/rizta-s.webp',label:'Model reference'},'Rizta Z':{src:'images/rizta-z.webp',label:'Model reference'},'450S':{src:'images/450s.webp',label:'Model reference'},'450X':{src:'images/450x.webp',label:'Model reference'},'450 Apex':{src:'images/450-apex.webp',label:'Model reference'},'Konarc S':{src:'images/konarc.webp',label:'Konarc family reference'},'Konarc Z':{src:'images/konarc.webp',label:'Konarc family reference'}};
function vehiclePhoto(model,kind='preview'){let photo=vehicleImages[model];return photo?`<div class="vehicle-photo photo-${kind}"><img src="${photo.src}" alt="Ather ${E(model)}${model.startsWith('Konarc')?' family reference':''}" width="1080" height="600" ${kind==='thumb'?'loading="lazy"':'fetchpriority="high"'} decoding="async"><span class="photo-fallback" aria-hidden="true">${E(model)}</span></div>`:`<div class="model-wordmark">${E(model)}</div>`}
document.addEventListener('error',e=>{if(e.target.matches?.('.vehicle-photo img')){e.target.closest('.vehicle-photo').classList.add('photo-unavailable');e.target.alt='';}},true);
const profile={id:'ather-rizta-2.9-reference-v6',manufacturer:'Ather',model:'Rizta',variant:'2.9 kWh'};
const steps=[['key','key_on','Key switch','Switch the key OFF. Wait for an OFF message.','Turn the key ON. Leave the scooter stationary.',false,true],['stand','side_stand','Side stand','Lower the side stand fully.','Support the stationary scooter securely with both feet, then raise the side stand. Do not touch the throttle.',true,false],['front','front_brake','Front brake switch','Release the front brake lever.','Squeeze and hold the front brake lever.',false,true],['rear','rear_brake','Rear brake switch','Release the rear brake lever.','Squeeze and hold the rear brake lever.',false,true],['left','indicator_left','Left indicator','Switch indicators OFF.','Switch the LEFT indicator ON.',false,true],['right','indicator_right','Right indicator','Switch indicators OFF.','Switch the RIGHT indicator ON.',false,true],['beam','high_beam','High beam switch','Select low beam.','Select and hold high beam.',false,true],['horn','horn','Horn switch','Release the horn button.','Press the horn briefly, holding for about half a second.',false,true]].map(([id,signal,title,prepare,action,from,to,can_id=0x102,mode='fixed'])=>({id,signal,title,prepare,action,from,to,can_id,mode}));
let catalogue=null;
let state={view:'workspace',step:0,local:false,demo:false,token:null,status:null,selected:'key',report:null,reportIntegrity:'',draft:{manufacturer:'Ather',model:'Rizta',variant:'2.9 kWh',station:'',technician:'',owner_name:'',owner_phone:'',registration:'',vin:'',route_type:'mixed',carried_load_kg:'',consent:false,warranty_provider:'',warranty_start:'',warranty_months:'',warranty_km:'',warranty_document_ref:''},manual:{tyres:'',brakes:'',lights:'',battery_casing:'',wiring:''},notes:''};
let demoChecks={},demoCurrent=null,gpsWatch=null,wake=null,polling=false;
let photos=[],photoUrls={},pendingSlot=null,discovery=null;
function askReason(){return new Promise(resolve=>{let m=$('#modal');m.className='';$('#modalContent').innerHTML='<h2>Not observed</h2><p>Add a reason for the inspection record.</p><label class="field">Reason<textarea id="skipReason" rows="3" placeholder="For example: no key-OFF traffic was received."></textarea></label><button id="saveSkip" class="primary" style="margin:15px 0">Save observation</button>';let close=()=>{m.close();resolve(null)};$('#closeModal').onclick=close;m.oncancel=close;$('#saveSkip').onclick=()=>{let v=$('#skipReason').value.trim();if(!v){toast('Enter a reason first.');return}m.close();resolve(v)};m.showModal();$('#skipReason').focus()})}
function toast(s){clearTimeout(toastTimer);$('#toast').textContent=s;$('#toast').classList.add('visible');toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),5000)}
async function api(path,data){let r=await fetch(path,{method:data?'POST':'GET',headers:data?{'Content-Type':'application/json','X-Station-Token':state.token}:{},body:data?JSON.stringify(data):undefined});let j=await r.json();if(!r.ok)throw Error(j.error||'Station request failed');return j}
function catalogueModels(){return ['Rizta',...(catalogue?.models||[]).map(m=>m.name),'Other model']}
function catalogueBatteries(model){if(model==='Rizta')return ['2.9 kWh','Other variant'];let rows=(catalogue?.variants||[]).filter(v=>v.model===model),options=[...new Set(rows.flatMap(v=>v.battery_capacity_options_kwh||[]))].sort((a,b)=>a-b).map(v=>v+' kWh');for(let v of rows)if(!v.battery_capacity_options_kwh?.length)options.push('Not published ('+v.idc_range_km+' km IDC)');return [...new Set(options)].length?[...new Set(options)]:['Not published']}
function selectedCatalogueRows(){return (catalogue?.variants||[]).filter(v=>v.model===state.draft.model&&((v.battery_capacity_options_kwh||[]).some(n=>state.draft.variant===n+' kWh')||(!v.battery_capacity_options_kwh?.length&&state.draft.variant==='Not published ('+v.idc_range_km+' km IDC)')))}
function catalogueSummary(){let rows=selectedCatalogueRows();if(!rows.length)return state.draft.model==='Rizta'?'<p class="hint">Existing generic CAN reference. Choose Rizta S or Z above to browse the manufacturer’s current trim specifications.</p>':'';let v=rows[0];return `<div class="tip"><strong>Manufacturer reference · ${E(catalogue.snapshot_date)}</strong>Variant code: ${E(v.variant_code||'Not published')}<br>Installed-capacity label: ${E(v.battery_capacity_label||'Not published')}<br>IDC: ${E(v.idc_range_km??'Not published')} km · Top speed: ${E(v.top_speed_kmh??'Not published')} km/h<br><a href="${E(v.source_url)}" target="_blank" rel="noopener">Official specification source</a>${v.battery_capacity_mapping_note?'<p class="hint">'+E(v.battery_capacity_mapping_note)+'</p>':''}<p class="hint">Manufacturer figures are reference claims, not inspected-vehicle measurements or ML predictions.</p></div>`}
function mapped(){return state.draft.manufacturer==='Ather'&&state.draft.model==='Rizta'&&state.draft.variant==='2.9 kWh'}

function intro(title,desc){let names={'New vehicle inspection':'New inspection','Inspection records':'Inspections','Set up your inspection station':'Station settings','Ather vehicle catalogue':'Vehicle catalogue'};return `<div class="page-title"><h1 tabindex="-1">${E(names[title]||title)}</h1>${state.view==='catalogue'?`<span class="quiet">Updated ${E(catalogue?.snapshot_date||'—')}</span>`:''}</div>`}
function sidebar(){return ""}
function stepper(){return `<nav class="workflow" aria-label="Inspection progress" style="--progress:${state.step*25}%">${['Vehicle','Owner','Checks','Review','Report'].map((x,i)=>`<button data-step="${i}" ${i>state.step?'disabled':''} ${i===state.step?'aria-current="step"':''} class="${i===state.step?'active':i<state.step?'done':''}"><span>${String(i+1).padStart(2,'0')}</span>${x}</button>`).join('')}</nav>`}
function select(key,label,options){return `<label class="field">${label}<select data-field="${key}">${options.map(v=>`<option ${state.draft[key]===v?'selected':''}>${E(v)}</option>`).join('')}</select></label>`}
function input(key,label,type='text',optional=false){return `<label class="field">${label}${optional?'':'<span class="required" aria-hidden="true"> *</span>'}<input data-field="${key}" type="${type}" value="${E(state.draft[key])}" ${optional?'':'required'} autocomplete="${key==='owner_name'?'name':key==='owner_phone'?'tel':'off'}"></label>`}
function banner(){return state.demo?'<div class="demo-note">Demo session <span>No vehicle connected</span></div>':''}
let lastRoute='',pageTransition=null,detailKey='',busyAction=false,toastTimer;
function updateConnection(){let key=state.demo?'demo':state.local?(state.status?.connected?'online':'offline'):'unlinked',el=$('#connection');if(el.dataset.status===key)return;el.dataset.status=key;let label={demo:'Demo mode',online:'Bridge connected',offline:'Bridge offline',unlinked:'Connect device'}[key];el.innerHTML=`<span class="status-dot"></span><span class="connection-label">${label}</span>`;el.setAttribute('aria-label',label)}
function render(){let route=state.view+':'+state.step,changed=route!==lastRoute;lastRoute=route;let field=document.activeElement?.dataset?.field;let paint=()=>{renderNow();if(field&&!changed)document.querySelector(`[data-field="${field}"]`)?.focus({preventScroll:true});if(changed){$('#app h1')?.focus({preventScroll:true});window.scrollTo({top:0,behavior:'instant'})}};if(changed&&document.startViewTransition&&!matchMedia('(prefers-reduced-motion: reduce)').matches){pageTransition?.skipTransition();pageTransition=document.startViewTransition(paint);pageTransition.finished.catch(()=>{})}else paint()}

function renderNow(){
 updateConnection();
 document.querySelectorAll('.nav').forEach(n=>{let active=n.dataset.view===state.view;n.classList.toggle('active',active);if(active)n.setAttribute('aria-current','page');else n.removeAttribute('aria-current')});
 if(state.view==='catalogue')return renderCatalogue();if(state.view==='setup')return renderSetup();if(state.view==='records')return renderRecords();
 $('#app').innerHTML=intro('New vehicle inspection','Select the vehicle, register the owner and complete the guided checks.')+banner()+stepper()+`<div id="workspace"></div>`;
 if(state.step===0)renderVehicle();if(state.step===1)renderOwner();if(state.step===2)renderChecks();if(state.step===3)renderReview();if(state.step===4)renderReport();
}
function renderVehicle(){let d=state.draft,rows=selectedCatalogueRows(),v=rows[0],rizta=d.model.startsWith('Rizta');$('#workspace').innerHTML=`<div class="vehicle-layout"><section class="vehicle-form"><h2>Vehicle details</h2><div class="fields">${select('manufacturer','Manufacturer',['Ather','Other manufacturer'])}${d.manufacturer==='Ather'?select('model','Model',catalogueModels()):input('model','Model')}<div class="span2">${d.manufacturer==='Ather'?select('variant','Battery',catalogueBatteries(d.model)):input('variant','Battery')}</div></div><div class="profile-line"><span class="small-dot ${mapped()?'available':''}"></span><span>${mapped()?'Reference decoder':'No diagnostic profile'}</span><button class="text-button" data-action="profile-info" aria-label="View diagnostic profile details">Details</button></div>${!mapped()?'<p class="inline-note">Live checks are unavailable for this variant.</p>':''}<div class="form-actions"><button class="primary" data-action="vehicle-next" ${mapped()?'':'disabled'}>Continue ${arrow()}</button></div></section><figure class="vehicle-reference">${d.manufacturer==='Ather'?vehiclePhoto(d.model):'<div class="model-wordmark">'+E(d.model)+'</div>'}<figcaption><div><span class="quiet">${E(vehicleImages[d.model]?.label||'Vehicle')}</span><h3>${E(d.manufacturer)} ${E(d.model)}</h3></div><span class="vehicle-battery">${E(d.variant)}</span></figcaption>${v?`<div class="reference-spec"><span>Manufacturer IDC</span><b>${E(v.idc_range_km??'—')} km</b><span>Top speed</span><b>${E(v.top_speed_kmh??'—')} km/h</b></div>`:''}</figure></div>`}
function renderOwner(){$('#workspace').innerHTML=`<form id="intake" class="intake-form"><section class="form-section"><h2>Owner</h2><div class="fields">${input('owner_name','Full name')}${input('owner_phone','Phone number','tel',true)}</div></section><section class="form-section"><h2>Vehicle</h2><div class="fields">${input('registration','Registration number')}${input('vin','VIN / chassis number','text',true)}<div class="field vin-capture"><span>Read from the plate</span><button type="button" class="secondary" data-action="vin-photo">Photograph VIN plate</button><span class="hint">${cameraAvailable()?(ocrAvailable()?'Line the number up in the frame; it is read automatically, then you confirm it.':'Line the number up in the frame, then type it from the capture.'):(ocrAvailable()?'Reads the number from a photo, then asks you to confirm it.':'Shows the plate large so you can type the number.')}</span></div><input type="file" id="vinInput" accept="image/*" capture="environment" hidden>${input('first_registered','First registered','date',true)}</div></section><section class="form-section"><h2>Manufacturer battery warranty</h2><p class="hint">Copy the terms from the owner's warranty paperwork. These are used to work out remaining cover and are not verified with the manufacturer.</p><div class="fields">${input('warranty_provider','Warranty provider','text',true)}${input('warranty_start','Warranty start date','date',true)}${input('warranty_months','Term (months)','number',true)}${input('warranty_km','Distance limit (km)','number',true)}${input('warranty_document_ref','Document / policy reference','text',true)}</div></section><section class="form-section"><h2>Station</h2><div class="fields">${input('station','Centre / branch')}${input('technician','Technician')}</div></section><details class="optional-section"><summary>Ride details <span>Optional</span></summary><div class="fields">${select('route_type','Route',['city','highway','mixed'])}${input('carried_load_kg','Rider + passenger + luggage (kg)','number',true)}</div></details><label class="consent"><input type="checkbox" data-field="consent" ${state.draft.consent?'checked':''} required><span>Owner consent received for inspection and data recording.</span></label><div class="form-actions"><button type="button" class="text-button" data-action="back">Back</button><button class="primary" ${!state.local&&!state.demo?'disabled':''}>Start inspection ${arrow()}</button></div>${!state.local&&!state.demo?'<button type="button" class="text-button connection-help" data-action="connect">Connect a device to start</button>':''}</form>`;$('#intake').onsubmit=async e=>{e.preventDefault();await act(async()=>{if(state.demo){state.draft.session_id='DEMO-'+Date.now();demoChecks={};state.status={active:state.draft.session_id,signals:{},checks:{},samples:0,phase:'stationary'}}else{let r=await api('/api/intake',{...state.draft,profile_id:profile.id});state.draft.session_id=r.id;await loadPhotos(r.id);await refreshStatus()}state.step=2;render()},e.submitter)}}
function metric(name,key,unit){return `<div class="live-metric"><span>${name}</span><strong data-metric="${key}">—</strong><small>${unit}</small></div>`}

const FAULT_LABELS=['Battery controller not responding','Motor controller not responding','Dashboard not responding','Charger not responding','High-power relay failed to turn on','High-power relay failed to turn off','Charging plug not detected','Tail lamp circuit fault','Horn circuit fault','Charging solenoid circuit fault','Motor fan circuit fault','Key-switched load fault','Indicator fault','Indicator wiring fault','Left indicator open circuit','Right indicator open circuit','Left indicator short circuit','Right indicator short circuit','Left indicator single-flash fault','Right indicator single-flash fault','Solenoid lock fault','Solenoid unlock fault'];
const v6Groups=[
 ['Battery', [['soc','SoC','%',2],['soe','SoE','%',2],['bms_soh','BMS-reported SoH','%',2],['voltage','Pack voltage','V',2],['current','Pack current','A',2],['imbalance','BMS imbalance','V',4],['range_display_km','Dashboard range','km',0],['odometer','Odometer','km',1],['mode','Drive mode code','',0],['balancing','Balancing flag','',0]]],
 ['Cell channels', [['max_cell_soh','Maximum cell SoH','%',0],['min_cell_soh','Minimum cell SoH','%',0]]],
 ['Temperatures', [['temp1','Cell temperature 1','°C',2],['temp2','Cell temperature 2','°C',2],['temp3','Cell temperature 3','°C',2],['temp4','Cell temperature 4','°C',2],['temp5','Cell temperature 5','°C',2],['ambient','Ambient temperature','°C',2],['afe_die_temp','AFE die temperature','°C',2],['eft_temp','FET temperature','°C',2],['eci_temp','ECI temperature','°C',2],['sense_temp','Sense resistor temperature','°C',2]]],
 ['Charger and limits', [['charger_connected','Charger connected','',0],['charger_output_voltage','Output voltage','V',2],['charger_output_current','Output current','A',2],['charger_input_voltage','Input voltage','V',2],['charger_power_w','Calculated output power','W',1],['derated_discharge_current','Discharge limit','A',2],['derated_charge_current','Charge limit','A',2],['derated_regen_current','Regeneration limit','A',2],['discharge_temp_limit','Temperature-related discharge value','A',2],['charger_soc_limit','Charger SoC limit','',2]]],
 ['Motor and controls', [['motor_current','Motor current','A',1],['motor_temp','Motor temperature','°C',0],['controller_temp','Controller temperature','°C',0],['motor_mcu_temp','Motor MCU temperature','°C',0],['rpm','BMS motor RPM','rpm',0],['motor_controller_rpm','Controller RPM','rpm',0],['throttle_output','Throttle output','',0],['start_switch','Start switch','',0],['kill_switch','Kill switch','',0],['storage_switch','Storage switch','',0],['indicator_center','Center indicator','',0],['seat_lock','Seat lock','',0],['charger_lock1','Charger lock 1','',0],['charger_lock2','Charger lock 2','',0]]],
 ['Identity and motion', [['vin_can','VIN from CAN','',0],['scooter_id','Scooter ID','',0],['battery_id','Battery identifier','',0],['bms_firmware','BMS firmware','',0],['body_firmware','Body firmware','',0],['gateway_firmware','Gateway firmware','',0],['motor_firmware','Motor firmware','',0],['imu_roll','IMU roll','°',2],['imu_pitch','IMU pitch','°',2],['imu_yaw','IMU yaw','°',2],['imu_accel_x','Acceleration X','raw',0],['imu_accel_y','Acceleration Y','raw',0],['imu_accel_z','Acceleration Z','raw',0],['park_assist_a','Park assist A','',0],['park_assist_b','Park assist B','',0]]]
];
function v6Item(key,label,unit='',digits=2){return `<div class="v6-item"><span>${E(label)}</span><b data-v6="${key}">Waiting</b><small data-v6-age="${key}">No frame yet</small></div>`}
function telemetryPanel(){return `<details class="v6-panel"><summary>Expanded V6 CAN observations</summary><p class="v6-caveat">Reference decoding only. Signal meanings and units require validation on this vehicle; these values are not independent battery-health measurements. VIN and identifiers may be retained in local inspection records and evidence exports.</p><div class="v6-groups">${v6Groups.map(([title,items])=>`<section><h3>${E(title)}</h3><div class="v6-grid">${items.map(([k,l,u,d])=>v6Item(k,l,u,d)).join('')}</div></section>`).join('')}</div><section class="v6-cells"><h3>Fourteen cell channels</h3><div class="scroll"><table><thead><tr><th>Channel</th><th>Voltage</th><th>SoH</th><th>SoC</th></tr></thead><tbody>${Array.from({length:14},(_,i)=>`<tr><td>Cell ${i+1}</td><td><span data-v6="cell${i+1}">Waiting</span></td><td><span data-v6="cell_soh${i+1}">Waiting</span></td><td><span data-v6="cell_soc${i+1}">Waiting</span></td></tr>`).join('')}</tbody></table></div></section><section class="v6-faults"><h3>Mapped fault bits <span data-v6-fault-summary>Awaiting frame</span></h3><div class="v6-grid">${FAULT_LABELS.map((label,i)=>`<div class="v6-item"><span>${E(label)}</span><b data-v6-fault="${i}">Waiting</b></div>`).join('')}</div></section></details>`}
function updateTelemetryPanel(){let signals=state.status?.signals||{};for(let el of document.querySelectorAll('[data-v6]')){let key=el.dataset.v6,s=signals[key],unit='',item=v6Groups.flatMap(x=>x[1]).find(x=>x[0]===key);if(!item){if(key.startsWith('cell_soh'))unit='%';else if(key.startsWith('cell_soc'))unit='%';else if(key.startsWith('cell'))unit='V';}else unit=item[2];el.textContent=s?.fresh?(typeof s.value==='boolean'?(s.value?'On':'Off'):(typeof s.value==='number'?s.value.toFixed(item?.[3]??(key.startsWith('cell')?4:2))+(unit?' '+unit:''):String(s.value||'—'))):s?'Stale · '+s.age_ms+' ms':'Waiting';el.classList.toggle('v6-stale',!!s&&!s.fresh)}for(let el of document.querySelectorAll('[data-v6-age]')){let s=signals[el.dataset.v6Age];el.textContent=s?(s.fresh?'Fresh · '+s.age_ms+' ms':'Stale · '+s.age_ms+' ms'):'No frame yet';el.classList.toggle('v6-stale',!!s&&!s.fresh)}let bits=signals.fault_bits,seen=signals.faults_seen?.fresh&&signals.faults_seen.value;let active=0;for(let el of document.querySelectorAll('[data-v6-fault]')){let i=Number(el.dataset.v6Fault),s=signals['fault_active_'+i];el.textContent=s?.fresh?(s.value?'Active':'Clear'):seen?'No active bit reported':'Waiting';if(s?.fresh&&s.value)active++}let sum=document.querySelector('[data-v6-fault-summary]');if(sum)sum.textContent=seen?(active?`${active} active · reference bits`:'No mapped active bits'):'Awaiting fault frame'}

function renderChecks(){detailKey='';$('#workspace').innerHTML=`<div class="readings-strip" id="metrics">${metric('Battery','soc','%')+metric('Voltage','voltage','V')+metric('Current','current','A')+metric('Temperature','temp1','°C')}</div>${telemetryPanel()}<div class="checks-layout"><section class="check-rail"><div class="rail-heading">Checks <span id="checkProgress"></span></div><div id="checkList">${steps.map((s,i)=>`<button data-check="${s.id}"><span class="check-number">${String(i+1).padStart(2,'0')}</span><span>${E(s.title)}</span><span class="check-status" data-check-status="${s.id}"></span></button>`).join('')}</div><button class="text-button review-link" data-action="review" id="reviewBtn" disabled>Review inspection ${arrow()}</button></section><section id="checkDetail" aria-live="polite"></section></div>`;updateChecks()}
function signalLabel(signal,value){if(value===null||value===undefined)return 'State change';if(signal==='seat_lock')return value?'Boot locked':'Boot released';if(signal==='key_on')return value?'Key on':'Key off';if(signal==='side_stand')return value?'Stand down':'Stand up';if(signal.includes('brake'))return value?'Applied':'Released';return value?'On':'Off'}

function updateChecks(){if(!$('#checkDetail'))return;updateTelemetryPanel();let checks=state.status?.checks||{},s=steps.find(x=>x.id===state.selected),r=checks[s.id],v=state.status?.signals?.[s.signal],running=r?.status==='running',done=r?.status==='observed',finished=r&&r.status!=='running',complete=steps.every(x=>['observed','not_observed'].includes(checks[x.id]?.status));
 for(let [key,unit] of [['soc','%'],['voltage','V'],['current','A'],['temp1','°C']]){let el=document.querySelector(`[data-metric="${key}"]`),val=state.status?.signals?.[key],str=val?.fresh?Number(val.value).toFixed(key==='current'?2:1):'—';if(el&&el.textContent!==str)el.textContent=str}
 $('#checkProgress').textContent=Object.values(checks).filter(x=>['observed','not_observed'].includes(x.status)).length+'/'+steps.length;
 for(let x of steps){let el=document.querySelector(`[data-check="${x.id}"]`),status=checks[x.id]?.status;el.classList.toggle('selected',x.id===s.id);el.classList.toggle('is-observed',status==='observed');el.classList.toggle('is-incomplete',status==='not_observed');el.setAttribute('aria-pressed',String(x.id===s.id));let target=el.querySelector('.check-status'),str=status==='observed'?'✓':status==='not_observed'?'—':status==='running'?'•':'';if(target.textContent!==str)target.textContent=str}
 let key=[s.id,r?.status,r?.phase,r?.reason,state.demo,state.status?.connected].join('|');if(detailKey!==key){detailKey=key;let infoOpen=$('#signalDetails')?.open;$('#checkDetail').innerHTML=`<div class="test-stage ${done?'test-complete':''}"><div class="test-heading"><span>${String(steps.indexOf(s)+1).padStart(2,'0')} / ${steps.length}</span><h2>${E(s.title)}</h2></div><div class="test-state-icon ${running?'listening':''}">${done?checkIcon():running?listeningIcon():s.id==='stand'||s.id==='return'?standIcon():switchIcon()}</div><h3 class="test-instruction">${done?'Signal received':running?E(r.phase==='prepare'?s.prepare:s.action):finished?'Not observed':'Ready to check'}</h3><p class="test-subtitle">${running?(r.phase==='prepare'?'Waiting for the initial state.':'Initial state recorded. Perform the action above.'):r?.reason?E(r.reason):done?'Both states recorded.':'Keep the vehicle stationary.'}</p><div class="signal-pill"><span class="small-dot"></span><span id="signalValue">Waiting for signal</span></div><div class="test-actions">${!running&&!finished?'<button class="primary" data-action="begin-check">Begin check '+arrow()+'</button>':''}${finished?`<button class="primary" data-action="${steps.indexOf(s)===steps.length-1&&complete?'review':'next-check'}">${steps.indexOf(s)===steps.length-1&&complete?'Review':'Next check'} ${arrow()}</button><button class="text-button" data-action="begin-check">Retry</button>`:''}${state.demo&&running?'<button class="primary" data-action="simulate">Simulate change '+arrow()+'</button>':''}<button class="text-button subtle" data-action="skip">Mark not observed</button></div><details class="signal-details" id="signalDetails" ${infoOpen?'open':''}><summary>Signal details</summary><dl><div><dt>CAN ID</dt><dd>0x102</dd></div><div><dt>Field</dt><dd>${E(s.signal)}</dd></div><div><dt>Age</dt><dd id="signalAge">—</dd></div><div><dt>Expected</dt><dd>${String(s.from)} → ${String(s.to)}</dd></div></dl><p>Two fresh frames over 200 ms per state. Timeout: 60 seconds.</p></details></div>`}
 $('#signalValue').textContent=v?.fresh?signalLabel(s.signal,v.value):'Waiting for signal';$('#signalValue').parentElement.classList.toggle('has-signal',!!v?.fresh);$('#signalAge').textContent=v?v.age_ms+' ms':'Not received';$('#reviewBtn').disabled=!complete;
}
// Photographs are downscaled in the browser so a full inspection stays inside the
// evidence budget. The original camera file is never stored.
async function downscalePhoto(file,max=1600,quality=0.82){
 let w,h,src;
 if(globalThis.createImageBitmap){const bmp=await createImageBitmap(file);w=bmp.width;h=bmp.height;src=bmp;}
 else{src=await new Promise((ok,no)=>{let im=new Image();im.onload=()=>ok(im);im.onerror=()=>no(Error('Could not read the image'));im.src=URL.createObjectURL(file);});w=src.naturalWidth;h=src.naturalHeight;}
 if(!w||!h)throw Error('Could not read the image dimensions');
 const scale=Math.min(1,max/Math.max(w,h)),cw=Math.max(1,Math.round(w*scale)),chh=Math.max(1,Math.round(h*scale));
 const c=document.createElement('canvas');c.width=cw;c.height=chh;
 c.getContext('2d').drawImage(src,0,0,cw,chh);src.close?.();
 const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',quality));
 if(!blob)throw Error('Could not encode the photograph');
 return {bytes:new Uint8Array(await blob.arrayBuffer()),width:cw,height:chh};
}
// The station returns base64; the ESP32 build returns the bytes directly.
function photoBytes(p){if(p.data instanceof Uint8Array)return p.data;
 if(typeof p.data_b64==='string'){const bin=atob(p.data_b64),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);return u;}
 return new Uint8Array(p.data||[]);}
function photoDataUrl(p){const u=photoBytes(p);let b='';for(let i=0;i<u.length;i+=8192)b+=String.fromCharCode(...u.subarray(i,i+8192));
 return 'data:'+(p.mime||'image/jpeg')+';base64,'+btoa(b);}
function photosForPdf(){return photos.map(p=>({slot:p.slot,sha256:p.sha256,captured_ms:p.captured_ms,
 title:(PHOTO_SLOTS.find(x=>x.id===p.slot)||{}).title||p.slot,dataUrl:photoDataUrl(p)}));}
// The station takes the raw JPEG body; its JSON endpoints cap at 20 kB.
async function uploadPhoto(slot,bytes,captured_ms){
 const r=await fetch('/api/photo?slot='+encodeURIComponent(slot)+'&captured_ms='+captured_ms,
  {method:'POST',headers:{'Content-Type':'image/jpeg','X-Station-Token':state.token},body:bytes});
 const j=await r.json();if(!r.ok)throw Error(j.error||'Photograph upload failed');return j;}
function revokePhotoUrls(){for(const u of Object.values(photoUrls))URL.revokeObjectURL(u);photoUrls={};}
async function loadPhotos(id){
 revokePhotoUrls();photos=[];
 if(!id||state.demo||!state.local)return;
 const r=await api('/api/photos/'+encodeURIComponent(id));photos=r.photos||[];
 for(const p of photos)photoUrls[p.slot]=URL.createObjectURL(new Blob([photoBytes(p)],{type:p.mime||'image/jpeg'}));
}
function photoSection(){
 const cov=photoCoverage(photos),byslot=Object.fromEntries(photos.map(p=>[p.slot,p]));
 return `<section class="review-section"><div class="section-heading"><h2>Vehicle photographs</h2><span class="quiet">${cov.captured} captured</span></div><p class="hint">Optional. Capture the VIN plate, each side and the odometer so the record shows the vehicle's condition. Images are downscaled and stored with this inspection.</p><div class="photo-grid">${PHOTO_SLOTS.map(sl=>{const p=byslot[sl.id],url=photoUrls[sl.id];return `<figure class="photo-slot${p?' has-photo':''}"><button type="button" class="photo-capture" data-photo="${sl.id}" aria-label="${p?'Replace':'Capture'} ${E(sl.title)}">${url?`<img src="${url}" alt="${E(sl.title)}">`:`<span class="photo-placeholder">${icon('document')}</span>`}</button><figcaption><b>${E(sl.title)}${sl.key?'':' <span class="quiet">optional</span>'}</b><span class="hint">${p?E(fmtTime(p.captured_ms))+' · '+Math.round(p.bytes/1024)+' kB':E(sl.hint)}</span>${p?`<button type="button" class="text-button" data-photo-remove="${p.key}">Remove</button>`:''}</figcaption></figure>`}).join('')}</div>${cov.key_missing.length?`<p class="hint">Not captured: ${cov.key_missing.map(id=>E(PHOTO_SLOTS.find(x=>x.id===id).title)).join(', ')}. The report records which views are missing.</p>`:''}<input type="file" id="photoInput" accept="image/*" capture="environment" hidden></section>`;
}
async function capturePhoto(file){
 if(!pendingSlot)return;
 if(!file.type.startsWith('image/'))throw Error('Choose an image file');
 const slot=pendingSlot;pendingSlot=null;
 toast('Processing photograph...');
 const {bytes}=await downscalePhoto(file);
 await uploadPhoto(slot,bytes,Date.now());
 await loadPhotos(state.draft.session_id);
 render();toast(PHOTO_SLOTS.find(x=>x.id===slot).title+' captured');
}
// --- Optional charger test ---------------------------------------------------
// Separate from the main inspection. Not running it reports "Not tested" and has
// no bearing on the battery result.
function chargerPanel(){
 const t=state.status?.charger_test;
 const running=!!(t&&t.started_ms&&!t.stopped_ms);
 const done=!!(t&&t.stopped_ms);
 return `<details class="road-section" ${running?'open':''}><summary>Charger health test <span>Optional</span></summary>
 <div class="road-content">
  <p class="hint">Connect the vehicle charger and run this while the inspection is recording. The station watches the charger handshake (0x190, 0x420-0x422, 0x460) and the output voltage, current and power. Skipping it reports <b>Not tested</b> and does not affect the battery result.</p>
  <div id="chargerStatus">${running?'<b>Recording charger activity.</b> Leave the charger connected, then stop the test.'
    :done?'<b>Charger test recorded.</b> '+E(fmtTime(t.started_ms))+' to '+E(fmtTime(t.stopped_ms))+'.'
    :'Not started.'}</div>
  <div class="row">
   ${done?'<button class="text-button" data-action="charger-clear">Discard result</button>':''}
   <button class="primary" data-action="${running?'charger-stop':'charger-start'}">${running?'Stop charger test':done?'Run again':'Start charger test'}</button>
  </div>
 </div></details>`;
}

// --- VIN plate: photograph, read, review, confirm ----------------------------
// The recogniser is optional. When no OCR engine is bundled the same workflow runs
// with the plate shown large for transcription; nothing is ever auto-saved.
const ocrAvailable=()=>typeof globalThis.Tesseract!=='undefined'&&!globalThis.__ocrMissing;
function cleanVin(t){return String(t||'').toUpperCase().replace(/[^A-Z0-9]/g,'')
 .replace(/[IOQ]/g,c=>({I:'1',O:'0',Q:'0'}[c])).slice(0,17);}
// --- Guided VIN plate capture ------------------------------------------------
// A live preview with an alignment frame. The number is read from the framed
// region only, at full sensor resolution, which is what makes automatic reading
// work: a plate that fills the frame horizontally gives the engine far more
// pixels per character than a whole-vehicle snapshot. Needs a secure context, so
// it runs on the localhost station; on the ESP32's plain-HTTP address the browser
// blocks camera access and the file picker is used instead.
const GUIDE={x:0.06,y:0.40,w:0.88,h:0.20};
const cameraAvailable=()=>!!(globalThis.isSecureContext&&navigator.mediaDevices&&navigator.mediaDevices.getUserMedia);

function cropFrame(video,g){
 const vw=video.videoWidth,vh=video.videoHeight;
 const c=document.createElement('canvas');
 c.width=Math.round(vw*g.w);c.height=Math.round(vh*g.h);
 c.getContext('2d').drawImage(video,Math.round(vw*g.x),Math.round(vh*g.y),c.width,c.height,0,0,c.width,c.height);
 return c;
}
function fullFrame(video){
 const c=document.createElement('canvas');
 const k=Math.min(1,2000/Math.max(video.videoWidth,video.videoHeight));
 c.width=Math.round(video.videoWidth*k);c.height=Math.round(video.videoHeight*k);
 c.getContext('2d').drawImage(video,0,0,c.width,c.height);
 return c;
}
const canvasBytes=(c,q=0.92)=>new Promise(r=>c.toBlob(async b=>r(new Uint8Array(await b.arrayBuffer())),'image/jpeg',q));

// Opens the camera and resolves with the full frame and the framed crop.
function vinCameraDialog(){
 return new Promise(async resolve=>{
  const m=$('#modal');m.className='';
  $('#modalContent').innerHTML=`<h2>Photograph the VIN plate</h2>
   <div class="vin-camera"><video id="vinVideo" playsinline muted autoplay></video>
    <div class="vin-guide" style="left:${GUIDE.x*100}%;top:${GUIDE.y*100}%;width:${GUIDE.w*100}%;height:${GUIDE.h*100}%">
     <span>Fit the number inside this box</span></div></div>
   <p class="hint">Hold the number horizontal and square on, fill the box, and get as close as the camera still focuses. Turn the light on for an etched or dark plate.</p>
   <p class="hint" id="vinCamErr"></p>
   <div class="row"><button type="button" class="text-button" id="vinTorch" hidden>Light</button>
    <button type="button" class="text-button" id="vinUpload">Use a saved photo</button>
    <button type="button" class="primary" id="vinShoot">Capture</button></div>`;
  let stream=null,torchOn=false;
  const video=$('#vinVideo');
  const stop=()=>{if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;};
  const close=v=>{stop();m.close();resolve(v);};
  $('#closeModal').onclick=()=>close(null);m.oncancel=()=>close(null);
  $('#vinUpload').onclick=()=>close({upload:true});
  m.showModal();
  try{
   stream=await navigator.mediaDevices.getUserMedia(
    {video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false});
   video.srcObject=stream;
   await video.play().catch(()=>{});
   const track=stream.getVideoTracks()[0];
   if(track.getCapabilities&&track.getCapabilities().torch){
    const tb=$('#vinTorch');tb.hidden=false;
    tb.onclick=async()=>{torchOn=!torchOn;
     try{await track.applyConstraints({advanced:[{torch:torchOn}]});tb.textContent=torchOn?'Light on':'Light';}
     catch{tb.hidden=true;}};
   }
  }catch(e){
   $('#vinCamErr').textContent='The camera could not be opened: '+e.message+' Use a saved photo instead.';
   return;
  }
  $('#vinShoot').onclick=async()=>{
   if(!video.videoWidth){$('#vinCamErr').textContent='The camera is still starting; try again in a moment.';return}
   const crop=cropFrame(video,GUIDE),full=fullFrame(video);
   close({cropBytes:await canvasBytes(crop,0.95),fullBytes:await canvasBytes(full,0.9)});
  };
 });
}

// A plate photograph is usually rotated and low contrast, so each orientation is
// tried with the midtones stretched apart. Confidence is reported so the operator
// knows whether to trust the suggestion. Laser-etched grey-on-black plates often
// cannot be read at all; the manual path below is the fallback, not an afterthought.
function prepPlate(bmp,deg,invert){
 const swap=deg%180!==0;
 const tw=swap?bmp.height:bmp.width,th=swap?bmp.width:bmp.height;
 const k=Math.min(4,2200/Math.max(tw,th));
 const c=document.createElement('canvas');
 c.width=Math.max(1,Math.round(tw*k));c.height=Math.max(1,Math.round(th*k));
 const g=c.getContext('2d');g.imageSmoothingQuality='high';
 g.translate(c.width/2,c.height/2);g.rotate(deg*Math.PI/180);
 g.drawImage(bmp,-bmp.width*k/2,-bmp.height*k/2,bmp.width*k,bmp.height*k);
 const d=g.getImageData(0,0,c.width,c.height),p=d.data;
 let mn=255,mx=0;
 for(let i=0;i<p.length;i+=4){const y=(p[i]*0.299+p[i+1]*0.587+p[i+2]*0.114)|0;p[i]=y;if(y<mn)mn=y;if(y>mx)mx=y;}
 const rng=Math.max(1,mx-mn);
 for(let i=0;i<p.length;i+=4){const y=((p[i]-mn)/rng)*255;p[i]=p[i+1]=p[i+2]=invert?255-y:y;}
 g.putImageData(d,0,0);
 return c.toDataURL('image/png');
}
function scoreVin(t){
 const v=cleanVin(t);
 if(v.length<11)return null;
 // a VIN is 17 characters; prefer that, then the longest plausible run
 return {value:v,score:(v.length===17?100:0)+Math.min(v.length,17)};
}
async function readVinPlate(bytes,framed=false){
 if(!ocrAvailable())return {text:'',engine:null,confidence:0,
  note:'No OCR engine is installed in this build.'};
 const bmp=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));
 const base=globalThis.__ocrBase||'vendor/ocr/';
 let best=null,bestConf=0;
 try{
  for(const deg of (framed?[0,180]:[0,90,270,180])){
   for(const inv of [false,true]){
    const r=await globalThis.Tesseract.recognize(prepPlate(bmp,deg,inv),'eng',{
     workerPath:base+'worker.min.js',corePath:base+'tesseract-core-simd.wasm.js',langPath:base,
     tessedit_char_whitelist:'ABCDEFGHJKLMNPRSTUVWXYZ0123456789',tessedit_pageseg_mode:'6'});
    const conf=Number(r?.data?.confidence)||0;
    for(const w of String(r?.data?.text||'').split(/\s+/)){
     const c=scoreVin(w);
     if(c&&(!best||c.score>best.score||(c.score===best.score&&conf>bestConf))){best=c;bestConf=conf;}
    }
    if(best&&best.value.length===17&&conf>=70)break;
   }
   if(best&&best.value.length===17&&bestConf>=70)break;
  }
 }catch(e){return {text:'',engine:'tesseract',confidence:0,note:'OCR failed: '+e.message};}
 finally{bmp.close?.();}
 return {text:best?best.value:'',engine:'tesseract',confidence:Math.round(bestConf),
  note:best?(bestConf<60?'Low confidence; check every character.':'')
           :'No plausible number was found in the photograph.'};
}
function vinReviewDialog(suggestion,imgUrl,info){
 return new Promise(resolve=>{
  const m=$('#modal');m.className='';
  $('#modalContent').innerHTML=`<h2>Chassis / VIN from the plate</h2>
   <div class="vin-review">${imgUrl?`<img src="${imgUrl}" alt="VIN plate photograph">`:''}</div>
   <p class="dialog-copy">${info?E(info):'Check the characters against the photograph before saving. Nothing is saved until you confirm.'}</p>
   <label class="field">Chassis / VIN number
    <input id="vinValue" type="text" value="${E(suggestion||'')}" autocapitalize="characters" spellcheck="false" placeholder="Type the number shown on the plate"></label>
   <p class="hint" id="vinHint"></p>
   <div class="row"><button class="text-button" id="vinRetake">Retake photo</button>
    <button class="primary" id="vinSave">Confirm and save</button></div>`;
  const close=v=>{m.close();resolve(v)};
  $('#closeModal').onclick=()=>close(null);m.oncancel=()=>close(null);
  $('#vinRetake').onclick=()=>close({retake:true});
  $('#vinSave').onclick=()=>{
   const v=cleanVin($('#vinValue').value);
   if(v.length<6){$('#vinHint').textContent='Enter at least 6 characters, or cancel.';return}
   close({value:v});
  };
  m.showModal();$('#vinValue').focus();
 });
}
// Entry point for the VIN plate. Guided capture when the camera is reachable,
// otherwise the file picker, which on a phone still opens the camera app.
async function startVinCapture(){
 if(!cameraAvailable()){$('#vinInput')?.click();return}
 const shot=await vinCameraDialog();
 if(!shot)return;
 if(shot.upload){$('#vinInput')?.click();return}
 await handleVinImage(shot.fullBytes,shot.cropBytes);
}
async function handleVinImage(fullBytes,cropBytes){
 const framed=!!cropBytes;
 toast(ocrAvailable()?'Reading the plate...':'Preparing the photograph...');
 const read=await readVinPlate(cropBytes||fullBytes,framed);
 const url=URL.createObjectURL(new Blob([cropBytes||fullBytes],{type:'image/jpeg'}));
 try{
  const info=read.engine
   ?(read.text
     ?`Read automatically at ${read.confidence}% confidence. ${read.note} Check every character against the photograph.`
     :`The reader could not make out a number. ${read.note} Type it from the photograph.`
       +(framed?' If the number was small in the box, move closer and capture again.'
               :' A readable shot fills the frame with the number, holds it horizontal and square on, and uses the torch.'))
   :'Automatic reading is not installed in this build. Type the number from the photograph.';
  const out=await vinReviewDialog(read.text,url,info);
  if(!out)return;
  if(out.retake){await startVinCapture();return}
  const el=document.querySelector('[data-field="vin"]');
  if(el){el.value=out.value;el.dispatchEvent(new Event('input',{bubbles:true}));}
  state.draft.vin=out.value;
  if(state.local&&!state.demo&&state.draft.session_id){
   const existing=photos.find(p=>p.slot==='vin_plate');
   if(existing)await api('/api/photo/delete',{key:existing.key});
   const bytes=fullBytes;
   await uploadPhoto('vin_plate',bytes,Date.now());
   await loadPhotos(state.draft.session_id);
  }
  render();toast('Chassis number saved: '+out.value);
 }finally{URL.revokeObjectURL(url);}
}
async function captureVinPlate(file){
 if(!file.type.startsWith('image/'))throw Error('Choose an image file');
 toast('Processing the plate photograph...');
 const {bytes}=await downscalePhoto(file,2000,0.9);
 await handleVinImage(bytes,null);
}

function renderReview(){let checks=state.status?.checks||{};$('#workspace').innerHTML=`<div class="review-layout"><section class="review-section"><div class="section-heading"><h2>Signal checks</h2><span class="quiet">${Object.values(checks).filter(c=>c.status==='observed').length} of ${steps.length} observed</span></div><div class="review-checks">${steps.map(s=>{let r=checks[s.id];return `<div><span>${E(s.title)}</span><span class="result ${r?.status==='observed'?'observed':'incomplete'}">${r?.status==='observed'?'Observed':'Not observed'}</span></div>`}).join('')}</div></section><section class="review-section"><h2>Manual inspection</h2><div class="manual-checks">${[['tyres','Tyres'],['brakes','Brakes'],['lights','Lights & indicators'],['battery_casing','Battery casing'],['wiring','Wiring & connector']].map(([k,label])=>`<label>${label}<select data-manual="${k}" aria-label="${label}"><option value="">Select result</option>${[['acceptable','Acceptable'],['attention','Needs attention'],['not_inspected','Not checked']].map(([v,l])=>`<option value="${v}" ${state.manual[k]===v?'selected':''}>${l}</option>`).join('')}</select></label>`).join('')}</div><label class="field notes-field">Notes<textarea id="techNotes" rows="3" placeholder="Add findings, if any.">${E(state.notes)}</textarea></label></section>${photoSection()}${chargerPanel()}<details class="road-section"><summary>Road recording <span>Optional</span></summary><div class="road-content"><div id="roadStatus"></div><div class="row"><button class="secondary" data-action="gps">Phone GPS</button><button class="primary" id="roadToggle" data-action="road">Start recording</button></div><p id="gpsStatus" class="hint">GPS off</p><p class="hint">Start and stop while parked. Keep this page visible for GPS.</p></div></details><div class="form-actions"><button class="text-button" data-action="back">Back</button><button class="primary" data-action="finalize">Finalize inspection ${arrow()}</button></div></div>`;updateRoad()}
function updateRoad(){if(!$('#roadStatus'))return;let road=state.status?.phase==='road';$('#roadStatus').innerHTML=`<div class="recording-status ${road?'active':''}"><span class="small-dot"></span>${road?'Recording road data':'Not recording'}<span class="quiet">${state.status?.samples||0} session samples</span></div>`;let b=$('#roadToggle');b.dataset.action=road?'stationary':'road';b.textContent=road?'Stop recording':'Start recording'}
// Report sections added for warranty, measured capacity, manufacturer faults,
// charger behaviour and photographs. Every one states what it does not establish.
const nn=v=>v===null||v===undefined||v===''?null:v;
function rows(pairs){return pairs.map(([k,v])=>`<div class="summary-row"><span>${k}</span><b>${v===null||v===undefined||v===''?'Not recorded':E(String(v))}</b></div>`).join('')}
function certExtras(report){
 const w=report.battery_warranty,c=report.battery_capacity,f=report.faults,ch=report.charger_health,ph=report.photos||[],cov=report.photo_coverage;
 const cl=report.charge_level,he=report.battery_health;
 let out='';
 if(cl)out+=`<div class="cert-section"><h2>Charge level estimate</h2><div class="fields">${rows([
  ['Best estimate',cl.best_estimate_pct!=null?cl.best_estimate_pct+' %':null],
  ['Basis',nn(cl.best_estimate_basis)],
  ['Open-circuit estimate',cl.ocv&&cl.ocv.soc_pct!=null?cl.ocv.soc_pct+' % at '+cl.ocv.cell_v+' V/cell':null],
  ['BMS-reported',cl.bms&&cl.bms.soc_pct!=null?cl.bms.soc_pct+' %':null],
  ['Agreement',cl.agreement?cl.agreement.verdict+' ('+(cl.agreement.difference_pct>0?'+':'')+cl.agreement.difference_pct+' points)':null],
  ['Cells in series',cl.series&&cl.series.count?String(cl.series.count):null],
  ['Energy remaining at this level',cl.usable_energy_remaining_wh!=null?cl.usable_energy_remaining_wh+' Wh':null]])}</div>
  <p class="hint">${E(cl.limits||'')} ${E((cl.ocv&&cl.ocv.reason)||'')}</p></div>`;
 if(he)out+=`<div class="cert-section"><h2>Battery health assessment</h2><div class="fields">${rows([
  ['Result',String(he.grade||'').replaceAll('_',' ')],['Confidence',nn(he.confidence)]])}</div>
  <p class="hint">${E(he.confidence_basis||'')}</p>
  <table>${(he.indicators||[]).map(ind=>`<tr><td>${E(ind.label)}</td><td>${ind.value?E(ind.value)+' - '+E(ind.verdict):E(ind.verdict)}</td></tr>`).join('')}</table>
  <p class="hint">${E(he.summary||'')}</p>
  ${(he.to_raise_confidence||[]).length?`<p class="hint">To raise confidence: ${E(he.to_raise_confidence.join('; '))}.</p>`:''}
  <p class="hint">${E(he.limits||'')}</p></div>`;
 if(w)out+=`<div class="cert-section"><h2>Manufacturer battery warranty</h2><div class="fields">${rows([
  ['Status',w.status],['Provider',nn(w.provider)],['Document reference',nn(w.document_ref)],
  ['Term',w.terms_months?w.terms_months+' months':null],['Distance limit',w.terms_km?w.terms_km.toLocaleString()+' km':null],
  ['Start date',nn(w.start_date)],['Basis',nn(w.basis)],
  ['Elapsed',w.months_elapsed!==null?w.months_elapsed+' months':null],
  ['Remaining term',w.months_remaining!==null?w.months_remaining+' months':null],
  ['Remaining distance',w.km_remaining!==null?w.km_remaining.toLocaleString()+' km':null],
  ['Odometer used',w.odometer_km!==null?w.odometer_km+' km':null]])}</div>
  <p class="hint">${E(w.source)} Transfer of warranty on resale is decided by the manufacturer, not by this record.</p></div>`;
 if(c)out+=`<div class="cert-section"><h2>Usable capacity measurement</h2><div class="fields">${rows([
  ['Result',c.status==='measured'?'Measured this session':'Not measured'],
  ['Usable capacity',c.usable_capacity_kwh!==null?c.usable_capacity_kwh.toFixed(3)+' kWh':null],
  ['Usable charge',c.usable_capacity_ah!==null?c.usable_capacity_ah.toFixed(2)+' Ah':null],
  ['Against nameplate',c.capacity_soh_pct!==null?c.capacity_soh_pct+' % of '+c.nameplate_kwh+' kWh':null],
  ['State of charge moved',c.delta_soc_pct!==null?c.soc_start+' % to '+c.soc_end+' % ('+c.delta_soc_pct+' %)':null],
  ['Charge throughput',c.charge_throughput_ah!==null?c.charge_throughput_ah.toFixed(3)+' Ah':null],
  ['Energy throughput',c.energy_throughput_wh!==null?c.energy_throughput_wh.toFixed(1)+' Wh':null],
  ['Recording span',c.span_s?c.span_s+' s over '+c.used_samples+' samples':null],
  ['Excluded gaps',c.excluded_gap_s?c.excluded_gap_s+' s':'None']])}</div>
  <p class="hint">${E(c.reason||'')} Method: ${E(c.method)}. ${E(c.limits)}</p></div>`;
 if(f)out+=`<div class="cert-section"><h2>Manufacturer fault codes</h2>
  <div class="fields">${rows([['Fault frame 0x104',f.frame_received?'Received':'Not received'],
   ['Active faults',f.frame_received?String(f.active_count):null],
   ['Fault bits',f.fault_bits!==null&&f.fault_bits!==undefined?'0x'+f.fault_bits.toString(16):null]])}</div>
  ${f.active&&f.active.length?`<div class="scroll"><table><thead><tr><th>Bit</th><th>Reference label</th><th>First seen</th><th>Last seen</th></tr></thead><tbody>${f.active.map(x=>`<tr><td>${x.bit}</td><td>${E(x.label)}</td><td>${x.first_seen_ms?E(fmtTime(x.first_seen_ms)):'—'}</td><td>${x.last_seen_ms?E(fmtTime(x.last_seen_ms)):'—'}</td></tr>`).join('')}</tbody></table></div>`
   :`<p>${f.frame_received?'No fault bits were set at any point during this inspection.':E(f.note)}</p>`}
  <p class="hint">${E(f.labels_source)} A clear fault register is not a mechanical or safety clearance.</p></div>`;
 if(ch)out+=`<div class="cert-section"><h2>Charger health</h2><div class="fields">${rows([
  ['Result',ch.status==='charging_observed'?'Charging observed':ch.status==='connected_not_charging'?'Connected, no output seen':'No charging observed'],
  ['Handshake frames',ch.handshake_observed?'Received':'Not received'],
  ['Peak output power',ch.peak_output_power_w!==null?ch.peak_output_power_w.toFixed(0)+' W':null],
  ['Peak output current',ch.peak_output_current_a!==null?ch.peak_output_current_a.toFixed(2)+' A':null],
  ['Peak output voltage',ch.peak_output_voltage_v!==null?ch.peak_output_voltage_v.toFixed(2)+' V':null],
  ['Input voltage',ch.input_voltage_v!==null?ch.input_voltage_v.toFixed(1)+' V':null],
  ['Stop-charging command',ch.stop_command_seen],['NACK reason',ch.nack_reason_seen]])}</div>
  <p class="hint">${(ch.notes||[]).map(E).join(' ')}</p></div>`;
 if(ph.length||cov)out+=`<div class="cert-section"><h2>Vehicle photographs</h2>
  ${ph.length?`<div class="photo-report-grid">${ph.map(p=>{const u=photoUrls[p.slot],t=(PHOTO_SLOTS.find(x=>x.id===p.slot)||{}).title||p.slot;
   return `<figure>${u?`<img src="${u}" alt="${E(t)}">`:'<span class="photo-placeholder">Image not on this browser</span>'}<figcaption><b>${E(t)}</b><span class="hint">${E(fmtDateTime(p.captured_ms))}<br>SHA-256 ${E(String(p.sha256).slice(0,16))}...</span></figcaption></figure>`}).join('')}</div>`
   :'<p>No photographs were captured for this inspection.</p>'}
  ${cov&&cov.key_missing&&cov.key_missing.length?`<p class="hint">Not captured: ${cov.key_missing.map(id=>E((PHOTO_SLOTS.find(x=>x.id===id)||{}).title||id)).join(', ')}.</p>`:''}
  <p class="hint">Photographs are operator-captured and downscaled in the browser. Their SHA-256 hashes are covered by the report checksum. Images record appearance at the time of inspection and are not an authentication of the vehicle.</p></div>`;
 return out;
}
function cert(report){let d=report.intake||{},checks=report.checks||[],snapshot=report.snapshot||{},val=(k,u='')=>snapshot[k]?.fresh?E(Number(snapshot[k].value).toFixed(k.startsWith('cell')?3:k==='current'||k==='voltage'?2:1))+' '+u:'Not available / stale';return `<article class="certificate">${report.demo?'<div class="demo-watermark">DEMONSTRATION · NOT A VEHICLE INSPECTION</div>':''}<div class="cert-top"><div><div class="eyebrow">${E(d.station||'EV RESALE CENTRE')}</div><h1>Vehicle inspection record</h1><p>${E(report.session_id)} · ${fmtDateTime(report.finished_ms)}</p></div><div style="text-align:right"><h2>VoltCheck</h2><span class="badge ${report.status!=='observations_complete'?'warning':''}">${report.status==='observations_complete'?'Observations complete':'Attention / incomplete'}</span></div></div><div class="fields"><div><h3>Vehicle</h3><p>${E(d.manufacturer||d.profile?.manufacturer)} ${E(d.model||d.profile?.model)} · ${E(d.variant||d.profile?.variant)}<br>Registration: ${E(d.registration)}<br>VIN: ${E(d.vin||'Not recorded')}</p></div><div><h3>Owner & technician</h3><p>${E(d.owner_name)}${d.owner_phone?'<br>'+E(d.owner_phone):''}<br>Technician: ${E(d.technician)}</p></div></div><div class="cert-section"><h2>CAN switch observations</h2><table><thead><tr><th>Check</th><th>Result</th><th>Evidence / limitation</th></tr></thead><tbody>${steps.map(s=>{let r=checks.find(x=>x.id===s.id);return `<tr><td>${E(s.title)}</td><td>${r?.status==='observed'?'Observed':'Not observed'}</td><td>${r?.status==='observed'?'Fresh initial + changed states · 0x'+Number(r?.can_id||s.can_id||0x102).toString(16):E(r?.reason||'Not recorded')}</td></tr>`}).join('')}</tbody></table></div><div class="cert-section"><h2>Battery snapshot · reference decoding</h2><div class="fields">${[['SoC',val('soc','%')],['Pack voltage',val('voltage','V')],['Pack current',val('current','A')],['Battery temperature, channel 1',val('temp1','°C')],['Odometer',val('odometer','km')],['BMS-reported SoH (unvalidated)',val('bms_soh','%')]].map(([k,v])=>`<div class="summary-row"><span>${k}</span><b>${v}</b></div>`).join('')}</div><p class="hint">Reported SoH is not a measured usable-capacity result. Missing/stale values are not replaced by defaults.</p></div><div class="cert-section"><h2>Additional V6 CAN observations</h2><div class="scroll"><table><tbody>${[['State of energy','soe','%'],['Dashboard range estimate','range_display_km','km'],['Maximum cell SoH','max_cell_soh','%'],['Minimum cell SoH','min_cell_soh','%'],['Charger output voltage','charger_output_voltage','V'],['Charger output current','charger_output_current','A'],['Motor temperature','motor_temp','°C'],['Controller temperature','controller_temp','°C'],['VIN from CAN','vin_can',''],['Scooter ID','scooter_id','']].map(([label,key,unit])=>`<tr><td>${label}</td><td>${snapshot[key]?.fresh?E(typeof snapshot[key].value==='number'?snapshot[key].value:String(snapshot[key].value))+(unit?' '+unit:''):'Not available / stale'}</td></tr>`).join('')}</tbody></table></div><p class="hint">Reference-decoded values only. Dashboard range is vehicle-reported. Identifiers are read from CAN and included only when fresh.</p></div><div class="cert-section"><h2>Cell channel snapshot · V6 reference</h2><div class="scroll"><table><thead><tr><th>Cell</th><th>Voltage</th><th>SoH</th><th>SoC</th></tr></thead><tbody>${Array.from({length:14},(_,i)=>`<tr><td>Cell ${i+1}</td><td>${val('cell'+(i+1),'V')}</td><td>${val('cell_soh'+(i+1),'%')}</td><td>${val('cell_soc'+(i+1),'%')}</td></tr>`).join('')}</tbody></table></div><p class="hint">Channel labels follow the reference CAN map. These readings do not establish usable capacity or internal resistance.</p></div>${certExtras(report)}<div class="cert-section"><h2>Manual observations</h2><table>${Object.entries(report.manual||{}).map(([k,v])=>`<tr><td>${E(k.replaceAll('_',' '))}</td><td>${E(v.replaceAll('_',' '))}</td></tr>`).join('')}</table><p>${E(report.technician_notes||'No additional notes.')}</p></div><div class="cert-section"><h2>Real-world range</h2><div class="range-grid">${['City','Highway','Mixed'].map(x=>`<div>${x}<strong>—</strong><small>Not assessed</small></div>`).join('')}</div><p class="hint">No validated range model is attached. Export the riding dataset to train and validate one; stationary switch checks cannot determine range.</p></div><div class="notice">${E(report.scope||'Reference decoder observations only. This is not an OEM certificate, a battery capacity certificate or a roadworthiness approval.')}</div><p class="hint">CAN counters at finalization: ${E(JSON.stringify(report.can_counters_final||{}))}. Transport losses, cumulative: ${E(report.transport_lost_total_final??'—')}. Review data quality before relying on measurements.</p><p class="hash">Report SHA-256: ${E(report.evidence_sha256||'DEMO — no live evidence')}<br>${E(state.reportIntegrity||'Checksum covers the report, not an issuer identity or the entire raw dataset.')}</p><p class="hint">Technician acknowledgement: ${E(d.technician)} · Recorded digitally by the local station. No third-party certification is implied.</p></article>`}
function renderReport(){if(!state.report){$('#workspace').innerHTML='<div class="empty"><h2>No report yet</h2><p>Complete an inspection to generate a report.</p></div>';return}let r=state.report;$('#workspace').innerHTML=`<section class="report-ready"><div class="report-icon">${documentIcon()}</div><span class="quiet">${E(r.session_id)}</span><h2>Inspection recorded</h2><p>${E(r.intake?.registration||'')} · ${E(r.intake?.manufacturer||'Ather')} ${E(r.intake?.model||'Rizta')}</p><span class="result ${r.status==='observations_complete'?'observed':'incomplete'}">${r.demo?'Demo report':r.status==='observations_complete'?'Observations complete':'Attention / incomplete'}</span><div class="report-actions"><button class="primary" data-action="pdf">Download PDF ${arrow()}</button><button class="secondary" data-action="pdf-detailed">Detailed report ${arrow()}</button><button class="secondary" data-action="export" ${r.demo?'disabled':''}>Export all data</button></div><div class="row report-tools"><button class="text-button" data-action="export-photos" ${r.demo?'disabled':''}>Photos only</button><button class="text-button" data-action="export-telemetry" ${r.demo?'disabled':''}>Telemetry CSV</button><button class="text-button" data-action="export-raw" ${r.demo?'disabled':''}>Raw CAN</button></div><div class="row report-tools"><button class="text-button" data-action="report-json">Report JSON</button><button class="text-button" data-action="print">Print</button><button class="text-button" data-action="new">New inspection</button></div></section><details class="report-details"><summary>Inspection details</summary>${cert(r)}</details>`}
function renderRecords(){let sessions=state.status?.sessions||[];$('#app').innerHTML=intro('Inspections','')+banner()+`<section class="records-section"><div class="section-heading"><span class="quiet">${sessions.length} records</span><button class="secondary" data-action="import">Import report</button><input id="reportFile" type="file" accept=".json" hidden></div>${sessions.length?`<div class="scroll"><table><thead><tr><th>Inspection</th><th>Registration</th><th>Owner</th><th>Status</th><th></th></tr></thead><tbody>${sessions.map(s=>`<tr><td>${E(s.id)}</td><td>${E(s.registration)}</td><td>${E(s.owner)}</td><td>${E(s.state)}</td><td class="table-actions">${s.state==='finalized'?`<button class="text-button" data-report="${E(s.id)}">View</button>`:''}<button class="text-button" data-export="${E(s.id)}">Export</button></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty"><div class="empty-icon">'+documentIcon()+'</div><h2>No inspections yet</h2><p>Completed inspections appear here.</p><button class="primary" data-view="workspace">New inspection '+arrow()+'</button></div>'}</section>`;$('#reportFile').onchange=async e=>{try{let r=JSON.parse(await e.target.files[0].text());await openReport(r)}catch(e){toast('Unable to import: '+e.message)}}}
// On-vehicle bit discovery. The V6 reference map is a starting point, not a
// guarantee: if a switch does not move the bit this build expects, this records
// which byte and bit on which CAN id actually changed when the switch was used.
const V6_BITS={0x102:{0:{0:'front_brake',1:'rear_brake',2:'high_beam',4:'start_switch',5:'kill_switch',6:'storage_switch'},1:{1:'horn'},2:{0:'indicator_left',1:'indicator_right',2:'indicator_center'},4:{0:'side_stand',3:'key_on'}},0x103:{1:{1:'seat_lock',2:'charger_lock2',3:'charger_lock1'}}};
const DISCOVER_TARGETS=[['indicator_left','Left indicator'],['indicator_right','Right indicator'],['horn','Horn'],['seat_lock','Boot lock'],['high_beam','High beam'],['front_brake','Front brake'],['rear_brake','Rear brake'],['side_stand','Side stand'],['key_on','Key switch'],['other','Something else']];
function diffBits(before,after){
 const out=[];
 for(const [id,a]of Object.entries(after.ids||{})){
  const b=(before.ids||{})[id];if(!b)continue;
  const len=Math.min(a.data.length,b.data.length);
  for(let byte=0;byte<len;byte++){
   const x=b.data[byte]^a.data[byte];if(!x)continue;
   for(let bit=0;bit<8;bit++)if(x&(1<<bit))
    out.push({id:Number(id),byte,bit,from:(b.data[byte]>>bit)&1,to:(a.data[byte]>>bit)&1,
     expected:(V6_BITS[Number(id)]||{})[byte]?.[bit]||null});
  }
 }
 return out.sort((p,q)=>p.id-q.id||p.byte-q.byte||p.bit-q.bit);
}
function discoveryPanel(){
 if(!discovery)return `<p class="hint">Use this if a guided check never completes because a switch does not change the bit this build expects.</p>
  <label class="field">Control to map<select id="discTarget">${DISCOVER_TARGETS.map(([v,l])=>`<option value="${v}">${E(l)}</option>`).join('')}</select></label>
  <button class="primary" data-action="disc-baseline">Record resting state</button>`;
 if(discovery.phase==='armed')return `<p><b>${E(discovery.label)}</b> — resting state recorded from ${Object.keys(discovery.before.ids||{}).length} CAN identifiers.</p>
  <p class="dialog-copy">Operate the control now and hold it, then capture.</p>
  <div class="row"><button class="text-button" data-action="disc-reset">Cancel</button><button class="primary" data-action="disc-capture">Capture while held</button></div>`;
 const d=discovery.result||[];
 return `<p><b>${E(discovery.label)}</b> — ${d.length} bit${d.length===1?'':'s'} changed.</p>
  ${d.length?`<div class="scroll"><table><thead><tr><th>CAN id</th><th>Byte</th><th>Bit</th><th>Change</th><th>This build calls it</th><th></th></tr></thead><tbody>${d.map((x,i)=>`<tr><td>0x${x.id.toString(16)}</td><td>${x.byte}</td><td>${x.bit}</td><td>${x.from} to ${x.to}</td><td>${x.expected?E(x.expected):'<span class="quiet">unmapped</span>'}</td><td>${discovery.target&&discovery.target!=='other'?`<button type="button" class="text-button" data-action="disc-save" data-index="${i}">Use for ${E(discovery.label)}</button>`:''}</td></tr>`).join('')}</tbody></table></div>
   <p class="hint">A row whose last column already names the control means the mapping in this build is correct and the switch is reaching the bus. A row marked unmapped is where the signal actually lives on this vehicle. No rows at all means the control is not reported on the segment being tapped.</p>`
   :'<p class="hint">Nothing changed. Either the control is not reported on this CAN segment, or it was not operated while the capture ran. Counters and payloads that change on their own (voltage, odometer) are expected to appear here too, so capture while holding the control steady.</p>'}
  <div class="row"><button class="text-button" data-action="disc-reset">Map another control</button></div>`;
}
function renderSetup(){$('#app').innerHTML=intro('Station settings','')+`<div class="settings-layout"><section class="settings-section"><div class="section-heading"><h2>Device connection</h2><span class="result ${state.status?.connected?'observed':''}">${state.status?.connected?'Connected':'Offline'}</span></div><ol class="setup-steps"><li><span>01</span><div><h3>Install the bridge firmware</h3><p>Upload StationBridge.ino with the vehicle disconnected.</p></div></li><li><span>02</span><div><h3>Join VoltCheck-CAN</h3><p>Password: <code>VoltCheck29</code></p></div></li><li><span>03</span><div><h3>Start the station service</h3><div class="command"><code>python3 station.py</code><button class="text-button" data-action="copy-command">Copy</button></div></div></li><li><span>04</span><div><h3>Open the local station</h3><p><a href="http://127.0.0.1:8765/" target="_blank">http://127.0.0.1:8765/</a></p></div></li></ol><div class="row"><a class="primary" href="VoltCheck-Station.zip" download>Download package ${arrow()}</a><a class="text-button" href="START-HERE.md">Setup guide</a></div></section><section class="settings-section"><h2>Signal mapping check</h2>${discoveryPanel()}</section><section class="settings-section"><h2>Diagnostic profile</h2><div class="setting-row"><span>Vehicle</span><b>Ather Rizta · 2.9 kWh</b></div><div class="setting-row"><span>Mode</span><b>Listen-only</b></div><div class="setting-row"><span>CAN bitrate</span><b>500 kbps</b></div><button class="text-button" data-action="profile-info">Profile details</button></section><section class="settings-section"><h2>Preview</h2><div class="row"><button class="secondary" data-action="demo">Try demo</button><a class="text-button" href="certificate-sample.pdf" target="_blank">Sample certificate</a></div></section></div>`}
let catalogueFilter='all',catalogueSearch='';
function renderCatalogue(){$('#app').innerHTML=intro('Vehicle catalogue','')+`<section class="catalogue-section"><div class="catalogue-toolbar"><div class="filter-tabs" role="group" aria-label="Vehicle family">${[['all','All models'],['rizta','Rizta'],['450','450'],['konarc','Konarc']].map(([v,label])=>`<button data-family="${v}" class="${catalogueFilter===v?'active':''}" aria-pressed="${catalogueFilter===v}">${label}</button>`).join('')}</div><label class="search-field"><span class="sr-only">Search vehicles</span><input id="catalogueSearch" type="search" placeholder="Search model or variant" value="${E(catalogueSearch)}"></label><a class="secondary" href="catalogue/AtherCatalogue-2026-11-06.zip" download>Export</a></div><div class="scroll"><table><thead><tr><th>Model</th><th>Battery</th><th>IDC range</th><th>Top speed</th><th></th></tr></thead><tbody id="catalogueRows"></tbody></table></div><div class="table-footer"><span class="quiet" id="catalogueCount"></span><button class="text-button" data-action="catalogue-notes">Data notes</button></div></section>`;renderCatalogueRows()}
function renderCatalogueRows(){let variants=(catalogue?.variants||[]).filter(v=>(catalogueFilter==='all'||v.family===catalogueFilter)&&[v.model,v.variant_code,v.battery_capacity_label].join(' ').toLowerCase().includes(catalogueSearch.toLowerCase()));$('#catalogueRows').innerHTML=variants.map(v=>`<tr><td><div class="vehicle-cell">${vehiclePhoto(v.model,'thumb')}<div><button class="model-link" data-spec="${E(v.id)}">${E(v.model)}</button><span class="variant-code">${E(v.variant_code||'Announced')}</span></div></div></td><td data-label="Battery">${E(v.battery_capacity_label||'Not published')}</td><td data-label="IDC range">${E(v.idc_range_km??'—')} km</td><td data-label="Top speed">${E(v.top_speed_kmh??'—')} km/h</td><td><button class="icon-button" data-spec="${E(v.id)}" aria-label="View ${E(v.model)} specifications">${arrow()}</button></td></tr>`).join('')||'<tr><td colspan="5" class="no-results">No matching vehicles</td></tr>';$('#catalogueCount').textContent=variants.length+' variants'}
function catalogueNotes(){openInfo('Catalogue data',`<p class="dialog-copy">Manufacturer reference data. Snapshot: ${E(catalogue?.snapshot_date||'—')}.</p><div class="source-notes">${(catalogue?.source_issues||[]).map(x=>`<p>${E(x.note)}</p>`).join('')}</div><div class="row"><a class="text-button" href="catalogue/ather-variants.csv" download>Variants CSV</a><a class="text-button" href="catalogue/ather-specifications.csv" download>Specifications CSV</a><a class="text-button" href="catalogue/ather-catalogue.json" download>JSON</a></div>`)}
function showCatalogueSpec(id){$('#modal').className='';let v=catalogue?.variants.find(v=>v.id===id);if(!v)return;let m=$('#modal');$('#modalContent').innerHTML=`${vehiclePhoto(v.model,'detail')}<h2>${E(v.model)} · ${E(v.battery_capacity_label||v.idc_range_km+' km announcement')}</h2><p class="hint">${E(v.variant_code||'Variant code not published')} · Snapshot ${E(v.snapshot_date)}</p><p><a href="${E(v.source_url)}" target="_blank" rel="noopener">Official source</a></p>${v.battery_capacity_mapping_note?'<p class="dialog-copy">'+E(v.battery_capacity_mapping_note)+'</p>':''}<div class="scroll" style="max-height:55vh"><table><thead><tr><th>Category</th><th>Specification</th><th>Published value</th></tr></thead><tbody>${v.specifications.filter(s=>s.value!==null).map(s=>`<tr><td>${E(s.category)}</td><td>${E(s.label)}</td><td>${s.value==null?'Not provided':E(s.value)}</td></tr>`).join('')||'<tr><td colspan="3">Announcement only. No battery/specification mapping is inferred.</td></tr>'}</tbody></table></div>`;$('#closeModal').onclick=()=>m.close();m.oncancel=()=>m.close();m.showModal()}
async function openReport(r){if(r.schema!=='voltcheck-inspection-v1'||!r.session_id||!r.intake||!Array.isArray(r.checks))throw Error('Not a VoltCheck inspection report');state.reportIntegrity='';if(!r.demo&&r.evidence_payload_json){let bytes=new TextEncoder().encode(r.evidence_payload_json),digest=await crypto.subtle.digest('SHA-256',bytes),hash=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');let expected=JSON.parse(r.evidence_payload_json),actual={...r};delete actual.evidence_payload_json;delete actual.evidence_sha256;const sort=x=>Array.isArray(x)?x.map(sort):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,sort(x[k])])):x;if(hash!==r.evidence_sha256||JSON.stringify(sort(actual))!==JSON.stringify(sort(expected)))throw Error('Report checksum / evidence mismatch');state.reportIntegrity='Report checksum verified. This is an integrity check, not an issuer signature.'}else if(!r.demo)throw Error('Missing integrity payload');await loadPhotos(r.demo?null:r.session_id);state.report=r;state.step=4;state.view='workspace';render()}
function download(name,data,type='application/json'){let url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)}
async function act(fn,button){if(busyAction)return;busyAction=true;let wasDisabled=button?.disabled;if(button)button.disabled=true;try{await fn()}catch(e){toast(e.message)}finally{busyAction=false;if(button?.isConnected)button.disabled=wasDisabled}}
async function refreshStatus(){if(state.local)state.status=await api('/api/status')}
async function enableGps(){if(!state.local)return toast('Open the local station on your phone to record GPS.');if(gpsWatch!==null)return;if(!navigator.geolocation)return toast('GPS is unavailable in this browser.');gpsWatch=navigator.geolocation.watchPosition(async p=>{let c=p.coords;try{await api('/api/gps',{fix_ms:p.timestamp,latitude:c.latitude,longitude:c.longitude,accuracy_m:c.accuracy,speed_kmh:c.speed===null?null:c.speed*3.6,altitude_m:c.altitude});if($('#gpsStatus'))$('#gpsStatus').textContent='GPS active · '+Math.round(c.accuracy)+' m accuracy'}catch(e){toast(e.message)}},e=>{toast('GPS: '+e.message);navigator.geolocation.clearWatch(gpsWatch);gpsWatch=null},{enableHighAccuracy:true,maximumAge:0,timeout:15000})}
document.addEventListener('change',e=>{if(e.target.id==='photoInput'){const f=e.target.files?.[0];if(f)act(()=>capturePhoto(f));e.target.value='';}if(e.target.id==='vinInput'){const f=e.target.files?.[0];if(f)act(()=>captureVinPlate(f));e.target.value='';}});
document.addEventListener('input',e=>{if(e.target.id==='catalogueSearch'){catalogueSearch=e.target.value;renderCatalogueRows();return}let k=e.target.dataset.field;if(k){state.draft[k]=e.target.type==='checkbox'?e.target.checked:e.target.value;if(k==='manufacturer'){state.draft.model=e.target.value==='Ather'?'Rizta':'';state.draft.variant=e.target.value==='Ather'?'2.9 kWh':'';render()}else if(k==='model'||k==='variant'){if(e.target.tagName==='SELECT'){if(k==='model')state.draft.variant=catalogueBatteries(state.draft.model)[0];render()}}}if(e.target.dataset.manual)state.manual[e.target.dataset.manual]=e.target.value;if(e.target.id==='techNotes')state.notes=e.target.value});
document.addEventListener('click',e=>{let b=e.target.closest('button');if(!b)return;let action=b.dataset.action;if(b.id==='mobileNavToggle'){let open=b.closest('aside').classList.toggle('nav-open');b.setAttribute('aria-expanded',String(open));return}if(b.dataset.family){catalogueFilter=b.dataset.family;document.querySelectorAll('[data-family]').forEach(el=>{let on=el.dataset.family===catalogueFilter;el.classList.toggle('active',on);el.setAttribute('aria-pressed',String(on))});renderCatalogueRows();return}if(b.dataset.spec){showCatalogueSpec(b.dataset.spec);return}if(b.dataset.view){document.querySelector('aside').classList.remove('nav-open');$('#mobileNavToggle').setAttribute('aria-expanded','false');state.view=b.dataset.view;render();return}if(b.dataset.step!==undefined){state.step=Number(b.dataset.step);render();return}if(b.dataset.check){state.selected=b.dataset.check;updateChecks();return}if(b.dataset.photo){if(state.demo||!state.local){toast('Connect the local station to store photographs.');return}pendingSlot=b.dataset.photo;let el=$('#photoInput');if(el){el.value='';el.click()}return}if(b.dataset.photoRemove){act(async()=>{await api('/api/photo/delete',{key:Number(b.dataset.photoRemove)});await loadPhotos(state.draft.session_id);render();toast('Photograph removed')});return}if(b.dataset.report)return act(async()=>openReport(await api('/api/report/'+b.dataset.report)));if(b.dataset.export){location.href='/api/export/'+encodeURIComponent(b.dataset.export);return}
act(async()=>{switch(action){case 'catalogue-notes':catalogueNotes();break;case 'disc-baseline':{if(!state.local)throw Error('Connect the station first');const sel=$('#discTarget'),v=sel?sel.value:'other';discovery={phase:'armed',target:v,label:(DISCOVER_TARGETS.find(x=>x[0]===v)||['','Control'])[1],before:await api('/api/raw')};if(!Object.keys(discovery.before.ids||{}).length){discovery=null;throw Error('No CAN frames have been received yet')}render();break}case 'disc-capture':{if(!discovery)break;const after=await api('/api/raw');discovery={...discovery,phase:'done',result:diffBits(discovery.before,after)};render();break}case 'disc-reset':discovery=null;render();break;case 'charger-start':await api('/api/charger-test',{action:'start'});await refreshStatus();render();toast('Charger test started');break;case 'charger-stop':await api('/api/charger-test',{action:'stop'});await refreshStatus();render();toast('Charger test recorded');break;case 'charger-clear':await api('/api/charger-test',{action:'clear'});await refreshStatus();render();toast('Charger test discarded');break;case 'vin-photo':{const el=$('#vinInput');if(el)el.value='';await startVinCapture();break}case 'disc-save':{const d=discovery?.result?.[Number(b.dataset.index)];if(!d)break;await api('/api/learn-signal',{signal:discovery.target,source:{can_id:d.id,byte:d.byte,bit:d.bit}});toast('Saved 0x'+d.id.toString(16)+' byte '+d.byte+' bit '+d.bit+' for '+discovery.label);discovery=null;await refreshStatus();render();break}case 'connect':connectDevice();break;case 'profile-info':profileInfo();break;case 'copy-command':await navigator.clipboard.writeText('python3 station.py');toast('Command copied');break;case 'setup':state.view='setup';render();break;case 'demo':if($('#modal').open)$('#modal').close();if(state.local&&state.status?.active)throw Error('Finish the live inspection before previewing a demo');state.demo=true;state.local=false;state.view='workspace';state.step=0;state.status=null;state.draft={...state.draft,station:'Demo resale centre',technician:'Demo technician',owner_name:'Example owner',registration:'DEMO-VEHICLE',owner_phone:'',vin:'',consent:false};render();break;case 'vehicle-next':if(mapped()){state.step=1;render()}break;case 'back':state.step=Math.max(0,state.step-1);render();break;case 'begin-check':if(state.demo){demoCurrent={...steps.find(s=>s.id===state.selected),phase:'prepare'};demoChecks[state.selected]={id:state.selected,title:demoCurrent.title,status:'running',phase:'prepare',evidence:[]};state.status.checks=demoChecks}else await api('/api/check',{id:state.selected});await refreshStatus();updateChecks();break;case 'simulate':{let r=demoChecks[state.selected],s=steps.find(s=>s.id===state.selected);state.status.signals[s.signal]={value:r.phase==='prepare'?s.from:s.to,age_ms:0,fresh:true};r.evidence.push({demo:true,phase:r.phase,value:r.phase==='prepare'?s.from:s.to});if(r.phase==='prepare')r.phase='action';else{r.status='observed';r.phase='done'}state.status.checks=demoChecks;updateChecks();break}case 'skip':{let reason=await askReason();if(!reason?.trim())return;if(state.demo){demoChecks[state.selected]={id:state.selected,title:steps.find(s=>s.id===state.selected).title,status:'not_observed',reason,evidence:[]};state.status.checks=demoChecks}else await api('/api/skip',{id:state.selected,reason});await refreshStatus();updateChecks();break}case 'next-check':state.selected=steps[Math.min(steps.length-1,steps.findIndex(s=>s.id===state.selected)+1)].id;updateChecks();document.querySelector(`[data-check="${state.selected}"]`)?.scrollIntoView({block:'nearest',inline:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});break;case 'review':state.step=3;render();break;case 'gps':await enableGps();break;case 'road':case 'stationary':if(state.demo){state.status.phase=action==='road'?'road':'stationary';toast('Demo phase changed; no riding data is generated.')}else{await api('/api/phase',{phase:action==='road'?'road':'stationary'});await refreshStatus();if(action==='road'&&navigator.wakeLock)try{wake=await navigator.wakeLock.request('screen')}catch{}if(action==='stationary'&&wake)await wake.release()}updateRoad();break;case 'finalize':if(Object.values(state.manual).some(x=>!x))throw Error('Select an observation for every manual inspection field.');if(state.status.phase==='road')throw Error('Park and end road recording before finalizing.');if(state.demo){state.report={schema:'voltcheck-inspection-v1',demo:true,session_id:state.draft.session_id,intake:{...state.draft},finished_ms:Date.now(),checks:Object.values(demoChecks),manual:{...state.manual},technician_notes:state.notes,snapshot:{},status:'attention_or_incomplete',scope:'DEMONSTRATION ONLY. No vehicle data was collected.'};state.step=4;render()}else await openReport(await api('/api/finalize',{manual:state.manual,notes:state.notes}));break;case 'pdf':await downloadCertificate(state.report,photosForPdf());break;case 'pdf-detailed':await downloadCertificate(state.report,photosForPdf(),true);break;case 'export-photos':if(state.report.demo)throw Error('Demo mode has no vehicle dataset to export.');location.href='/api/export/photos/'+encodeURIComponent(state.report.session_id);break;case 'export-telemetry':if(state.report.demo)throw Error('Demo mode has no vehicle dataset to export.');location.href='/api/export/telemetry/'+encodeURIComponent(state.report.session_id);break;case 'export-raw':if(state.report.demo)throw Error('Demo mode has no vehicle dataset to export.');location.href='/api/export/raw/'+encodeURIComponent(state.report.session_id);break;case 'print':{let details=document.querySelector('.report-details'),wasOpen=details?.open;if(details)details.open=true;window.print();if(details&&!wasOpen)details.open=false;break;}case 'report-json':download(state.report.session_id+'-report.json',JSON.stringify(state.report,null,2));break;case 'export':if(state.report.demo)throw Error('Demo mode has no vehicle dataset to export.');if(!state.local)throw Error('Download the dataset from the original local station.');location.href='/api/export/'+encodeURIComponent(state.report.session_id);break;case 'import':$('#reportFile').click();break;case 'new':if(!state.demo&&state.status?.active)throw Error('An inspection is still recording. Resume and finalize it first.');location.reload();break;}})});
async function poll(){if(polling||!state.local)return;polling=true;try{await refreshStatus();updateConnection();if(state.step===2&&state.view==='workspace')updateChecks();if(state.step===3&&state.view==='workspace')updateRoad()}catch(e){$('#connection').dataset.status='offline';$('#connection').setAttribute('aria-label','Station unavailable');$('#connection').innerHTML='<span class="status-dot"></span><span class="connection-label">Station unavailable</span>'}finally{polling=false}}
async function init(){try{let r=await fetch('catalogue/ather-catalogue.json');if(r.ok)catalogue=await r.json()}catch{}try{let j=await api('/api/status');if(!j.local_service)throw Error('Hosted');state.local=true;state.status=j;state.token=(await api('/api/token')).token;if(j.active){state.draft={...state.draft,...j.intake};await loadPhotos(j.active);state.step=2;toast('An inspection is already recording. Continue checks or finalize its record.')}}catch{state.local=false}render();setInterval(poll,600)}init();
