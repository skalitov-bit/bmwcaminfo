'use strict';
const {monotonicMs}=require('./ring-pulse');
const MAP_MS=40,WINDOW=250;
const round=n=>Math.round(n*100)/100;
class Samples{
 constructor(){this.values=[];this.count=0;}
 add(n){if(Number.isFinite(n)&&n>=0)this.values[this.count++%WINDOW]=n;}
 read(){
  const v=this.values.slice().sort((a,b)=>a-b),n=v.length;
  if(!n)return null;
  return {n,avg:round(v.reduce((a,b)=>a+b,0)/n),p95:round(v[Math.ceil(n*.95)-1]),max:round(v[n-1])};
 }
}
class GraphicsPerformance{
 constructor(display,now=monotonicMs){
  this.display=display;this.now=now;this.start=now();this.metrics={};
  for(const key of ['movingIntervalMs','movingRenderMs','renderMs','queueDelayMs','inputToRenderMs','sendToNextTickMs','roadMs','cameraMs','frameBytes'])this.metrics[key]=new Samples();
  this.counts={gpu:0,png:0,errors:0,slow250:0,moving:0,overBudget:0,merged:0,throttled:0,
   sent:0,backpressure:0,overlapping:0,disconnects:0,fallbacks:0,roadHits:0,cameraHits:0};
  this.watch();
 }
 watch(){
  const g=this.display&&this.display.gpu;
  if(this.g===g)return;
  if(this.g&&this.events)for(const e of Object.keys(this.events))this.g.removeListener(e,this.events[e]);
  this.g=g;this.resetLink();
  if(!g||!g.on||!g.removeListener)return;
  this.events={
   frameSent:(bytes,accepted)=>{
    this.lastWrite=this.now();this.counts.sent++;this.metrics.frameBytes.add(bytes);
    if(!accepted)this.counts.backpressure++;
    if(this.sentAt!=null)this.counts.overlapping++;
    else this.sentAt=this.lastWrite;
   },
   // TICK can also follow SHOW/PLACE. This is a response interval, not GPU execution time.
   tick:()=>{if(this.sentAt!=null){this.metrics.sendToNextTickMs.add(this.now()-this.sentAt);this.sentAt=null;}},
   stats:s=>{
    this.stats={fps:s.fps,avgUs:s.avgUs,maxUs:s.maxUs};this.statsAt=this.now();
    if(this.prevMoving!=null&&this.statsAt-this.prevMoving<250){
     this.movingStats=this.stats;this.movingStatsAt=this.statsAt;
    }
   },
   close:()=>{this.counts.disconnects++;this.resetLink();},
   ready:()=>this.resetLink()
  };
  for(const e of Object.keys(this.events))g.on(e,this.events[e]);
 }
 resetLink(){this.sentAt=null;this.stats=null;this.prevMoving=null;}
 pause(){this.prevMoving=null;this.mode=null;this.sentAt=null;}
 begin(mode,moving,view,late,input){
  const at=this.now();this.watch();
  if(this.mode==='GPU'&&mode==='PNG')this.counts.fallbacks++;
  this.mode=mode;this.view=view;this.metrics.queueDelayMs.add(Math.max(0,late));
  if(input!=null)this.metrics.inputToRenderMs.add(at-input);
  if(moving&&mode==='GPU'){
   if(this.prevMoving!=null)this.metrics.movingIntervalMs.add(at-this.prevMoving);
   this.prevMoving=at;this.lastMoving=at;this.counts.moving++;
  }else this.prevMoving=null;
  return at;
 }
 end(at,mode,moving,error){
  const elapsed=this.now()-at;
  if(error)this.counts.errors++;
  else this.counts[mode==='GPU'?'gpu':'png']++;
  this.metrics.renderMs.add(elapsed);
  if(elapsed>250)this.counts.slow250++;
  if(moving&&mode==='GPU'){
   this.metrics.movingRenderMs.add(elapsed);
   if(elapsed>MAP_MS)this.counts.overBudget++;
  }
  return elapsed;
 }
 report(){
  const now=this.now(),d=this.display,info=d&&d.renderDiagnostics?d.renderDiagnostics():{};
  const metrics={};for(const k of Object.keys(this.metrics))metrics[k]=this.metrics[k].read();
  const interval=metrics.movingIntervalMs;
  return {schema:1,uptimeMs:Math.round(now-this.start),windowSamples:WINDOW,view:this.view||null,
   mode:info.mode==='HMI'?'PNG':info.mode||this.mode||null,reason:info.reason||null,
   ackAgeMs:info.ackAgeMs==null?null:info.ackAgeMs,recoveryAttempts:info.recoveryAttempts||0,
   renderer:this.stats?Object.assign({ageMs:Math.round(now-this.statsAt)},this.stats):null,
   movingRenderer:this.movingStats?Object.assign({ageMs:Math.round(now-this.movingStatsAt)},this.movingStats):null,
   pendingMs:this.sentAt==null?null:round(now-this.sentAt),movingTargetFps:1000/MAP_MS,
   lastMovingAgeMs:this.lastMoving==null?null:Math.round(now-this.lastMoving),
   movingAppFps:interval&&interval.avg>0?round(1000/interval.avg):null,
   counts:Object.assign({},this.counts),metrics};
 }
}
module.exports={GraphicsPerformance,MAP_MS};
