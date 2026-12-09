'use strict';
const {distance,diff}=require('./gps-geometry');
const {usable}=require('./gps-quality');
const DEG=Math.PI/180,BLEND_MS=400,MAX_MS=1200;
const clamp=t=>Math.max(0,Math.min(1,t));
function speed(f,v){
 return v&&v.valid&&Number.isFinite(v.speedKmh)&&v.speedKmh>=0&&Math.abs(v.speedKmh-f.speedKmh)<=Math.max(10,.2*f.speedKmh)?v.speedKmh:f.speedKmh;
}
// A display pose has no timestamp or validity fields and is never a GPS fix.
class MapMotion{
 reset(){this.anchor=null;}
 observe(f,heading,v,now,wall){
  if(!usable(f,wall)){this.reset();return;}
  const a=this.anchor;
  if(a&&f.timeMs<=a.timeMs)return;
  const moving=f.speedKmh>=3;
  const continuous=a&&now>=a.at&&now-a.last<=2000&&f.timeMs-a.timeMs<=2000&&
   f.positionSource===a.fix.positionSource&&diff(heading,a.heading)<100;
  let previous=continuous?this.sample(v,now):null;
  if(previous&&distance(previous,f)>Math.max(35,f.speedKmh/3.6*.8))previous=null;
  // Suppress normal position scatter while stopped, but allow a corrected fix.
  if(!moving&&a&&!a.moving&&previous&&distance(previous,f)<12){
   a.timeMs=f.timeMs;a.last=now;return;
  }
  const h=heading*DEG;
  this.anchor={fix:f,timeMs:f.timeMs,last:now,at:now,tick:now,heading,moving,previous,
   speed:moving?speed(f,v):0,travel:0,north:Math.cos(h)/111320,
   east:Math.sin(h)/(111320*Math.max(.01,Math.cos(f.lat*DEG)))};
 }
 active(now){
  const a=this.anchor;
  return !!a&&now-a.at<(a.moving?MAX_MS:a.previous?BLEND_MS:0);
 }
 sample(v,now){
  const a=this.anchor;if(!a)return null;
  const t=Math.max(a.tick,Math.min(now,a.at+MAX_MS)),s=a.moving?speed(a.fix,v):0;
  a.travel+=(a.speed+s)*(t-a.tick)/7200;a.tick=t;a.speed=s;
  const p=a.previous,u=clamp((now-a.at)/BLEND_MS),w=p?1-u*u*(3-2*u):0;
  return {lat:a.fix.lat+a.travel*a.north+(w?(p.lat-a.fix.lat)*w:0),
   lon:a.fix.lon+a.travel*a.east+(w?(p.lon-a.fix.lon)*w:0),
   heading:(a.heading+(w?((p.heading-a.heading+540)%360-180)*w:0)+360)%360};
 }
}
module.exports={MapMotion};
