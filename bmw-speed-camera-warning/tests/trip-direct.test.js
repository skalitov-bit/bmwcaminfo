'use strict';
const assert=require('assert'),Events=require('events');
const {CameraClusterOutput}=require(require('path').resolve(process.argv[2])+'/cluster-output');
const {GraphicsPerformance}=require(require('path').resolve(process.argv[2])+'/graphics-performance');
const {GraphicsStress}=require(require('path').resolve(process.argv[2])+'/graphics-stress');
let now=0,id=0;
const timers=new Map();
global.setTimeout=(fn,ms)=>{timers.set(++id,{t:now+ms,fn});return id;};
global.clearTimeout=i=>timers.delete(i);
function advance(ms){
 const t=now+ms;
 let a;
 while((a=Array.from(timers).sort((a,b)=>a[1].t-b[1].t)[0])&&a[1].t<=t){
  now=a[1].t;timers.delete(a[0]);a[1].fn();
 }
 now=t;
}
class Wire extends Events{
 constructor(){super();this.cmd=[];}
 write(m){this.cmd.push(m[4]===74?JSON.parse(m.slice(5)):{op:'pixels',size:m.length});return true;}
 destroy(){this.emit('close');}
}
require('net').connect=()=>new Wire();
const open=(opts={},preload=1)=>{
 const o=new CameraClusterOutput(Object.assign({mode:'both',kombiTarget:'panel',now:()=>now},opts));
 const cr=o.cr;cr.deferUpload=f=>f();cr.sock.emit('connect');
 cr._event({ev:'hello',backend:'id7',preload,values:1,targets:'map:1088x480,panel:1920x720,hud:800x480'});
 return o;
};
const warning=i=>({camera:{id:i,mapcamTypeCode:1,limit:110,controlMask:13},distanceM:300,speedKmh:90,type:'camera',phase:'point'});
function drive(o,count){
 for(let i=0;i<count;i++){
  o.updateDistance(300-2.5*i,false,{sampledAt:now,ageMs:510,validMs:400,closingMps:25});
  advance(100);
 }
}
const direct={hud:'direct',kombi:'direct'},legacy={hud:'legacy',kombi:'legacy'};
const out=open(),cr=out.cr,w=cr.sock;
assert.deepStrictEqual(out.metreModes,direct);
const first=w.cmd.findIndex(m=>m.op==='pixels'),load=w.cmd.findIndex(m=>m.preload===1&&m.ref===out.layers.hud);
assert(load>=0&&load<first);
assert(!w.cmd.some(m=>m.prewarm||m.visible===1));
const cold=cr.flow.bytes,refs=Object.assign({},out.layers);
assert(out.setMetreModes(legacy));assert(out.setMetreModes(direct));
assert.equal(cr.flow.bytes,cold);assert.deepStrictEqual(out.layers,refs);
const perf=new GraphicsPerformance(null,()=>now);perf.cluster=out;
out.show(warning(0));drive(out,5);out.clear();assert(!perf.report().tripMetres);
out.show(warning(1),now,true);
cr.emit('layer',out.layers.hud,'shown');cr.emit('layer',out.layers.map,'shown');
drive(out,30);out.clear();
let trip=perf.report().tripMetres;
assert.equal(trip.movingMs,3000);assert.equal(trip.alerts,1);
for(const r of [trip.hud,trip.kombi]){
 assert.equal(r.mode,'direct');assert(r.commandHz>=29&&r.commandHz<=31);assert(r.maxGapMs<=34);
 assert(r.changes>=72&&r.changes<=76);assert.equal(r.maxStepM,1);assert.equal(r.maxShownMs,0);
}
console.log('PASS drive',JSON.stringify(trip));
advance(30000);
out.show(warning(2),now,true);drive(out,10);
out.updateDistance(275,false,{sampledAt:now,validMs:0,closingMps:0});advance(20000);
drive(out,10);
out.updateDistance(275,true,{sampledAt:now,validMs:0,closingMps:0,estimated:true});advance(15000);
out.clear();trip=perf.report().tripMetres;
assert.equal(trip.holds,2);assert.equal(trip.estimated,1);
assert.equal(trip.movingMs,5000);assert(trip.hud.maxGapMs<100);assert.equal(trip.maxGpsAgeMs,510);
out.show(warning(3),now,true);
drive(out,4);cr.blocked=true;advance(520);cr.blocked=false;out.timing.drain(520);
drive(out,11);out.clear();trip=perf.report().tripMetres;
assert(trip.expired&&trip.inputGapMs>=600&&trip.hud.blocked&&trip.kombi.blocked);
assert.equal(trip.maxDrainMs,520);
assert(trip.hud.maxGapMs>=500&&trip.kombi.maxGapMs>=500);
const cv=new (require(require('path').resolve(process.argv[2])+'/kit/record').Recorder)(1600,520);
let tick;
const stress=perf.stress=new GraphicsStress({perf,output:out,safe:()=>true,busy:()=>false,visible:()=>true,
 now:()=>now,every:fn=>(tick=fn),cancel:()=>{tick=null;},refresh(){if(stress.running){cv.reset();stress.paint(cv,842,60,720,276);}}});
perf.display={};stress.start('cold');
for(let i=1;i<=300;i++){advance(100);tick();}
assert.equal(stress.report.status,'complete');assert.equal(stress.report.alerts,10);
assert(stress.report.digits.hud.commandHz>29);assert.deepStrictEqual(perf.report().tripMetres,trip);
const full=perf.report();assert(full.tripMetres&&full.stress.digits.hud.commandHz>29);
assert(Buffer.byteLength(JSON.stringify(full))<=4096);
stress.report.extra='z'.repeat(8000);
out.timing.session.hud.reason='x'.repeat(100);
const packed=perf.report();assert.deepStrictEqual(packed.tripMetres,trip);
assert(packed.stress.digits.kombi.commandHz>29);
assert(Buffer.byteLength(JSON.stringify(packed))<=4096);
console.log('PASS stops, GPS loss, gaps, stress isolation, report bytes',Buffer.byteLength(JSON.stringify(full)));
out.setMetreModes({hud:'legacy',kombi:'direct'});
out.show(warning(4),now,true);drive(out,30);out.clear();
trip=perf.report().tripMetres;assert.equal(trip.alerts,1);
assert(trip.hud.commandHz<=5.1&&trip.kombi.commandHz>=29);
out.close();
for(const opts of [{mode:'hud'},{mode:'kombi'},{scene:false}]){
 const o=open(opts,0);assert(!o.cr.sock.cmd.some(m=>m.preload||m.prewarm));
 o.show(warning(5),now,true);drive(o,25);o.clear();
 const d=o.timing.trip.report();
 if(opts.scene===false)assert(d.raster&&d.hud.commands&&d.kombi.commands);
 else assert(d[opts.mode].commandHz>=29&&!d[opts.mode==='hud'?'kombi':'hud']);
 o.close();
}
console.log('PASS mixed modes, single screens, old renderer and raster fallback');

// An alert still projects smoothly while the second atlas is in flight.
const early=open();
early.show(warning(8),now,true);
early.updateDistance(300,false,{sampledAt:now,validMs:400,closingMps:25});
const before=early.cr.sock.cmd.length;
early.cr.blocked=true;advance(150);
assert.equal(early.cr.sock.cmd.length,before);
early.cr.blocked=false;early.cr.emit('writable');
const latest=early.cr.sock.cmd.slice(before).filter(m=>m.name==='u_live'||m.op==='value');
assert.equal(latest.length,2);
assert(latest.every(m=>m.v.startsWith('296 ')));
const length=early.cr.sock.cmd.length;
early.cr.emit('writable');assert.equal(early.cr.sock.cmd.length,length);
early.cr.blocked=true;advance(110);early.clear();
const ended=early.cr.sock.cmd.length;
early.cr.blocked=false;early.cr.emit('writable');advance(200);
assert.equal(early.cr.sock.cmd.length,ended);
early.close();
console.log('PASS drain sends only latest live value and no commands after clear');
