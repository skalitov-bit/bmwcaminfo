'use strict';
const assert=require('assert'),{MapMotion}=require('../apps/aurelm_speed_camera_warning/map-motion');
const {diff,distance}=require('../apps/aurelm_speed_camera_warning/gps-geometry');
const {project,frameProjector}=require('../apps/aurelm_speed_camera_warning/map-projection');
const m=new MapMotion(),f=(timeMs,y,h,s)=>Object.freeze({timeMs,lat:55+y/111320,lon:37,accuracyM:5,speedKmh:s,headingDeg:h});
const v={valid:true,speedKmh:36},a=f(0,0,359,36);
m.observe(a,359,v,0,0);
const points=Array.from({length:11},(_,i)=>m.sample(v,i*100));
for(let i=1;i<=10;i++)assert(Math.abs(distance(points[i],points[i-1])-1)<.01);
const b=f(1000,12,1,36);m.observe(b,1,v,1000,1000);
assert(distance(m.sample(v,1000),points[10])<1e-5);
assert(diff(m.sample(v,1200).heading,0)<.0001);
assert(Math.abs(distance(m.sample(v,1400),b)-4)<.02);
assert(Math.abs(distance(m.sample(v,2800),b)-12)<.02);
assert(!m.active(2800));
const c=f(3000,25,1,0);m.observe(c,1,null,3000,3000);
assert(!m.active(3500));const stopped=m.sample(null,3500);
m.observe(f(4000,28,1,0),1,null,4000,4000);assert(distance(stopped,m.sample(null,4400))<.001);
m.observe(null,0,null,5000,5000);assert(!m.sample(null,5000));
m.observe(f(6000,100,1,36),1,null,6000,6000);
assert(Math.abs(distance(m.sample({valid:true,speedKmh:200},7000),f(6000,100,1,36))-10)<.02);
const area={x:266,y:74,w:850,h:398};
for(const h of [0,33,90,189,359]){
 const xy=frameProjector(a,.3625,area,h,true);
 assert.deepStrictEqual(xy(a.lat,a.lon),[691,424]);
 const p=xy(55.01,37.01),q=project(55.01,37.01,a,.3625,area,h,true);
 assert(Math.hypot(p[0]-q[0],p[1]-q[1])<1e-8);
}
console.log('PASS display-only map motion, 10 Hz, 359/1, correction, cap, stop, loss, source disagreement, projection');
