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
