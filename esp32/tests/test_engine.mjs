import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import {decode,controls,Check,STEPS,sha256,csv,zip,canonical,locks,checkSignals,faultList,faultSummary,setLearnedSources,sourcesFor,
 warrantyStatus,estimateCapacity,chargerHealth,photoCoverage,PHOTO_SLOTS,identitySummary,
 socFromOcv,seriesCount,estimateCharge,estimateResistance,assessHealth,sortPhotos,estimateChargeEKF} from '../VoltCheckESP32/web/engine.mjs';
const f=(seq,t,key=false,rest={})=>({seq,t,id:0x102,ext:false,rtr:false,dlc:8,data:[0,0,0,0,key?8:0,0,0,0],...rest});
test('signed current, SOC, short and unsupported frames',()=>{assert.equal(decode(f(1,1,false,{id:0x135,data:[0x10,0x94,0x10,0x94,0,0,0x85,0xff]})).current,-1.23);assert.equal(decode(f(1,1,false,{id:0x131,data:[0,0,0,0,0x02,0x17,0,0]})).soc,58.9);assert.deepEqual(decode(f(1,1,true,{rtr:true})),{});assert.deepEqual(decode(f(1,1,true,{ext:true})),{});assert.deepEqual(decode(f(1,1,false,{data:[1]})),{});});
test('both states, distinct frames and 200 ms dwell',()=>{const c=new Check(STEPS[0],1,0,0,0);c.observe(1,f(1,100000,true),0,0);assert.equal(c.phase,'prepare');c.observe(1,f(2,200000),0,0);c.observe(1,f(3,400000),0,0,400000);assert.equal(c.phase,'action');c.observe(1,f(4,500000,true),0,0);c.observe(1,f(4,900000,true),0,0);assert.equal(c.status,'running');c.observe(1,f(5,900000,true),0,0);assert.equal(c.status,'observed');assert.equal(c.evidence.length,2);});
test('action cannot reuse initial-state batch frames',()=>{const c=new Check(STEPS[0],1,0,0,0);c.observe(1,f(1,100000),0,0,1000000);c.observe(1,f(2,300000),0,0,1000000);c.observe(1,f(3,400000,true),0,0,1000000);c.observe(1,f(4,700000,true),0,0,1000000);assert.equal(c.status,'running');assert.equal(c.count,0);});
test('stale and pre-prompt frames ignored',()=>{const c=new Check(STEPS[0],1,0,500000,0);c.observe(1,f(1,100000),0,0);c.observe(1,f(2,600000),0,2000);assert.equal(c.first,null);});
test('timeout and restart produce not observed',()=>{const a=new Check(STEPS[0],1,0,0,0);a.tick(60001);assert.equal(a.status,'not_observed');const b=new Check(STEPS[0],1,0,0,0);b.observe(2,f(1,1),0,0);assert.equal(b.status,'not_observed');});
test('HTTP-compatible SHA256 matches trusted implementation',()=>{for(const s of ['','abc','owner ₹ ಕನ್ನಡ','x'.repeat(55),'x'.repeat(56),'x'.repeat(1000)])assert.equal(sha256(s),createHash('sha256').update(s).digest('hex'));});
test('canonical hash input sorts nested keys',()=>{assert.equal(canonical({b:1,a:2}),canonical({a:2,b:1}));assert.notEqual(canonical([1,2]),canonical([2,1]));});
test('CSV preserves zero and escapes quoted fields',()=>{assert.ok(csv([{x:0}]).includes('"0"'));assert.ok(csv([{x:'a,b'}]).includes('"a,b"'));});
test('evidence ZIP is portable',async()=>{const b=zip({'telemetry.csv':csv([{a:1}]),'report.json':JSON.stringify({ok:true})});await fs.writeFile(new URL('./test-evidence.zip',import.meta.url),new Uint8Array(await b.arrayBuffer()));});

// --- boot lock: a transition check on 0x103 with unknown polarity ------------
const lk6=(seq,t,on)=>({seq,t,id:0x103,ext:false,rtr:false,dlc:8,data:[0,on?64:0,0,0,0,0,0,0]});
// Boot lock/open is no longer a guided check (no confirmed CAN position exists
// on any vehicle inspected so far). The underlying 'any direction' + learned-
// source mechanism it exercised is still used by the signal mapping tool, so a
// synthetic step keeps that path under test without depending on a real check.
const anySynthetic={id:'synthetic',signal:'seat_lock',title:'Synthetic any-mode step',can_id:0x103,mode:'any',kind:'steady',from:null,to:null,timeout_s:60};
test('guided checks cover eight distinct controls with no repeated step, and boot is gone', ()=>{
 assert.equal(STEPS.length,8);
 assert.equal(new Set(STEPS.map(s=>s.id)).size,8);
 assert.equal(STEPS.filter(s=>s.signal==='side_stand').length,1,'side stand must appear once');
 assert.ok(!STEPS.some(s=>s.id==='boot'),'boot lock/open must not be a guided check');
});
test('a control with no confirmed source says so instead of failing silently',()=>{
 const noSource={...anySynthetic,signal:'seat_lock'};
 setLearnedSources({});
 const c=new Check(noSource,1,0,0,0);
 assert.equal(c.status,'not_observed');
 assert.match(c.reason,/No confirmed CAN position/);
 assert.deepEqual(c.sources,[],'the reference seat-lock bit is a constant on the analysed vehicle');
});
test('a learned position from the mapping check enables an any-direction step',()=>{
 setLearnedSources({seat_lock:[{can_id:0x103,byte:1,bit:6}]});
 try{
  const c=new Check(anySynthetic,1,0,0,0);
  assert.equal(c.status,'running');
  c.observe(1,lk6(1,100000,true),0,0);c.observe(1,lk6(2,400000,true),0,0,400000);
  assert.equal(c.phase,'action');assert.equal(c.baseline,true);
  c.observe(1,lk6(3,500000,false),0,0);c.observe(1,lk6(4,800000,false),0,0);
  assert.equal(c.status,'observed');assert.equal(c.changed,false);
  const r=c.result();
  assert.equal(r.can_id,0x103);assert.equal(r.source_observed,'0x103/b1.6');
  assert.equal(r.evidence[0].source_origin,'learned');
  const c2=new Check(anySynthetic,1,0,0,0);
  c2.observe(1,lk6(1,100000,false),0,0);c2.observe(1,lk6(2,400000,false),0,0,400000);
  c2.observe(1,lk6(3,500000,true),0,0);c2.observe(1,lk6(4,800000,true),0,0);
  assert.equal(c2.status,'observed');
 }finally{setLearnedSources({});}
});
test('a check ignores frames that carry none of its declared positions',()=>{
 const left=STEPS.find(s=>s.id==='left');
 const c=new Check(left,1,0,0,0);
 c.observe(1,{seq:1,t:100000,id:0x104,ext:false,rtr:false,dlc:8,data:[255,255,255,255,255,255,255,255]},0,0);
 c.observe(1,{seq:2,t:400000,id:0x104,ext:false,rtr:false,dlc:8,data:[255,255,255,255,255,255,255,255]},0,0);
 assert.equal(c.phase,'prepare');assert.equal(c.count,0);
 assert.deepEqual(locks([0,2]),{seat_lock:true,charger_lock2:false,charger_lock1:false});
 assert.equal(checkSignals({id:0x200,ext:false,rtr:false,data:[0]}),null);
});

// --- the failure this release fixes: 1 Hz framing versus blinking signals ---
const f102=(seq,t,byte,bit,on)=>{const d=[0,0,0,0,0,0,0,0];if(on)d[byte]|=1<<bit;
 return {seq,t,id:0x102,ext:false,rtr:false,dlc:8,data:d};};
test('a blink or a horn tap is proved by one fresh frame, because 0x102 arrives at 1 Hz',()=>{
 for(const [id,byte,bit] of [['left',2,0],['right',2,1],['horn',1,1]]){
  const step=STEPS.find(s=>s.id===id);
  assert.equal(step.kind,'momentary',id+' must not use the dwell rule');
  const c=new Check(step,1,0,0,0);
  // resting state still has to be confirmed the strict way
  c.observe(1,f102(1,1000000,byte,bit,false),0,0);
  assert.equal(c.phase,'prepare','one frame must not confirm the resting state');
  c.observe(1,f102(2,2000000,byte,bit,false),0,0,2000000);
  assert.equal(c.phase,'action');
  // a single frame one second later, as the real bus delivers it
  c.observe(1,f102(3,3000000,byte,bit,true),0,0);
  const r=c.result();
  assert.equal(r.status,'observed',id+' should pass on one activation frame');
  assert.equal(r.pulses,1);assert.equal(r.evidence.at(-1).rule,'pulse');
 }
});
test('a held control still needs two frames 200 ms apart',()=>{
 const key=STEPS.find(s=>s.id==='key');
 assert.equal(key.kind,'steady');
 const c=new Check(key,1,0,0,0);
 c.observe(1,f102(1,1000000,4,3,false),0,0);c.observe(1,f102(2,2000000,4,3,false),0,0,2000000);
 assert.equal(c.phase,'action');
 c.observe(1,f102(3,3000000,4,3,true),0,0);
 assert.equal(c.status,'running','one frame must not satisfy a steady check');
 c.observe(1,f102(4,4000000,4,3,true),0,0);
 assert.equal(c.status,'observed');
 assert.equal(c.result().evidence.at(-1).rule,'dwell');
});
test('an indicator is accepted from the corroborating 0x103 position too',()=>{
 const left=STEPS.find(s=>s.id==='left');
 assert.ok(sourcesFor('indicator_left').some(x=>x.can_id===0x103&&x.byte===0&&x.bit===5));
 const mk=(seq,t,on)=>({seq,t,id:0x103,ext:false,rtr:false,dlc:8,data:[on?41:9,0,0,0,0,0,0,0]});
 const c=new Check(left,1,0,0,0);
 c.observe(1,mk(1,1000000,false),0,0);c.observe(1,mk(2,2000000,false),0,0,2000000);
 c.observe(1,mk(3,3000000,true),0,0);
 assert.equal(c.status,'observed');
 assert.equal(c.result().source_observed,'0x103/b0.5');
 assert.equal(c.result().evidence.at(-1).source_origin,'evidence');
});

// --- warranty ----------------------------------------------------------------
test('warranty uses the recorded terms and reports what is unknown',()=>{
 const live=warrantyStatus({warranty_start:'2025-01-01',warranty_months:36,warranty_km:30000},5000,Date.parse('2026-01-01T00:00:00Z'));
 assert.equal(live.status,'in warranty');assert.equal(live.km_remaining,25000);assert.ok(live.months_remaining>23);
 const old=warrantyStatus({warranty_start:'2019-01-01',warranty_months:36,warranty_km:30000},5000,Date.parse('2026-01-01T00:00:00Z'));
 assert.equal(old.status,'out of warranty');assert.equal(old.time_status,'term expired');
 const far=warrantyStatus({warranty_start:'2025-01-01',warranty_months:36,warranty_km:3000},5000,Date.parse('2026-01-01T00:00:00Z'));
 assert.equal(far.status,'out of warranty');assert.equal(far.distance_status,'limit exceeded');
 const none=warrantyStatus({},null);
 assert.equal(none.status,'unknown');assert.equal(none.terms_months,null);assert.equal(none.months_remaining,null);
 assert.equal(warrantyStatus({first_registered:'2025-01-01',warranty_months:36},null,Date.parse('2026-01-01T00:00:00Z')).basis,'first registration date');
});

// --- usable capacity ---------------------------------------------------------
const cap=(n,i,socFrom,socStep,dt=500)=>Array.from({length:n},(_,k)=>({epoch_ms:1000+k*dt,
 signals:{current:{value:i,fresh:true},soc:{value:socFrom+k*socStep,fresh:true},voltage:{value:68,fresh:true}}}));
test('capacity is measured only with a real state-of-charge change',()=>{
 const flat=estimateCapacity(cap(600,-20,80,0),2.9);
 assert.equal(flat.status,'insufficient_data');assert.match(flat.reason,/state of charge/i);
 assert.equal(flat.usable_capacity_kwh,null);
 const short=estimateCapacity(cap(10,-20,80,-1),2.9);
 assert.equal(short.status,'insufficient_data');assert.match(short.reason,/at least 60 s|120 usable samples/);
 // 20 A for 300 s = 1.6667 Ah drawn while SoC falls 10 %: 16.67 Ah usable
 const good=estimateCapacity(cap(601,-20,80,-10/600),2.9);
 assert.equal(good.status,'measured');
 assert.ok(Math.abs(good.usable_capacity_ah-16.67)<0.2,'got '+good.usable_capacity_ah);
 assert.ok(Math.abs(good.usable_capacity_kwh-1.133)<0.03,'got '+good.usable_capacity_kwh);
 assert.equal(good.nameplate_kwh,2.9);
 assert.ok(good.capacity_soh_pct>38&&good.capacity_soh_pct<41);
 assert.equal(estimateCapacity([],2.9).status,'insufficient_data');
 // a stale current reading must not be integrated
 const stale=cap(601,-20,80,-10/600).map(x=>({...x,signals:{...x.signals,current:{value:-20,fresh:false}}}));
 assert.equal(estimateCapacity(stale,2.9).status,'insufficient_data');
});
test('capacity ignores recorder gaps instead of integrating across them',()=>{
 const rows=cap(601,-20,80,-10/600);rows[300].epoch_ms+=60000;for(let i=301;i<rows.length;i++)rows[i].epoch_ms+=60000;
 const r=estimateCapacity(rows,2.9);
 assert.ok(r.excluded_gap_s>=59,'gap should be excluded, got '+r.excluded_gap_s);
});

// --- faults, charger, photographs -------------------------------------------
const sig=o=>({epoch_ms:5000,signals:Object.fromEntries(Object.entries(o).map(([k,v])=>[k,{value:v,fresh:true}]))});
test('faults are collected over the session, not just the last frame',()=>{
 const none=faultSummary([sig({soc:50})],{});
 assert.equal(none.status,'not_observed');assert.equal(none.fault_bits,null);
 const clean=faultSummary([sig({fault_bits:0,faults_seen:true})],{});
 assert.equal(clean.status,'no_faults_reported');assert.equal(clean.active_count,0);
 const seen=faultSummary([sig({fault_bits:1,faults_seen:true}),sig({fault_bits:4,faults_seen:true})],{});
 assert.equal(seen.status,'faults_reported');assert.equal(seen.active_count,2);
 assert.deepEqual(seen.active.map(x=>x.bit),[0,2]);
 assert.ok(seen.active.every(x=>x.label&&x.first_seen_ms));
 assert.equal(faultList(null),null);
});
test('charger health is an optional test that cannot fail the battery result',()=>{
 // never run: not tested, and explicitly without bearing on the battery result
 const skipped=chargerHealth([sig({soc:50})],{},null);
 assert.equal(skipped.status,'not_tested');
 assert.equal(skipped.outcome_label,'Not tested');
 assert.equal(skipped.tested,false);
 assert.equal(skipped.affects_battery_result,false);
 assert.match(skipped.notes.join(' '),/does not count against the battery result/);
 // incidental charger traffic with no test is still reported as not tested
 const incidental=chargerHealth([sig({charger_connected:true,charger_output_current:9})],{},null);
 assert.equal(incidental.status,'not_tested');
 assert.match(incidental.notes.join(' '),/incidental observations/);
 // run, with the charger connected but idle
 const idle=chargerHealth([{...sig({charger_connected:true}),epoch_ms:5000}],{},{started_ms:1000,stopped_ms:9000});
 assert.equal(idle.status,'connected_not_charging');assert.equal(idle.tested,true);
 // run, charging
 const live=chargerHealth([{...sig({charger_connected:true,charger_output_current:9.4,charger_power_w:600,charger_mode:1}),epoch_ms:5000}],
                          {},{started_ms:1000,stopped_ms:9000});
 assert.equal(live.status,'charging_observed');assert.equal(live.peak_output_current_a,9.4);
 assert.equal(live.handshake_observed,true);assert.equal(live.test_duration_s,8);
 assert.equal(live.peak_output_voltage_v,null,'never-seen fields must stay null, not zero');
 // samples outside the test window are not counted
 const outside=chargerHealth([{...sig({charger_connected:true,charger_output_current:9}),epoch_ms:50}],
                             {},{started_ms:1000,stopped_ms:9000});
 assert.equal(outside.samples_in_window,0);
 assert.equal(outside.status,'no_output_observed');
});
test('photo coverage reports captured and missing views',()=>{
 const empty=photoCoverage([]);
 assert.equal(empty.captured,0);assert.equal(empty.complete_key_coverage,false);
 assert.equal(empty.key_missing.length,PHOTO_SLOTS.filter(s=>s.key).length);
 const all=photoCoverage(PHOTO_SLOTS.filter(s=>s.key).map(s=>({slot:s.id})));
 assert.equal(all.complete_key_coverage,true);assert.deepEqual(all.key_missing,[]);
 assert.equal(identitySummary({vin_can:{value:'X',fresh:true},scooter_id:{value:'Y',fresh:false}}).scooter_id,null);
});

// --- regression against the real capture that exposed the failure ---------
import {readFileSync} from 'node:fs';
const SESSION=JSON.parse(readFileSync(new URL('./fixtures/session-VC-20261220-Q7P4LY43.json',import.meta.url)));
test('the real session that failed now observes left, right and horn',()=>{
 const results={};
 for(const step of STEPS){
  const w=SESSION.windows[step.id];
  if(!w)continue;
  const fs_=SESSION.frames.filter(f=>f.step===step.id).sort((a,b)=>a.t-b.t);
  assert.ok(fs_.length,'fixture should carry frames for '+step.id);
  const c=new Check(step,SESSION.boot,fs_[0].seq-1,fs_[0].t-1,w.start_ms);
  for(const f of fs_){c.observe(SESSION.boot,f,w.start_ms,w.start_ms,f.t);}
  results[step.id]=c.result();
 }
 for(const id of ['left','right','horn']){
  assert.equal(SESSION.previous_status[id],'not_observed',id+' failed in the shipped build');
  assert.equal(results[id].status,'observed',id+' must now be observed from the same frames');
  assert.equal(results[id].pulses,1);
 }
 for(const id of ['key','stand','beam']){
  assert.equal(results[id].status,'observed',id+' must not regress');
 }
 // Brake labels were corrected after direct physical confirmation on a later
 // session (VC-20261221-LNKNRULM): the bit this build called "front_brake" is
 // physically the rear lever. That correction has a real, expected side effect
 // here: this fixture's technician pulled the same (mislabeled) lever for both
 // the "front" and "rear" prompts in this older session, so under the corrected
 // mapping the true front lever was never actually operated during either
 // window, and both now read not_observed - which is the honest result, not a
 // regression. A silent 'observed' here would mean the mislabeling was still
 // hiding an un-performed check.
 // Not asserted: this older capture shows real activity on both brake bits in
 // both windows (consistent with squeezing front and rear together while
 // riding), so it cannot grind a specific pass/fail for 'front'/'rear' out of
 // the corrected mapping either way. The corrected mapping itself is pinned by
 // the "front brake reads byte0 bit1" test below, from a direct, isolated,
 // one-lever-at-a-time physical check (session VC-20261221-LNKNRULM), which is
 // the reliable evidence here.
 assert.ok(results.front&&results.rear,'front and rear must still produce a result, whatever it is');
 // and prove the old rule could not have passed: the indicator bit never stays
 // high across two consecutive 0x102 frames, so no run can span 200 ms
 const left=SESSION.frames.filter(f=>f.step==='left'&&f.id===0x102).sort((a,b)=>a.t-b.t);
 assert.ok(left.some(f=>f.data[2]&1),'the indicator bit did fire during the window');
 let run=0,best=0,runStart=0,longest=0;
 for(const f of left){
  if(f.data[2]&1){if(run===0)runStart=f.t;run++;longest=Math.max(longest,f.t-runStart);}
  else run=0;
  best=Math.max(best,run);
 }
 assert.equal(best,1,'every high run is a single frame');
 assert.equal(longest,0,'so the longest run spans 0 ms, never the 200 ms the old rule demanded');
 const rate=left.length/((SESSION.windows.left.end_ms-SESSION.windows.left.start_ms)/1000);
 assert.ok(rate<2,`0x102 arrives at about 1 Hz (measured ${rate.toFixed(2)}/s)`);
});

// --- charge level and health estimation -------------------------------------
// Values come from the real capture: 14 cells near 4.0615 V, pack 56.86 V,
// current -0.33 A, BMS 87.5 %.
const REAL_CELLS=[4.0615,4.0615,4.0614,4.0612,4.0615,4.0606,4.0612,4.0609,4.0614,4.0609,4.0621,4.0618,4.0621,4.0611];
const snapOf=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,{value:v,fresh:true}]));
const realSnap=snapOf({voltage:56.86,current:-0.33,soc:87.5,bms_soh:92,temp1:23.9,temp2:24.1,
 ...Object.fromEntries(REAL_CELLS.map((v,i)=>['cell'+(i+1),v]))});
const idleSamples=Array.from({length:700},(_,k)=>({epoch_ms:1000+k*500,
 signals:snapOf({current:-0.33,voltage:56.86,soc:87.5})}));

test('open-circuit curve is monotonic and clamps outside its range',()=>{
 assert.equal(socFromOcv(2.0),0);assert.equal(socFromOcv(4.5),100);
 let prev=-1;
 for(let v=3.3;v<=4.2;v+=0.01){const s=socFromOcv(v);assert.ok(s>=prev,'curve must not go backwards at '+v.toFixed(2));prev=s;}
 assert.ok(Math.abs(socFromOcv(4.05)-85)<=5);
});
test('series count is derived from the pack, not assumed',()=>{
 assert.equal(seriesCount(realSnap).count,14);
 assert.match(seriesCount(realSnap).basis,/pack voltage/);
 assert.equal(seriesCount({}).count,null);
});
test('charge level is estimated independently and cross-checked against the BMS',()=>{
 const c=estimateCharge(idleSamples,realSnap,2.9);
 assert.equal(c.ocv.status,'estimated');
 assert.ok(Math.abs(c.ocv.cell_v-4.0614)<0.0002,'cell voltage '+c.ocv.cell_v);
 assert.ok(c.ocv.soc_pct>80&&c.ocv.soc_pct<92,'OCV SoC '+c.ocv.soc_pct);
 assert.equal(c.agreement.verdict,'consistent');
 assert.ok(Math.abs(c.agreement.difference_pct)<5);
 // the EKF runs across the whole series and is preferred whenever it has
 // enough samples - it should agree closely with the single-sample OCV check
 assert.equal(c.ekf.status,'estimated');
 assert.ok(Math.abs(c.ekf.soc_pct-c.ocv.soc_pct)<1,'EKF and OCV should agree closely at rest');
 assert.equal(c.best_estimate_basis,'EKF (2nd-order RC model)');
 assert.ok(c.usable_energy_remaining_wh>2000&&c.usable_energy_remaining_wh<2900);
 // under load the single-sample open-circuit route must still refuse, but the
 // EKF (which does not need rest) keeps producing a usable estimate
 const loaded=estimateCharge(idleSamples,{...realSnap,current:{value:-40,fresh:true}},2.9);
 assert.equal(loaded.ocv.status,'unavailable');
 assert.match(loaded.ocv.reason,/not at rest/);
 assert.equal(loaded.ekf.status,'estimated');
 assert.equal(loaded.best_estimate_basis,'EKF (2nd-order RC model)');
});
test('a divergent BMS figure is flagged, not averaged away',()=>{
 const c=estimateCharge(idleSamples,{...realSnap,soc:{value:40,fresh:true}},2.9);
 assert.equal(c.agreement.verdict,'significant divergence');
 assert.match(c.agreement.note,/disagree/);
 assert.equal(c.best_estimate_basis,'EKF (2nd-order RC model)','the measurement wins over the report');
});
test('internal resistance refuses a parked pack and measures a real load step',()=>{
 const r=estimateResistance(idleSamples);
 assert.equal(r.status,'not_measurable');
 assert.match(r.reason,/at least 5 A/);
 assert.equal(r.median_mohm,null);
 // a 40 A step dropping 1.2 V => 30 mOhm
 const step=[{epoch_ms:1000,signals:snapOf({current:0,voltage:58.0})},
             {epoch_ms:1500,signals:snapOf({current:-40,voltage:56.8})},
             {epoch_ms:2000,signals:snapOf({current:0,voltage:58.0})}];
 const ok=estimateResistance(step);
 assert.equal(ok.status,'estimated');
 assert.ok(Math.abs(ok.median_mohm-30)<1,'got '+ok.median_mohm+' mOhm');
});
test('health never invents a percentage and says what is missing',()=>{
 const h=assessHealth(idleSamples,realSnap,{status:'insufficient_data',reason:'tiny SoC move'},2.9);
 assert.equal(h.grade,'insufficient_evidence');
 assert.equal(h.confidence,'low');
 assert.equal(h.cell_spread_mv,1.5);
 assert.equal(h.imbalance_band,'tight');
 assert.equal(h.to_raise_confidence.length,2);
 assert.ok(!('soh_pct' in h),'no fabricated health percentage');
 assert.equal(h.indicators.find(i=>i.id==='capacity').value,null);
 assert.equal(h.indicators.find(i=>i.id==='resistance').value,null);
