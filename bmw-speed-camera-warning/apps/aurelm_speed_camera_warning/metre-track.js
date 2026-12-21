'use strict';
// A display-only extrapolation lease. Its end key holds even if Node stalls.
// All times here are monotonic milliseconds. No vehicle/GPS state is written.
const MAX_MS=400, BLEND_MS=200, HZ=30;
const q=x=>Math.round(x*1000)/1000;
function sample(track,at,stepped){
 let t=Math.max(0,Math.min(track.ms,at-track.at));
 // Retain the last frame across non-grid-aligned updates.
 if(stepped)t=Math.floor((t+track.phase+.5)*HZ/1000)*1000/HZ-track.phase;
 return Math.max(1,track.metres-track.rate*t/1000+track.bias*Math.max(0,1-t/BLEND_MS));
}
function plan(old,fix,now){
 if(![fix.at,fix.validMs,fix.rate,fix.start,fix.metres,now].every(Number.isFinite)||now<fix.at)return null;
 const age=now-fix.at;
 const ms=Math.floor(Math.min(MAX_MS,fix.validMs)-age);
 if(!(ms>=34&&fix.rate>0&&fix.rate<=100&&fix.start>0&&fix.metres>=1))return null;
 const rate=q(fix.rate),metres=q(Math.max(1,fix.metres-rate*age/1000));
 const prev=old&&sample(old,now,false);
 const error=old?prev-metres:0;
 const jump=Math.abs(error)>=Math.min(10,Math.max(3,rate*.25));
 // Smooth a small alignment change over 200 ms. Limit the correction
 // toward a more distant point so the counter never runs backwards.
 const bias=jump?0:q(Math.max(-rate*.2,error));
 if(old&&now>=old.at&&now-old.at<175&&old.at+old.ms-now>=150&&
    old.at+old.ms<=now+ms+1&&Math.abs(rate-old.rate)<.1&&
    Math.abs(error)<.35&&old.start===fix.start)return old;
 const phase=old&&!jump&&now-old.at<=old.ms?q(((now-old.at+old.phase)*HZ%1000)/HZ):0;
 return {at:now,ms,metres,rate,bias,phase,start:fix.start,jump};
}
// Count changes of the rounded number on the submitted timeline. This is
// not scan-out telemetry: the service reports layer states, not video frames.
class Cadence{
 constructor(){this.rows={};this.commands={};}
 skipped(item){
  const r=this.commands[item.kind];if(r)r.skipped++;
 }
 command(item,now){
  if(item.kind==='plate')return;
  const r=this.commands[item.kind]||(this.commands[item.kind]={count:0,maxGap:0,skipped:0});
  if(r.at!=null)r.maxGap=Math.max(r.maxGap,now-r.at);
  r.at=now;r.count++;
 }
 resetGap(item){
  if(this.commands[item.kind])this.commands[item.kind].at=null;
 }
 record(item,now,next){
  if(item.kind==='plate')return;
  const old=item.track;
  if(!old&&!next)return;
  const row=this.rows[item.kind]||(this.rows[item.kind]={ms:0,changes:0,tracks:0,maxGapMs:0,expired:0,jumps:0});
  if(old){
   const elapsed=Math.max(0,now-old.at);
   row.ms+=elapsed;
   if(elapsed>old.ms+1)row.expired++;
   // Bounded by the lease even when the event loop was suspended.
   for(let i=1;i<=13;i++){
    const t=i*1000/HZ-old.phase;
    if(t>Math.min(elapsed,old.ms)+.5)break;
    const value=Math.round(sample(old,old.at+t,true));
    if(item.reading===value)continue;
    row.changes++;item.reading=value;
    row.maxGapMs=Math.max(row.maxGapMs,Math.round(old.at+t-item.changedAt));
    item.changedAt=old.at+t;
   }
   row.maxGapMs=Math.max(row.maxGapMs,Math.round(now-item.changedAt));
  }
  if(next){
   row.tracks++;
   if(next.jump)row.jumps++;
   if(!old||next.jump){
    item.reading=Math.round(sample(next,now,true));item.changedAt=now;
   }
  }
 }
 report(spanMs){
  const result={targetHz:HZ,displayHz:null};
  for(const key of Object.keys(this.rows)){
   const r=this.rows[key];
   result[key]={tracks:r.tracks,submittedHz:r.ms?q(r.tracks*1000/r.ms):null,modelHz:r.ms?q(r.changes*1000/r.ms):null,maxGapMs:r.maxGapMs,expired:r.expired,jumps:r.jumps};
   const sent=this.commands[key];
   // For a parking run, include blocked intervals even after motion expired.
   const duration=spanMs||r.ms;
   if(sent)Object.assign(result[key],{commandHz:duration?q(sent.count*1000/duration):null,
    commandGapMs:Math.round(sent.maxGap),skipped:sent.skipped});
  }
  return result;
 }
}
module.exports={plan,sample,Cadence,MAX_MS,BLEND_MS,HZ};
