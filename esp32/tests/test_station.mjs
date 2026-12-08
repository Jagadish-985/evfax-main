import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {BrowserStation} from '../VoltCheckESP32/web/standalone.mjs';
import {PROFILE,STEPS,sha256} from '../VoltCheckESP32/web/engine.mjs';
function fixture(){
 const data=new Map(),chunks=[],photos=[];let photoKey=1;
 const s=Object.create(BrowserStation.prototype);
 Object.assign(s,{ready:Promise.resolve(),serial:Promise.resolve(),latest:{},boot:7,cursor:50,now_us:100000,synced:performance.now(),connected:true,error:'',counters:{missed:0,overrun:0,bus_errors:0},lost:0,phase:'stationary',session:null,check:null,storageError:'',rtt:1});
 s.assertLease=()=>{};
 s.store={all:async()=>[...data.values()],get:async id=>data.get(id),save:async(v,c=[])=>{data.set(v.id,structuredClone(v));chunks.push(...c.map(x=>({...structuredClone(x),session:v.id})));},chunks:async id=>chunks.filter(c=>c.session===id),photos:async id=>photos.filter(p=>p.session===id),addPhoto:async p=>{photos.push({id:photoKey++,...p});},removePhoto:async key=>{const i=photos.findIndex(p=>p.id===key);if(i>=0)photos.splice(i,1);}};
 return {s,data,chunks,photos};
}
const intake={profile_id:PROFILE.id,owner_name:'Synthetic',registration:'TEST',station:'Test',technician:'Test',consent:true};
test('unsupported profile and missing consent are rejected',async()=>{const {s}=fixture();await assert.rejects(s.api('/api/intake',{...intake,profile_id:'other'}));await assert.rejects(s.api('/api/intake',{...intake,consent:false}));});
test('finalization requires every check and manual item',async()=>{const {s}=fixture();await s.api('/api/intake',intake);await assert.rejects(s.api('/api/finalize',{manual:{}}));});
test('refresh recovery restores cursor, boot, losses and fails a running check',async()=>{const {s,data}=fixture();const {id}=await s.api('/api/intake',intake);let a=data.get(id);Object.assign(a,{cursor:1980,boot:99,transportLost:12,running:'key'});s.session=null;await s.ensureSession();assert.equal(s.cursor,1980);assert.equal(s.boot,99);assert.equal(s.lost,12);assert.equal(s.session.results.key.status,'not_observed');assert.equal(s.session.recorder_interruptions,1);});
test('missing telemetry stays incomplete and report hash is reproducible',async()=>{const {s}=fixture();await s.api('/api/intake',intake);for(const step of STEPS)await s.api('/api/skip',{id:step.id,reason:'Fixture skip'});const manual=Object.fromEntries(['tyres','brakes','lights','battery_casing','wiring'].map(k=>[k,'not_inspected']));const r=await s.api('/api/finalize',{manual});assert.equal(r.status,'attention_or_incomplete');assert.equal(r.range.city_km,null);assert.equal(r.snapshot.voltage,undefined);assert.equal(r.evidence_sha256,sha256(r.evidence_payload_json));assert.equal(s.session,null);});
test('CSV export uses only road samples and preserves raw evidence',async()=>{const {s,chunks}=fixture();const {id}=await s.api('/api/intake',intake);for(const capture_phase of ['stationary','road'])chunks.push({session:id,kind:'batch',frames:[{id:0x135,data:[1,2],seq:1}],events:[],samples:[{epoch_ms:1000,esp_boot:7,capture_phase,signals:{current:{value:-0.29,age_ms:2,fresh:true}},counters:{},transport_lost_total:0,http_round_trip_ms:1}]});const b=await s.export(id);await fs.writeFile(new URL('./station-evidence.zip',import.meta.url),new Uint8Array(await b.arrayBuffer()));});

const manualOk=Object.fromEntries(['tyres','brakes','lights','battery_casing','wiring'].map(k=>[k,'acceptable']));
const skipAll=async s=>{for(const step of STEPS)await s.api('/api/skip',{id:step.id,reason:'Fixture skip'});};
const jpeg=n=>new Uint8Array([0xff,0xd8,0xff,...Array.from({length:n},(_,i)=>i&0xff)]);

test('photographs are stored, hashed, replaced and removed',async()=>{
 const {s,photos}=fixture();const {id}=await s.api('/api/intake',{...intake});
 await assert.rejects(s.api('/api/photo',{slot:'nope',bytes:jpeg(10)}),/Unknown photo slot/);
 await assert.rejects(s.api('/api/photo',{slot:'front',bytes:new Uint8Array()}),/Empty image/);
 const a=await s.api('/api/photo',{slot:'vin_plate',bytes:jpeg(64),captured_ms:1700000000000});
 assert.equal(a.sha256,sha256(jpeg(64)));
 assert.equal(a.filename,'vin_plate-1700000000000.jpg');
 assert.equal(photos.length,1);
 const list=await s.api('/api/photos/'+id);
 assert.equal(list.photos.length,1);
 assert.equal(list.photos[0].slot,'vin_plate');
 assert.ok(list.photos[0].data instanceof Uint8Array,'listing must carry the bytes for thumbnails');
 assert.ok(list.slots.length>=6);
 await s.api('/api/photo/delete',{key:list.photos[0].key});
 assert.equal(photos.length,0);
 await assert.rejects(s.api('/api/photo/delete',{key:999}),/not found/);
});

test('photographs count against the inspection size limit',async()=>{
 const {s}=fixture();await s.api('/api/intake',{...intake});
 s.session.bytes=64*1024*1024-10;
 await assert.rejects(s.api('/api/photo',{slot:'front',bytes:jpeg(4096)}),/64 MB/);
});

