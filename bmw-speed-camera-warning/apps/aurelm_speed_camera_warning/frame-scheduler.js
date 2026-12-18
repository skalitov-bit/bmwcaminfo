'use strict';
const {MAP_MS}=require('./graphics-performance');
// One in-flight render, one replaceable deadline. Only motion self-schedules.
// The regular MAIN loop still drives the radar, GPS recovery and idle refresh.
class FrameScheduler{
 constructor(o){
  this.o=o;this.perf=o.performance;this.now=this.perf.now;
  this.delay=o.delay||setTimeout;this.cancel=o.cancel||clearTimeout;
  this.last=-Infinity;this.timer=null;this.inputAt=null;this.queued=false;this.running=false;
 }
 interact(action){
  const parent=this.interaction;
  this.interaction=parent==null?this.now():parent;
  try{return action();}finally{this.interaction=parent;}
 }
 input(){this.interact(()=>this.request());}
 immediate(){
  if(!this.o.visible())return;
  this.urgent=true;
  this.request();
 }
 pause(){
  if(this.timer!=null)this.cancel(this.timer);
  this.timer=null;this.inputAt=null;this.urgent=false;this.queued=false;this.last=-Infinity;this.retryAt=0;this.perf.pause();
 }
 request(){
  if(!this.o.visible())return;
  if(this.interaction!=null){
   this.urgent=true;
   if(this.inputAt==null)this.inputAt=this.interaction;
  }
  if(this.queued)this.perf.counts.merged++;
  this.queued=true;
  this.schedule();
 }
 schedule(){
  if(this.running||!this.queued)return;
  const now=this.now(),gpu=this.o.mode()==='GPU',moving=this.o.moving();
  const interval=moving&&gpu?MAP_MS:(moving||this.o.animated())?(gpu?100:250):500;
  const due=this.urgent?now:Math.max(now,this.last+interval,this.retryAt||0);
  if(this.timer!=null){
   if(this.due<=due)return;
   this.cancel(this.timer);
  }
  this.due=due;
  this.timer=this.delay(()=>this.run(),Math.max(0,Math.ceil(due-now)));
 }
 async run(){
  this.timer=null;
  if(!this.o.visible()){this.pause();return;}
  const mode=this.o.mode(),moving=this.o.moving(),now=this.now();
  // Do not pile up animated frames while the compositor is busy. Keep a
  // bounded retry for lost TICKs so normal recovery and PNG takeover still run.
  const sent=this.perf.sentAt!=null?this.perf.lastWrite:null;
  if(moving&&mode==='GPU'&&!this.urgent&&sent!=null&&now-sent<200){
   this.perf.counts.throttled++;
   this.retryAt=Math.min(now+MAP_MS,sent+200);this.schedule();return;
  }
  const start=this.perf.begin(mode,moving,this.o.view(),now-this.due,this.inputAt);
  this.queued=false;this.inputAt=null;this.urgent=false;this.running=true;this.retryAt=0;
  let error;
  try{await this.o.render();}catch(e){error=e;}
  this.running=false;
  const elapsed=this.perf.end(start,mode,moving,error);
  if(error)this.o.warn('UI_RENDER_FAILED '+String(error.stack||error));
  if(elapsed>250)this.o.warn('UI_RENDER_SLOW ms='+Math.round(elapsed)+' view='+this.o.view());
  if(!this.o.visible()){this.pause();return;}
  // Keep the 40 ms cadence across small timer wake-up delays. After a stall
  // start a new cadence rather than attempting to replay missed frames.
  this.last=!moving?this.now():mode==='GPU'&&start-this.due<=16?this.due:start;
  if(this.o.moving())this.queued=true;
  else this.perf.prevMoving=null;
  this.schedule();
 }
}
module.exports={FrameScheduler};
