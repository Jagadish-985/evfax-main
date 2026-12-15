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
  self.assertTrue(c.phase,'prepare')
  c.observe(1,f(4,400000));c.observe(1,f(5,600000));self.assertTrue(c.phase,'action')
  c.observe(1,f(6,700000,key=True));c.observe(1,f(6,1000000,key=True));self.assertTrue(c.status,'running')
  c.observe(1,f(7,1000000,key=True));self.assertTrue(c.status,'observed');self.assertTrue(len(c.evidence),2)
 def test_stale_and_pre_prompt_frames_do_not_pass(self):
  c=Check(STEPS[0],1,0,after_us=500000)
  c.observe(1,f(1,100000));c.observe(1,f(2,400000));self.assertIsNone(c.first)
  c.observe(1,f(3,600000),time.time()*1000-5000);self.assertIsNone(c.first)
 def test_timeout_missing_messages(self):
  c=Check(STEPS[0],1,0,now=0);c.tick(61);self.assertTrue(c.status,'not_observed')
 def test_restart(self):
  c=Check(STEPS[0],1,0);c.observe(2,f(1,100000));self.assertTrue(c.status,'not_observed')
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
  self.assertTrue(self.s.latest['current']['value'],-1.23);self.assertNotIn('voltage',self.s.latest)
 def test_report_incomplete_digest_and_raw_export(self):
  sid=self.intake();self.s.boot=1;self.s.feed(1,f(1,100000),None)
  for step in STEPS:self.s.skip(step['id'],'Not available on test vehicle')
  manual={k:'not_inspected' for k in ['tyres','brakes','lights','battery_casing','wiring']}
  r=self.s.finish(manual,'Test only');self.assertTrue(r['status'],'attention_or_incomplete')
  self.assertTrue(hashlib.sha256(r['evidence_payload_json'].encode()).hexdigest(),r['evidence_sha256'])
  self.assertIsNone(r['range']['city_km'])
  z=zipfile.ZipFile(io.BytesIO(self.s.export(sid)));self.assertIn('raw_can.jsonl',z.namelist());self.assertTrue(len(z.read('raw_can.jsonl').splitlines()),1)
  self.assertNotIn('Test Owner',z.read('range_training.csv').decode())
 def test_road_rows_only_in_training_csv(self):
  sid=self.intake()
  for phase in ['stationary','road']:
   x={'epoch_ms':time.time()*1000,'esp_boot':1,'capture_phase':phase,'signals':{},'counters':{},'transport_lost_total':0,'http_round_trip_ms':10,'connected':True}
   self.s.db.execute('insert into samples values(?,?)',(sid,json.dumps(x)))
  self.s.db.commit();z=zipfile.ZipFile(io.BytesIO(self.s.export(sid)))
  rows=list(csv.DictReader(io.StringIO(z.read('range_training.csv').decode())));self.assertTrue(len(rows),1);self.assertTrue(rows[0]['capture_phase'],'road');self.assertTrue(rows[0]['pack_current_a'],'')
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
  self.assertTrue(len(STEPS),8)
  self.assertTrue(len({s['id'] for s in STEPS}),8)
  self.assertFalse(any(s['id']=='boot' for s in STEPS),'boot lock/open must not be a guided check')
 def test_control_with_no_confirmed_source_says_so(self):
  no_source={'id':'synthetic','signal':'seat_lock','title':'Synthetic any-mode step','can_id':0x103,
             'mode':'any','kind':'steady','from':None,'to':None,'timeout_s':60}
  set_learned_sources({})
  c=Check(no_source,1,0,now=0)
  self.assertTrue(c.status,'not_observed')
  self.assertIn('No confirmed CAN position',c.reason)
  self.assertTrue(c.sources,[])
 def test_learned_position_enables_an_any_direction_step(self):
  any_step={'id':'synthetic','signal':'seat_lock','title':'Synthetic any-mode step','can_id':0x103,
            'mode':'any','kind':'steady','from':None,'to':None,'timeout_s':60}
  lk6=lambda seq,t,on:{'seq':seq,'t':t,'id':0x103,'ext':False,'rtr':False,'dlc':8,
                       'data':[0,64 if on else 0,0,0,0,0,0,0]}
  set_learned_sources({'seat_lock':[{'can_id':0x103,'byte':1,'bit':6}]})
  try:
   c=Check(any_step,1,0,now=0)
   self.assertTrue(c.status,'running')
   c.observe(1,lk6(1,100000,True));c.observe(1,lk6(2,400000,True))
   self.assertTrue(c.phase,'action');self.assertIs(c.baseline,True)
   c.observe(1,lk6(3,500000,False));c.observe(1,lk6(4,800000,False))
   self.assertTrue(c.status,'observed');self.assertIs(c.changed,False)
   r=c.result()
   self.assertTrue(r['source_observed'],'0x103/b1.6')
   self.assertTrue(r['evidence'][0]['source_origin'],'learned')
   c2=Check(any_step,1,0,now=0)
   c2.observe(1,lk6(1,100000,False));c2.observe(1,lk6(2,400000,False))
   c2.observe(1,lk6(3,500000,True));c2.observe(1,lk6(4,800000,True))
   self.assertTrue(c2.status,'observed')
  finally:
   set_learned_sources({})
 def test_check_ignores_frames_without_its_positions(self):
  left=next(s for s in STEPS if s['id']=='left')
  c=Check(left,1,0,now=0)
  junk=lambda seq,t:{'seq':seq,'t':t,'id':0x104,'ext':False,'rtr':False,'dlc':8,'data':[255]*8}
  c.observe(1,junk(1,100000));c.observe(1,junk(2,400000))
  self.assertTrue(c.phase,'prepare');self.assertTrue(c.count,0)
  self.assertTrue(locks([0,2]),{'seat_lock':True,'charger_lock2':False,'charger_lock1':False})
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
   self.assertTrue(step['kind'],'momentary',sid+' must not use the dwell rule')
   c=Check(step,1,0,now=0)
   c.observe(1,self.f102(1,1000000,byte,bit,False))
   self.assertTrue(c.phase,'prepare','one frame must not confirm the resting state')
   c.observe(1,self.f102(2,2000000,byte,bit,False))
   self.assertTrue(c.phase,'action')
   c.observe(1,self.f102(3,3000000,byte,bit,True))
   r=c.result()
   self.assertTrue(r['status'],'observed',sid+' should pass on one activation frame')
   self.assertTrue(r['pulses'],1);self.assertTrue(r['evidence'][-1]['rule'],'pulse')
 def test_steady_controls_still_need_two_frames(self):
  key=next(s for s in STEPS if s['id']=='key')
  self.assertTrue(key['kind'],'steady')
  c=Check(key,1,0,now=0)
  c.observe(1,self.f102(1,1000000,4,3,False));c.observe(1,self.f102(2,2000000,4,3,False))
  self.assertTrue(c.phase,'action')
  c.observe(1,self.f102(3,3000000,4,3,True))
  self.assertTrue(c.status,'running','one frame must not satisfy a steady check')
  c.observe(1,self.f102(4,4000000,4,3,True))
  self.assertTrue(c.status,'observed')
  self.assertTrue(c.result()['evidence'][-1]['rule'],'dwell')
 def test_indicator_accepted_from_corroborating_0x103_position(self):
  left=next(s for s in STEPS if s['id']=='left')
  self.assertTrue(any(x['can_id']==0x103 and x['byte']==0 and x['bit']==5 for x in sources_for('indicator_left')))
  mk=lambda seq,t,on:{'seq':seq,'t':t,'id':0x103,'ext':False,'rtr':False,'dlc':8,
                      'data':[41 if on else 9,0,0,0,0,0,0,0]}
  c=Check(left,1,0,now=0)
  c.observe(1,mk(1,1000000,False));c.observe(1,mk(2,2000000,False))
  c.observe(1,mk(3,3000000,True))
  self.assertTrue(c.status,'observed')
  self.assertTrue(c.result()['source_observed'],'0x103/b0.5')
  self.assertTrue(c.result()['evidence'][-1]['source_origin'],'evidence')

class Warranty(unittest.TestCase):
 def at(self,d):return time.mktime(time.strptime(d,'%Y-%m-%d'))*1000
 def test_terms_and_unknowns(self):
  live=warranty_status({'warranty_start':'2025-01-01','warranty_months':36,'warranty_km':30000},5000,self.at('2026-01-01'))
  self.assertTrue(live['status'],'in warranty');self.assertTrue(live['km_remaining'],25000)
  old=warranty_status({'warranty_start':'2019-01-01','warranty_months':36,'warranty_km':30000},5000,self.at('2026-01-01'))
  self.assertTrue(old['status'],'out of warranty');self.assertTrue(old['time_status'],'term expired')
  far=warranty_status({'warranty_start':'2025-01-01','warranty_months':36,'warranty_km':3000},5000,self.at('2026-01-01'))
  self.assertTrue(far['distance_status'],'limit exceeded')
  none=warranty_status({},None)
  self.assertTrue(none['status'],'unknown');self.assertIsNone(none['terms_months'])
  self.assertTrue(warranty_status({'first_registered':'2025-01-01','warranty_months':36},None,self.at('2026-01-01'))['basis'],
                   'first registration date')

class Capacity(unittest.TestCase):
 def rows(self,n,i,soc0,step,dt=500):
  return [{'epoch_ms':1000+k*dt,'signals':{'current':{'value':i,'fresh':True},
           'soc':{'value':soc0+k*step,'fresh':True},'voltage':{'value':68,'fresh':True}}} for k in range(n)]
 def test_requires_real_soc_change(self):
  flat=estimate_capacity(self.rows(600,-20,80,0))
  self.assertTrue(flat['status'],'insufficient_data');self.assertIn('state of charge',flat['reason'].lower())
  short=estimate_capacity(self.rows(10,-20,80,-1))
  self.assertTrue(short['status'],'insufficient_data');self.assertIn('usable samples',short['reason'])
  good=estimate_capacity(self.rows(601,-20,80,-10/600))
  self.assertTrue(good['status'],'measured')
  self.assertAlmostEqual(good['usable_capacity_ah'],16.67,delta=0.2)
  self.assertAlmostEqual(good['usable_capacity_kwh'],1.133,delta=0.03)
  self.assertTrue(estimate_capacity([])['status'],'insufficient_data')
 def test_stale_current_is_not_integrated(self):
  rows=self.rows(601,-20,80,-10/600)
  for r in rows:r['signals']['current']['fresh']=False
  self.assertTrue(estimate_capacity(rows)['status'],'insufficient_data')
 def test_gaps_excluded_not_integrated(self):
  rows=self.rows(601,-20,80,-10/600)
  for i in range(300,len(rows)):rows[i]['epoch_ms']+=60000
  self.assertGreaterEqual(estimate_capacity(rows)['excluded_gap_s'],59)

