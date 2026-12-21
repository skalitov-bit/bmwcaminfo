'use strict';
// Live road warnings only. Count submitted distance commands, never claim
// physical FPS. No camera identifier, position or unbounded event history.
const round=Math.round,MAX_MS=require('./metre-track').MAX_MS;
function row(mode){
 return {mode,commands:0,changes:0,maxStepM:0,maxGapMs:0,maxChangeGapMs:0,gaps100:0,blocked:0,pressure:0,
  maxSendMs:0,maxShownMs:null,continuous:0};
}
class TripMetres{
 constructor(now){this.now=now;this.live=false;}
 begin(display,modes){
  if(display==='off')return;
  const key=display+'/'+modes.hud+'/'+modes.kombi;
  if(this.key!==key){
   this.key=key;
   this.data={alerts:0,movingMs:0,inputs:0,inputGapMs:0,expired:0,holds:0,estimated:0,
    raster:0,maxDrainMs:0,maxGpsAgeMs:0,displayHz:null};
   for(const k of ['hud','kombi'])if(display==='both'||display===k)this.data[k]=row(modes[k]);
  }
  this.data.alerts++;
  this.live=true;this.last=null;
 }
 duration(){
  return Math.max(0,Math.min(this.now(),this.until)-this.start);
 }
 // Include the tail even when transport stalls and no further command
 // arrives. Never count the idle time between alerts or GPS holds.
 tail(k,r){
  const end=this.start+this.duration();
  const gap=round(end-(this.times[k]==null?this.start:this.times[k]));
  if(gap>=100)r.gaps100++;
  r.maxGapMs=Math.max(r.maxGapMs,gap);
  r.maxChangeGapMs=Math.max(r.maxChangeGapMs,round(end-(this.changed[k]==null?this.start:this.changed[k])));
 }
 pause(){
  if(this.last==null)return;
  for(const k of ['hud','kombi'])if(this.data[k])this.tail(k,this.data[k]);
  this.data.movingMs+=this.duration();
  this.last=null;
 }
 end(){this.pause();this.live=false;}
 sample(fix,motion,raster){
  if(!this.live)return;
  const t=this.now(),d=this.data;
  if(raster)d.raster++;
  if(motion&&Number.isFinite(motion.ageMs))d.maxGpsAgeMs=Math.max(d.maxGpsAgeMs,round(motion.ageMs));
  if(!fix||!(fix.rate>0&&fix.metres>=1&&fix.validMs>=34)||!Number.isFinite(fix.at)||t<fix.at||t-fix.at+34>Math.min(MAX_MS,fix.validMs)){
   if(motion&&motion.estimated)d.estimated++;
   d.holds++;this.pause();return;
  }
  if(this.last==null){
   this.start=t;this.times={};this.values={};this.changed={};
  }else{
   d.inputGapMs=Math.max(d.inputGapMs,round(t-this.last));
   if(t>this.until+1)d.expired++;
  }
  this.last=t;this.until=fix.at+Math.min(fix.validMs,MAX_MS);d.inputs++;
 }
 command(k,t,m,raster){
  if(this.last==null||!this.live||(k!=='hud'&&k!=='kombi'))return;
  const r=this.data[k];if(!r)return;
  const v=round(m);
  if(raster&&this.values[k]===v)return;
  const gap=round(t-(this.times[k]==null?this.start:this.times[k]));
  if(gap>r.maxGapMs)r.maxGapMs=gap;
  if(gap>=100)r.gaps100++;
  if(this.values[k]!=null&&this.values[k]!==v){
   r.maxChangeGapMs=Math.max(r.maxChangeGapMs,round(t-this.changed[k]));
   r.changes++;r.maxStepM=Math.max(r.maxStepM,Math.abs(v-this.values[k]));
  }
  if(this.values[k]!==v)this.changed[k]=t;
  this.times[k]=t;this.values[k]=v;r.commands++;
 }
 skipped(k,blocked){
  if(this.live&&this.last!=null&&this.data[k])this.data[k][blocked?'blocked':'pressure']++;
 }
 latency(k,field,ms){
  if(!this.live||!this.data[k])return;
  const r=this.data[k];
  if(field==='continuous')r.continuous++;
  else r[field]=Math.max(r[field]||0,ms);
 }
 report(){
  if(!this.data)return null;
  const d=Object.assign({},this.data);
  if(this.last!=null)d.movingMs+=this.duration();
  d.movingMs=round(d.movingMs);
  for(const k of ['hud','kombi'])if(d[k]){
   const r=d[k]=Object.assign({},d[k]);
   if(this.last!=null)this.tail(k,r);
   r.changeHz=d.movingMs>=1000?round(1000*r.changes/d.movingMs*100)/100:null;
   r.commandHz=d.movingMs>=1000?round(1000*r.commands/d.movingMs*100)/100:null;
  }
  return d;
 }
}
module.exports=TripMetres;

