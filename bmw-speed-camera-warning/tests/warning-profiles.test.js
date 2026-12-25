'use strict';
const assert=require('assert'),path=require('path');
const app=path.resolve(process.argv[2]||path.join(__dirname,'../apps/aurelm_speed_camera_warning'));
const {warningRange}=require(app+'/notification-rules');
const {typeOf,TYPES}=require(app+'/notification-types');
const {MapcamWarnings}=require(app+'/mapcam-warnings');
const {NotificationSession,selectRadar}=require(app+'/notification-session');
const {AudioDiagnostics}=require(app+'/audio-diagnostics');
const auto={dynamicDistance:true,repeat200:true,voice:'always',bannerEnabled:()=>true,voiceEnabled:()=>true};
const make=(code,e)=>({id:(e?'e':'m')+code,lat:55,lon:37,typeNamespace:e?'estrelka':'mapcam',
 typeCode:code,mapcamTypeCode:e?null:code,warningEnabled:true,warningProfile:'hybrid-v1',mapcamWarningDistanceM:0});
const cases=[
 [1,300,1500,30],[2,300,1500,30],[4,400,1500,30],[5,300,900,20],[6,300,900,20],
 [7,300,900,20],[3,150,500,15],[8,100,400,12],[9,150,400,15],[22,100,350,12],
 [102,60,200,7],[20,300,1000,25],[11,150,500,15],[16,100,300,10],[13,200,700,20],
 [15,300,1000,25],[999,200,700,20],[155,150,500,15,true],[206,300,1000,25,true],
 [68,100,400,12,true],[199,300,900,20,true],[200,60,200,7,true],[210,300,1000,25,true],
 [211,300,1000,25,true],[227,400,1500,30,true]
];
const types=new Set();
for(const [code,min,max,sec,e] of cases){
 const c=make(code,e);types.add(typeOf(c));
 for(const kmh of [0,30,40,60,80,90,110,130,200,350]){
  assert.equal(warningRange(c,auto,kmh),Math.min(max,Math.max(min,Math.round(kmh*sec/3.6))),c.id);
  for(const manual of [500,700,1000,2000])assert.equal(warningRange(c,{dynamicDistance:true,distanceM:manual},kmh),manual);
 }
 assert.equal(warningRange(c,{},20),warningRange(c,{},180));
 assert(warningRange(c,{},20)>=min&&warningRange(c,{},20)<=max);
 c.mapcamWarningDistanceM=1800;assert.equal(warningRange(c,auto,50),max);
 assert.equal(warningRange(c,{},140),1800);
 c.mapcamWarningDistanceM=max-10;assert.equal(warningRange(c,auto,20),max-10);
}
assert.deepStrictEqual(Array.from(types).sort(),TYPES.map(t=>t.id).sort());
const bump=make(200,true),mobile=make(199,true),light=make(3),other=make(6);
const fix={lat:55-100/111320,lon:37,speedKmh:60,headingDeg:0,accuracyM:5,timeMs:Date.now()};
assert.equal(warningRange(bump,{},130),100);assert.equal(warningRange(mobile,{},130),500);
const preview=selectRadar(null,[Object.assign({},mobile,{lat:55+3950/111320})],fix,0,null);
assert(preview&&!preview.active&&preview.distanceM>4000);
const state=(camera,distanceM,speeding)=>({camera,distanceM,speeding,phase:'point',closingSpeedKmh:fix.speedKmh,
 calculatedRangeM:warningRange(camera,auto,fix.speedKmh),warningRangeM:warningRange(camera,auto,fix.speedKmh)});
const flush=async()=>{for(let j=0;j<10;j++)await Promise.resolve();};
async function run(){
 let now=fix.timeMs;const calls=[],o=Object.assign({},auto);
 const session=new NotificationSession({cameraResult:async(stage,ok,c)=>{
  assert(ok());calls.push(c.id+':'+stage);return {ok:true};
 }},()=>o,()=>now);
 async function step(expected,states){
  now+=1000;fix.timeMs=now;
  const live={};states.forEach(s=>{live[s.camera.id]=s;});
  session.update(live,fix,0);await flush();
  for(const out of [session.current,session.visualCurrent,session.audioCurrent])assert.equal(out.camera.id,expected.id);
 }
 await step(mobile,[state(mobile,320)]);
 await step(bump,[state(mobile,280),state(bump,105)]);
 await step(bump,[state(mobile,270),state(bump,119)]);
 const snap=session.diagnostics();
 assert.equal(snap.banner.reason,'hold_margin');assert.equal(snap.banner.databaseM,0);
 assert.equal(snap.banner.calculatedM,117);assert(snap.recent.some(e=>e.reason==='imminent'));
 now+=7000;await step(mobile,[state(mobile,160)]);
 assert.deepStrictEqual(calls,['e199:1','e200:1']);
 await step(light,[state(mobile,150),state(light,65)]);
 await step(mobile,[state(mobile,140,true),state(light,55)]);
 assert.equal(session.diagnostics().banner.reason,'active_excess');
 session.clear();calls.length=0;
 o.distanceM=500;o.dynamicDistance=false;
 await step(bump,[state(bump,480)]);now+=20000;await step(bump,[state(bump,190)]);
 assert.deepStrictEqual(calls,['e200:1']);
 session.clear();Object.assign(o,auto,{distanceM:0});
 await step(other,[state(other,295),state(mobile,300)]);
 for(let i=0;i<50;i++)await step(other,[state(other,296+i%2*8),state(mobile,300-i%2*6)]);
 assert(session.recent.length<=6);
 const gps={schema:1,capturedAt:new Date().toISOString(),decision:{ok:true},history:Array(20).fill('x'.repeat(1000))};
 const report=session.withDiagnostics(gps);
 const payload=AudioDiagnostics.prototype.reportPayload.call({o:{graphicsReport:()=>({schema:1})}},
  {action:'audio-report-share-start',gps:report});
 assert(payload.gps.warningDecisions.banner.type==='mobile_speed');
 assert.equal(payload.gps.warningDecisions.mode,'auto');
 assert(Buffer.byteLength(JSON.stringify(payload.gps))<=24576);
 assert(Buffer.byteLength(JSON.stringify(payload))<32768);
 assert(!gps.warningDecisions&&gps.history.length===20);
 const section=Object.assign(make(4),{mapcamPath:[[55,37],[55.05,37]],averageControl:true});
 const engine=new MapcamWarnings(auto);
 for(let i=0;i<4;i++){
  now+=1000;const f=Object.assign({},fix,{lat:55+i*16/111320,timeMs:now});
  engine.update(f,[section],now);
 }
 const active=engine.states[section.id];
 assert(active&&active.phase==='section'&&active.useAverage&&active.distanceM>5000);
 console.log('PASS 22 types, manual overrides, fixed mode, 4.2km preview, priority, jitter, return, repeats, report, section');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
