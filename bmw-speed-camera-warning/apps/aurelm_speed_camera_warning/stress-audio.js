'use strict';
const {CameraVoiceAlerts}=require('./voice-alert');
const {OverspeedBeeper,approachBeep}=require('./overspeed-beeper');
const i18n=require('./i18n');

// Private clients keep the test out of the driving session's announcement
// ledger. Leave route, language, tone and mixing to the regular voice service.
class StressAudio {
 constructor(options){
  const raw=options.getVolume();
  const volume=raw==null||raw===''||!Number.isFinite(Number(raw))?40:
   Math.max(0,Math.min(100,Math.round(Number(raw)/10)*10));
  if(volume&&options.prewarm)options.prewarm();
  this.report={language:i18n.language(),volume,voiceRequests:0,voiceOk:0,skipped:0,
   beeperUpdates:0,beeperAcks:0,errors:0};
  this.voice=new CameraVoiceAlerts({net:options.net,getVolume:()=>volume});
  this.beep=new OverspeedBeeper({net:options.net,log:()=>this.error(this.beep.lastError)});
 }
 error(message){
  this.report.errors++;
  this.report.lastError=String(message||'Audio error').slice(0,72);
 }
 update(camera,state,ms){
  const r=this.report;
  if(!r.volume)return;
  if(this.camera!==camera){
   this.camera=camera;
   this.voice.cancel(); // Drop a queued phrase for the previous point.
   if(this.voice.pending)r.skipped++;
   else{
    r.voiceRequests++;
    this.voice.cameraResult(1,()=>this.camera===camera,camera).then(result=>{
     if(result.ok)r.voiceOk++;
     else if(result.skipped)r.skipped++;
     else this.error(this.voice.lastError);
    },e=>this.error(e.message));
   }
  }
  const next=approachBeep({camera,phase:state.phase,distanceM:state.distanceM},state.speedKmh,r.volume,false,'auto');
  this.counters();
  if(!next){this.beep.stop();return;}
  // Renew the 1200 ms lease without writing a socket command for every frame.
  const prev=this.beep.latest;
  if(prev&&prev.cameraId===next.cameraId&&prev.intervalMs===next.intervalMs&&ms-this.lastUpdate<500)return;
  this.lastUpdate=ms;
  r.minIntervalMs=Math.min(r.minIntervalMs||Infinity,next.intervalMs);
  r.maxIntervalMs=Math.max(r.maxIntervalMs||0,next.intervalMs);
  this.beep.update(next);
 }
 counters(){
  this.report.beeperUpdates=this.beep.sent;
  this.report.beeperAcks=this.beep.acks;
 }
 stop(){
  this.camera=null;
  this.beep.stop(true);
  this.counters();
  this.voice.cancel(true);
 }
}
module.exports={StressAudio};
