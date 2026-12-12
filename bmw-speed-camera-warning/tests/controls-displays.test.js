'use strict';
// Supply the staged app directory containing the pinned kit.
const path=require('path'),assert=require('assert');
const root=path.resolve(process.argv[2]||path.join(__dirname,'../apps/aurelm_speed_camera_warning'));
const load=name=>require(path.join(root,name));
const {Canvas}=load('kit/canvas'),{Recorder,play,atlasList}=load('kit/record');
const {drawCentralAlert}=load('central-alert'),{CameraClusterOutput}=load('cluster-output');
const {RadarWidget}=load('radar-widget'),controls=load('control-intro');
const camera={id:'both',mapcamTypeCode:1,controlMask:13,limit:60,camera_model:'СТРЕЛКА'};
function widget(big){
 const frames=[],labels={};
 const transport={ready:true,instances:()=>[{visible:true,spawnId:1,big}],
  set:(_,n,s)=>{labels[n]=s;},image:(_,cv)=>frames.push(cv)};
 return {frames,labels,transport,radar:new RadarWidget(transport)};
}
function mainImage(event,now,gpu=true){
 const cv=gpu?new Recorder(850,102):new Canvas(850,102);
 drawCentralAlert(cv,event,80,{x:0,y:0,w:850},now);
 return gpu?play(cv.words(),new Canvas(850,102)):cv;
}
module.exports={widget,mainImage,camera,Canvas,CameraClusterOutput,load};
if(require.main===module){
 let clock=5000;
 const output=new CameraClusterOutput({mode:'off',now:()=>clock});
 const e={camera,distanceM:300,speedKmh:60,type:'camera'};
 const map=widget(true),radar=widget(true),small=widget(false);
 let reads=0;
 const state=()=>{reads++;return {position:null,track:[],cameras:[],store:{}};};
 const latest=w=>w.frames[w.frames.length-1];
 const same=(a,b)=>Buffer.from(a.d).equals(Buffer.from(b.d));
 const update=ms=>{
  clock=5000+ms;
  for(const w of [map,radar,small])w.radar.update(output,true,60,w===map?state:null);
 };
 output.show(e);
 assert.equal(output.current.controlStartedAt,clock);
 update(0);
 const m0=latest(map),r0=latest(radar);
 assert(m0&&r0);assert.equal(small.labels.TextRecordings,'300 m');assert.equal(small.frames.length,0);
 const hold=mainImage(output.current,clock);
 assert(hold.d.some(v=>v));
 const count=atlasList.length;
 update(600);assert.equal(map.frames.length,1);assert.equal(radar.frames.length,1);
 output.show(e);assert.equal(output.current.controlStartedAt,5000);
 for(const ms of [1100,1200,1350,1500,1650,1800]){
  update(ms);
  assert(!same(m0,latest(map))&&!same(r0,latest(radar)),'Stationary distance still animates');
  const frozen=Object.assign({},output.current,{controlStartedAt:clock});
  assert(!same(mainImage(frozen,clock),mainImage(output.current,clock)),'Compare with identical gradient phase');
  const png=mainImage(output.current,clock,false);
  assert(png.d.some(v=>v));
 }
 assert.equal(atlasList.length,count,'No per-frame atlas registrations');
 assert(reads<map.frames.length,'Badge animation reuses the map');
 update(1900);
 const settled=[latest(map),latest(radar)];
 const staticEvent=Object.assign({},output.current,{controlStartedAt:null});
 for(const gpu of [false,true]){
  assert(same(mainImage(output.current,clock,gpu),mainImage(staticEvent,clock,gpu)));
  assert(!same(mainImage(Object.assign({},e,{controlStartedAt:clock}),clock,gpu),mainImage(staticEvent,clock,gpu)));
 }
 output.show(e);update(2400);
 assert(!controls.sample(output.current,clock));
 for(const [index,w] of [map,radar].entries()){
  const fresh=widget(true);
  fresh.radar.update(output,true,60,index===0?state:null);
  assert(same(settled[index],latest(fresh))&&same(settled[index],latest(w)),'Settled frame equals fresh draw');
 }
 output.updateDistance(247,false);update(2450);
 assert(!same(settled[0],latest(map))&&!same(settled[1],latest(radar)),'Both widgets update live metres');
 for(let bits=1;bits<=7;bits++){
  const test=Object.assign({},e,{camera:{id:'types'+bits,mapcamTypeCode:13,controlMask:(bits&1)|((bits&6)<<1)},controlStartedAt:0});
  const first=mainImage(test,0),last=mainImage(test,2400);
  assert(!same(first,last),'Every control combination has a distinct opening and settled frame');
 }
 output.show(Object.assign({},e,{camera:Object.assign({},camera,{id:'next'})}));
 update(2500);assert(same(m0,latest(map))&&same(r0,latest(radar)));
 output.clear();update(2600);assert(!same(latest(map),m0)&&!same(latest(radar),r0));
 for(const code of [20,22,102]){
  output.show({camera:{mapcamTypeCode:code,id:'test'+code,controlMask:13},distanceM:200});
  assert.equal(controls.sample(output.current,clock),null);
  mainImage(output.current,clock);mainImage(output.current,clock,false);
 }
 output.close();
 console.log('PASS central GPU/PNG, map and radar animation, off mode, stationary distance, unchanged text widget, clear, cache and restart');
}
