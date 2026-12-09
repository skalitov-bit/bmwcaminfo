'use strict';
const {pointHit,inHours}=require('./mapcam-warnings');
const {isSpeeding}=require('./notification-rules');
const {point}=require('./approach-trajectory');
const {interpolate}=require('./road-prediction');

// The line previews the nearest eligible point, even outside the audio range.
// Voice priority and the post-passage rear banner do not extend the line.
function forecastLine(fix,road,track,cameras,options,states,local){
 if(!road&&!track)return null;
 const hour=new Date(fix.timeMs).getHours();
 let target=null,limit=4200;
 for(const c of cameras){
  if(c.warningEnabled===false||options.hours&&!inHours(c.mapcamHours,hour))continue;
  const width=Number.isFinite(c.mapcamAngleDeg)?c.mapcamAngleDeg:60;
  const state=states[c.id];
  if(state&&state.phase==='rear')continue;
  let hit;
  if(c.source==='local-user'){
   hit=local.preview(c,fix,4200);
   if(hit&&road)hit=road.hit(c,70);
  }else hit=pointHit(c,fix,track?track.heading:fix.headingDeg,width,4200,4200,track,road);
  if(hit&&hit.distanceM>0&&hit.distanceM<=limit){
   target=c;limit=hit.distanceM;
  }
 }
 const state=target&&states[target.id];
 const speeding=target&&(state?state.speeding:isSpeeding(target,fix.speedKmh,options,false,false));
 const color=target?(speeding?'#ff2537':'#ffce24'):'#23df83';
 const points=[fix];
 if(road){
  for(const s of road.segments){
   if(s.start>=limit)break;
   points.push(s.start+s.length<=limit?s.b:interpolate(s.a,s.b,(limit-s.start)/s.length));
  }
 }else{
  const end=Math.min(limit,track.curvature?track.horizonM:target?limit:track.lengthM*2);
  const steps=track.curvature?32:1;
  for(let i=1;i<=steps;i++)points.push(point(track,end*i/steps,0));
 }
 return {points,color,matched:!!road,timeMs:fix.timeMs,target:target&&target.id};
}
function drawLine(line,project,clip,stroke,pose){
 // Trim the already travelled portion at the fixed arrow. Keep later bends
 // even when a hairpin turns back behind the car.
 let a=project(pose||line.points[0]),trim=!!pose;
 for(let i=1;i<line.points.length;i++){
  const b=project(line.points[i]);
  if(trim&&b[1]>=a[1]&&Math.hypot(b[0]-a[0],b[1]-a[1])<120)continue;
  trim=false;
  const visible=clip(a,b);
  if(visible)stroke(visible[0],visible[1],5,line.color);
  a=b;
 }
}
module.exports={forecastLine,drawLine};
