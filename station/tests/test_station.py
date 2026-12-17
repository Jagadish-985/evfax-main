import sys,time,tempfile,unittest,json,io,zipfile,csv,hashlib
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from station import Station,PROFILE,STEPS,canonical
from inspection import Check,controls

def f(seq,t,key=False,stand=False,cid=0x102):
 d=[0]*8;d[4]=(8 if key else 0)|(1 if stand else 0)
 return {'seq':seq,'t':t,'id':cid,'ext':False,'rtr':False,'dlc':8,'data':d}
class Checks(unittest.TestCase):
 def test_requires_both_states_and_distinct_frames(self):
  c=Check(STEPS[0],1,0,now=0)
  for i in range(1,4):c.observe(1,f(i,i*100000,key=True))
  self.assertEqual(c.phase,'prepare')
  c.observe(1,f(4,400000));c.observe(1,f(5,600000));self.assertEqual(c.phase,'action')
  c.observe(1,f(6,700000,key=True));c.observe(1,f(6,1000000,key=True));self.assertEqual(c.status,'running')
  c.observe(1,f(7,1000000,key=True));self.assertEqual(c.status,'observed');self.assertEqual(len(c.evidence),2)
 def test_stale_and_pre_prompt_frames_do_not_pass(self):
  c=Check(STEPS[0],1,0,after_us=500000)
  c.observe(1,f(1,100000));c.observe(1,f(2,400000));self.assertIsNone(c.first)
  c.observe(1,f(3,600000),time.time()*1000-5000);self.assertIsNone(c.first)
 def test_timeout_missing_messages(self):
  c=Check(STEPS[0],1,0,now=0);c.tick(61);self.assertEqual(c.status,'not_observed')
 def test_restart(self):
  c=Check(STEPS[0],1,0);c.observe(2,f(1,100000));self.assertEqual(c.status,'not_observed')
 def test_short_frame_ignored(self):self.assertIsNone(controls([0]))
class StationTests(unittest.TestCase):
 def setUp(self):self.tmp=tempfile.TemporaryDirectory();self.s=Station(Path(self.tmp.name),'http://fake',run=False)
 def tearDown(self):self.s.db.close();self.tmp.cleanup()
 def intake(self):return self.s.intake({'profile_id':PROFILE['id'],'owner_name':'Test Owner','registration':'TEST','station':'Test Centre','technician':'Technician','consent':True,'route_type':'city'})
 def test_unsupported_profile_rejected(self):
  with self.assertRaises(ValueError):self.s.intake({'profile_id':'other'})
 def test_finalize_requires_all_attempted(self):
  self.intake()
  with self.assertRaises(ValueError):self.s.finish({},'')
 def test_decode_signed_current_and_missingness(self):
  x=f(1,100000,cid=0x135);x['data'][6:]=[0x85,0xff];self.s.feed(1,x,None)
  self.assertEqual(self.s.latest['current']['value'],-1.23);self.assertNotIn('voltage',self.s.latest)
 def test_report_incomplete_digest_and_raw_export(self):
  sid=self.intake();self.s.boot=1;self.s.feed(1,f(1,100000),None)
  for step in STEPS:self.s.skip(step['id'],'Not available on test vehicle')
  manual={k:'not_inspected' for k in ['tyres','brakes','lights','battery_casing','wiring']}
  r=self.s.finish(manual,'Test only');self.assertEqual(r['status'],'attention_or_incomplete')
  self.assertEqual(hashlib.sha256(r['evidence_payload_json'].encode()).hexdigest(),r['evidence_sha256'])
  self.assertIsNone(r['range']['city_km'])
  z=zipfile.ZipFile(io.BytesIO(self.s.export(sid)));self.assertIn('raw_can.jsonl',z.namelist());self.assertEqual(len(z.read('raw_can.jsonl').splitlines()),1)
  self.assertNotIn('Test Owner',z.read('range_training.csv').decode())
 def test_road_rows_only_in_training_csv(self):
  sid=self.intake()
  for phase in ['stationary','road']:
   x={'epoch_ms':time.time()*1000,'esp_boot':1,'capture_phase':phase,'signals':{},'counters':{},'transport_lost_total':0,'http_round_trip_ms':10,'connected':True}
   self.s.db.execute('insert into samples values(?,?)',(sid,json.dumps(x)))
  self.s.db.commit();z=zipfile.ZipFile(io.BytesIO(self.s.export(sid)))
  rows=list(csv.DictReader(io.StringIO(z.read('range_training.csv').decode())));self.assertEqual(len(rows),1);self.assertEqual(rows[0]['capture_phase'],'road');self.assertEqual(rows[0]['pack_current_a'],'')
if __name__=='__main__':unittest.main()


from inspection import (locks,check_signals,controls,warranty_status,estimate_capacity,set_learned_sources,sources_for,
                        soc_from_ocv,series_count,estimate_charge,estimate_resistance,assess_health,sort_photos,
                        fault_summary,charger_health,photo_coverage,PHOTO_SLOTS,identity_summary)

def lk(seq,t,locked):
 return {'seq':seq,'t':t,'id':0x103,'ext':False,'rtr':False,'dlc':2,'data':[0,2 if locked else 0]}
def sig(**kw):
 return {'epoch_ms':5000,'signals':{k:{'value':v,'fresh':True} for k,v in kw.items()}}
JPEG=bytes([0xff,0xd8,0xff])+bytes(range(256))*4

class BootLockCheck(unittest.TestCase):
 def test_boot_lock_is_gone_from_guided_checks(self):
  self.assertEqual(len(STEPS),8)
  self.assertEqual(len({s['id'] for s in STEPS}),8)
  self.assertFalse(any(s['id']=='boot' for s in STEPS),'boot lock/open must not be a guided check')
 def test_control_with_no_confirmed_source_says_so(self):
  no_source={'id':'synthetic','signal':'seat_lock','title':'Synthetic any-mode step','can_id':0x103,
             'mode':'any','kind':'steady','from':None,'to':None,'timeout_s':60}
  set_learned_sources({})
  c=Check(no_source,1,0,now=0)
  self.assertEqual(c.status,'not_observed')
  self.assertIn('No confirmed CAN position',c.reason)
  self.assertEqual(c.sources,[])
 def test_learned_position_enables_an_any_direction_step(self):
  any_step={'id':'synthetic','signal':'seat_lock','title':'Synthetic any-mode step','can_id':0x103,
            'mode':'any','kind':'steady','from':None,'to':None,'timeout_s':60}
  lk6=lambda seq,t,on:{'seq':seq,'t':t,'id':0x103,'ext':False,'rtr':False,'dlc':8,
                       'data':[0,64 if on else 0,0,0,0,0,0,0]}
  set_learned_sources({'seat_lock':[{'can_id':0x103,'byte':1,'bit':6}]})
  try:
   c=Check(any_step,1,0,now=0)
   self.assertEqual(c.status,'running')
   c.observe(1,lk6(1,100000,True));c.observe(1,lk6(2,400000,True))
   self.assertEqual(c.phase,'action');self.assertIs(c.baseline,True)
   c.observe(1,lk6(3,500000,False));c.observe(1,lk6(4,800000,False))
   self.assertEqual(c.status,'observed');self.assertIs(c.changed,False)
   r=c.result()
   self.assertEqual(r['source_observed'],'0x103/b1.6')
   self.assertEqual(r['evidence'][0]['source_origin'],'learned')
   c2=Check(any_step,1,0,now=0)
   c2.observe(1,lk6(1,100000,False));c2.observe(1,lk6(2,400000,False))
   c2.observe(1,lk6(3,500000,True));c2.observe(1,lk6(4,800000,True))
   self.assertEqual(c2.status,'observed')
  finally:
   set_learned_sources({})
 def test_check_ignores_frames_without_its_positions(self):
  left=next(s for s in STEPS if s['id']=='left')
  c=Check(left,1,0,now=0)
  junk=lambda seq,t:{'seq':seq,'t':t,'id':0x104,'ext':False,'rtr':False,'dlc':8,'data':[255]*8}
  c.observe(1,junk(1,100000));c.observe(1,junk(2,400000))
  self.assertEqual(c.phase,'prepare');self.assertEqual(c.count,0)
  self.assertEqual(locks([0,2]),{'seat_lock':True,'charger_lock2':False,'charger_lock1':False})
  self.assertIsNone(check_signals({'id':0x200,'ext':False,'rtr':False,'data':[0]}))

class OneHertzBus(unittest.TestCase):
 """0x102 arrives at about 1 Hz, so a blink or a horn tap is caught by one frame."""
 def f102(self,seq,t,byte,bit,on):
  d=[0]*8
  if on:d[byte]|=1<<bit
  return {'seq':seq,'t':t,'id':0x102,'ext':False,'rtr':False,'dlc':8,'data':d}
 def test_momentary_controls_pass_on_one_activation_frame(self):
  for sid,byte,bit in [('left',2,0),('right',2,1),('horn',1,1)]:
   step=next(s for s in STEPS if s['id']==sid)
   self.assertEqual(step['kind'],'momentary',sid+' must not use the dwell rule')
   c=Check(step,1,0,now=0)
   c.observe(1,self.f102(1,1000000,byte,bit,False))
   self.assertEqual(c.phase,'prepare','one frame must not confirm the resting state')
   c.observe(1,self.f102(2,2000000,byte,bit,False))
   self.assertEqual(c.phase,'action')
   c.observe(1,self.f102(3,3000000,byte,bit,True))
   r=c.result()
   self.assertEqual(r['status'],'observed',sid+' should pass on one activation frame')
   self.assertEqual(r['pulses'],1);self.assertEqual(r['evidence'][-1]['rule'],'pulse')
 def test_steady_controls_still_need_two_frames(self):
  key=next(s for s in STEPS if s['id']=='key')
  self.assertEqual(key['kind'],'steady')
  c=Check(key,1,0,now=0)
  c.observe(1,self.f102(1,1000000,4,3,False));c.observe(1,self.f102(2,2000000,4,3,False))
  self.assertEqual(c.phase,'action')
  c.observe(1,self.f102(3,3000000,4,3,True))
  self.assertEqual(c.status,'running','one frame must not satisfy a steady check')
  c.observe(1,self.f102(4,4000000,4,3,True))
  self.assertEqual(c.status,'observed')
  self.assertEqual(c.result()['evidence'][-1]['rule'],'dwell')
 def test_indicator_accepted_from_corroborating_0x103_position(self):
  left=next(s for s in STEPS if s['id']=='left')
  self.assertTrue(any(x['can_id']==0x103 and x['byte']==0 and x['bit']==5 for x in sources_for('indicator_left')))
  mk=lambda seq,t,on:{'seq':seq,'t':t,'id':0x103,'ext':False,'rtr':False,'dlc':8,
                      'data':[41 if on else 9,0,0,0,0,0,0,0]}
  c=Check(left,1,0,now=0)
  c.observe(1,mk(1,1000000,False));c.observe(1,mk(2,2000000,False))
  c.observe(1,mk(3,3000000,True))
  self.assertEqual(c.status,'observed')
  self.assertEqual(c.result()['source_observed'],'0x103/b0.5')
  self.assertEqual(c.result()['evidence'][-1]['source_origin'],'evidence')

class Warranty(unittest.TestCase):
 def at(self,d):return time.mktime(time.strptime(d,'%Y-%m-%d'))*1000
 def test_terms_and_unknowns(self):
  live=warranty_status({'warranty_start':'2025-01-01','warranty_months':36,'warranty_km':30000},5000,self.at('2026-01-01'))
  self.assertEqual(live['status'],'in warranty');self.assertEqual(live['km_remaining'],25000)
  old=warranty_status({'warranty_start':'2019-01-01','warranty_months':36,'warranty_km':30000},5000,self.at('2026-01-01'))
  self.assertEqual(old['status'],'out of warranty');self.assertEqual(old['time_status'],'term expired')
  far=warranty_status({'warranty_start':'2025-01-01','warranty_months':36,'warranty_km':3000},5000,self.at('2026-01-01'))
  self.assertEqual(far['distance_status'],'limit exceeded')
  none=warranty_status({},None)
  self.assertEqual(none['status'],'unknown');self.assertIsNone(none['terms_months'])
  self.assertEqual(warranty_status({'first_registered':'2025-01-01','warranty_months':36},None,self.at('2026-01-01'))['basis'],
                   'first registration date')

class Capacity(unittest.TestCase):
 def rows(self,n,i,soc0,step,dt=500):
  return [{'epoch_ms':1000+k*dt,'signals':{'current':{'value':i,'fresh':True},
           'soc':{'value':soc0+k*step,'fresh':True},'voltage':{'value':68,'fresh':True}}} for k in range(n)]
 def test_requires_real_soc_change(self):
  flat=estimate_capacity(self.rows(600,-20,80,0))
  self.assertEqual(flat['status'],'insufficient_data');self.assertIn('state of charge',flat['reason'].lower())
  short=estimate_capacity(self.rows(10,-20,80,-1))
  self.assertEqual(short['status'],'insufficient_data');self.assertIn('usable samples',short['reason'])
  good=estimate_capacity(self.rows(601,-20,80,-10/600))
  self.assertEqual(good['status'],'measured')
  self.assertAlmostEqual(good['usable_capacity_ah'],16.67,delta=0.2)
  self.assertAlmostEqual(good['usable_capacity_kwh'],1.133,delta=0.03)
  self.assertEqual(estimate_capacity([])['status'],'insufficient_data')
 def test_stale_current_is_not_integrated(self):
  rows=self.rows(601,-20,80,-10/600)
  for r in rows:r['signals']['current']['fresh']=False
  self.assertEqual(estimate_capacity(rows)['status'],'insufficient_data')
 def test_gaps_excluded_not_integrated(self):
  rows=self.rows(601,-20,80,-10/600)
  for i in range(300,len(rows)):rows[i]['epoch_ms']+=60000
  self.assertGreaterEqual(estimate_capacity(rows)['excluded_gap_s'],59)

class FaultsChargerPhotos(unittest.TestCase):
 def test_faults_collected_over_session(self):
  self.assertEqual(fault_summary([sig(soc=50)])['status'],'not_observed')
  self.assertEqual(fault_summary([sig(fault_bits=0)])['status'],'no_faults_reported')
  seen=fault_summary([sig(fault_bits=1),sig(fault_bits=4)])
  self.assertEqual(seen['status'],'faults_reported');self.assertEqual(seen['active_count'],2)
  self.assertEqual([x['bit'] for x in seen['active']],[0,2])
  self.assertTrue(all(x['label'] and x['first_seen_ms'] for x in seen['active']))
 def test_charger_is_optional_and_cannot_fail_the_battery_result(self):
  skipped=charger_health([sig(soc=50)],None,None)
  self.assertEqual(skipped['status'],'not_tested')
  self.assertEqual(skipped['outcome_label'],'Not tested')
  self.assertFalse(skipped['tested']);self.assertFalse(skipped['affects_battery_result'])
  self.assertIn('does not count against the battery result',' '.join(skipped['notes']))
  incidental=charger_health([sig(charger_connected=True,charger_output_current=9)],None,None)
  self.assertEqual(incidental['status'],'not_tested')
  self.assertIn('incidental observations',' '.join(incidental['notes']))
  idle=charger_health([sig(charger_connected=True)],None,{'started_ms':1000,'stopped_ms':9000})
  self.assertEqual(idle['status'],'connected_not_charging');self.assertTrue(idle['tested'])
  live=charger_health([sig(charger_connected=True,charger_output_current=9.4,charger_power_w=600,charger_mode=1)],
                      None,{'started_ms':1000,'stopped_ms':9000})
  self.assertEqual(live['status'],'charging_observed');self.assertEqual(live['peak_output_current_a'],9.4)
  self.assertTrue(live['handshake_observed']);self.assertEqual(live['test_duration_s'],8.0)
  self.assertIsNone(live['peak_output_voltage_v'],'never-seen fields must stay None, not 0')
  outside=charger_health([{**sig(charger_connected=True,charger_output_current=9),'epoch_ms':50}],
                         None,{'started_ms':1000,'stopped_ms':9000})
  self.assertEqual(outside['samples_in_window'],0)
  self.assertEqual(outside['status'],'no_output_observed')
 def test_photo_coverage(self):
  empty=photo_coverage([])
  self.assertFalse(empty['complete_key_coverage'])
  self.assertEqual(len(empty['key_missing']),len([s for s in PHOTO_SLOTS if s['key']]))
  full=photo_coverage([{'slot':s['id']} for s in PHOTO_SLOTS if s['key']])
  self.assertTrue(full['complete_key_coverage']);self.assertEqual(full['key_missing'],[])
  self.assertIsNone(identity_summary({'vin_can':{'value':'X','fresh':False}})['vin_can'])

class StationPhotos(unittest.TestCase):
 def setUp(self):self.tmp=tempfile.TemporaryDirectory();self.s=Station(Path(self.tmp.name),'http://fake',run=False)
 def tearDown(self):self.s.db.close();self.tmp.cleanup()
 def start(self):
  return self.s.intake({'profile_id':PROFILE['id'],'owner_name':'Photo Owner','registration':'TEST','station':'Centre',
                        'technician':'Tech','consent':True,'warranty_provider':'Ather Energy',
                        'warranty_start':'2025-01-01','warranty_months':36,'warranty_km':30000})
 def test_store_hash_replace_and_remove(self):
  sid=self.start()
  with self.assertRaises(ValueError):self.s.add_photo('nope',JPEG)
  with self.assertRaises(ValueError):self.s.add_photo('front',b'')
  r=self.s.add_photo('vin_plate',JPEG,captured_ms=1700000000000)
  self.assertEqual(r['sha256'],hashlib.sha256(JPEG).hexdigest())
  self.assertEqual(r['filename'],'vin_plate-1700000000000.jpg')
  got=self.s.photos(sid)
  self.assertEqual(len(got),1);self.assertIn('data_b64',got[0])
  # a second capture in the same slot replaces the first
  self.s.add_photo('vin_plate',JPEG+b'x',captured_ms=1700000000001)
  self.assertEqual(len(self.s.photos(sid)),1)
  self.s.remove_photo(self.s.photos(sid)[0]['key'])
  self.assertEqual(self.s.photos(sid),[])
  with self.assertRaises(ValueError):self.s.remove_photo(999)
 def test_report_carries_new_sections(self):
  sid=self.start()
  self.s.add_photo('front',JPEG,captured_ms=1700000000000)
  for st in STEPS:self.s.skip(st['id'],'Fixture skip')
  rep=self.s.finish({k:'acceptable' for k in ['tyres','brakes','lights','battery_casing','wiring']},'')
  self.assertEqual(rep['battery_warranty']['provider'],'Ather Energy')
  self.assertEqual(rep['battery_warranty']['terms_km'],30000)
  self.assertEqual(rep['battery_capacity']['status'],'insufficient_data')
  self.assertEqual(rep['faults']['status'],'not_observed')
  self.assertEqual(rep['charger_health']['status'],'not_tested')
  self.assertFalse(rep['charger_health']['affects_battery_result'])
  self.assertFalse(rep['quality']['charger_tested'])
  self.assertEqual(len(rep['photos']),1)
  self.assertEqual(rep['photos'][0]['sha256'],hashlib.sha256(JPEG).hexdigest())
  self.assertNotIn('data_b64',rep['photos'][0])
  self.assertFalse(rep['photo_coverage']['complete_key_coverage'])
  self.assertIn('vin_plate',rep['photo_coverage']['key_missing'])
  self.assertIn('identity',rep);self.assertIn('bms_board_diagnostics',rep)
  self.assertEqual(rep['evidence_sha256'],hashlib.sha256(rep['evidence_payload_json'].encode()).hexdigest())
  self.assertIn('battery_warranty',rep['evidence_payload_json'])
 def test_active_fault_blocks_complete_status(self):
  sid=self.start()
  snap={'epoch_ms':1000,'esp_boot':7,'capture_phase':'stationary','counters':{},'transport_lost_total':0,
        'http_round_trip_ms':1,'signals':{'fault_bits':{'value':1,'age_ms':1,'fresh':True}}}
  self.s.db.execute('insert into samples values(?,?)',(sid,json.dumps(snap)));self.s.db.commit()
  for st in STEPS:
   self.s.results[st['id']]={'id':st['id'],'status':'observed','phase':'done','evidence':[]}
  rep=self.s.finish({k:'acceptable' for k in ['tyres','brakes','lights','battery_casing','wiring']},'')
  self.assertEqual(rep['faults']['status'],'faults_reported')
  self.assertEqual(rep['quality']['active_fault_count'],1)
  self.assertEqual(rep['status'],'attention_or_incomplete')
 def test_zip_carries_photos_and_manifest(self):
  sid=self.start()
  self.s.add_photo('rear',JPEG,captured_ms=1700000000000)
  z=zipfile.ZipFile(io.BytesIO(self.s.export(sid)))
  names=z.namelist()
  self.assertIn('photos/rear-1700000000000.jpg',names)
  self.assertIn('photos.json',names)
  self.assertEqual(z.read('photos/rear-1700000000000.jpg'),JPEG)
  self.assertEqual(json.loads(z.read('photos.json'))[0]['sha256'],hashlib.sha256(JPEG).hexdigest())
 def test_raw_capture_backs_mapping_tool(self):
  self.s.feed(7,{'seq':1,'t':1000,'id':0x102,'ext':False,'rtr':False,'dlc':8,'data':[1,0,0,0,8,0,0,0]},None)
  r=self.s.raw()
  self.assertEqual(r['ids']['258']['data'],[1,0,0,0,8,0,0,0])
  self.assertEqual(r['ids']['258']['count'],1)


REAL_CELLS=[4.0615,4.0615,4.0614,4.0612,4.0615,4.0606,4.0612,4.0609,4.0614,4.0609,4.0621,4.0618,4.0621,4.0611]
def snap_of(**kw):
 return {k:{'value':v,'fresh':True} for k,v in kw.items()}
REAL_SNAP={**snap_of(voltage=56.86,current=-0.33,soc=87.5,bms_soh=92,temp1=23.9,temp2=24.1),
           **{'cell%d'%(i+1):{'value':v,'fresh':True} for i,v in enumerate(REAL_CELLS)}}
IDLE=[{'epoch_ms':1000+k*500,'signals':snap_of(current=-0.33,voltage=56.86,soc=87.5)} for k in range(700)]

class ChargeAndHealth(unittest.TestCase):
 """Mirrors the JavaScript estimator tests; both must agree on the same inputs."""
 def test_ocv_curve_monotonic_and_clamped(self):
  self.assertEqual(soc_from_ocv(2.0),0);self.assertEqual(soc_from_ocv(4.5),100)
  prev=-1;v=3.3
  while v<=4.2:
   s=soc_from_ocv(v);self.assertGreaterEqual(s,prev,'curve went backwards at %.2f'%v);prev=s;v+=0.01
  self.assertLess(abs(soc_from_ocv(4.05)-85),5)
 def test_series_derived_not_assumed(self):
  self.assertEqual(series_count(REAL_SNAP)['count'],14)
  self.assertIn('pack voltage',series_count(REAL_SNAP)['basis'])
  self.assertIsNone(series_count({})['count'])
 def test_charge_estimated_and_cross_checked(self):
  c=estimate_charge(IDLE,REAL_SNAP,2.9)
  self.assertEqual(c['ocv']['status'],'estimated')
  self.assertLess(abs(c['ocv']['cell_v']-4.0614),0.0002)
  self.assertTrue(80<c['ocv']['soc_pct']<92)
  self.assertEqual(c['agreement']['verdict'],'consistent')
  self.assertEqual(c['ekf']['status'],'estimated')
  self.assertLess(abs(c['ekf']['soc_pct']-c['ocv']['soc_pct']),1,'EKF and OCV should agree closely at rest')
  self.assertEqual(c['best_estimate_basis'],'EKF (2nd-order RC model)')
  self.assertTrue(2000<c['usable_energy_remaining_wh']<2900)
  loaded=estimate_charge(IDLE,{**REAL_SNAP,'current':{'value':-40,'fresh':True}},2.9)
  self.assertEqual(loaded['ocv']['status'],'unavailable')
  self.assertIn('not at rest',loaded['ocv']['reason'])
  self.assertEqual(loaded['ekf']['status'],'estimated')
  self.assertEqual(loaded['best_estimate_basis'],'EKF (2nd-order RC model)')
 def test_divergent_bms_is_flagged(self):
