'use strict';
// Heading-up projection shared by roads, forecast, camera points and selection.
function project(lat,lon,center,scale,area,heading,located){
 const east=(lon-center.lon)*111320*Math.cos(center.lat*Math.PI/180),north=(lat-center.lat)*111320;
 const h=(heading||0)*Math.PI/180,right=east*Math.cos(h)-north*Math.sin(h),forward=east*Math.sin(h)+north*Math.cos(h);
 return [area.x+area.w/2+right*scale,area.y+(located?area.h-48:area.h/2)-forward*scale];
}
// Compute the rotation once per displayed frame, shared by every map layer.
function frameProjector(center,scale,area,heading,located){
 const h=heading*Math.PI/180,c=Math.cos(h),s=Math.sin(h);
 const sx=111320*Math.cos(center.lat*Math.PI/180)*scale,sy=111320*scale;
 const x=area.x+area.w/2,y=area.y+(located?area.h-48:area.h/2);
 return (lat,lon)=>{
  const east=(lon-center.lon)*sx,north=(lat-center.lat)*sy;
  return [x+east*c-north*s,y-east*s-north*c];
 };
}
class MapOrientation{
 constructor(){this.heading=0;this.time=-Infinity;}
 update(fix){
  // At rest, during loss or with unreliable coordinates keep the last heading.
  if(fix&&Number.isFinite(fix.timeMs)&&fix.timeMs>this.time&&fix.speedKmh>=8&&(require('./gps-quality').trustedPosition(fix)||fix.accuracyM>0&&fix.accuracyM<=35)&&Number.isFinite(fix.headingDeg)&&fix.headingDeg>=0&&fix.headingDeg<360){this.heading=fix.headingDeg;this.time=fix.timeMs;}
  return this.heading;
 }
}
// Display-only memory. Never send this retained position to warning engines.
class MapPosition extends MapOrientation{
 constructor(){super();this.position=null;}
 update(fix,now){
  if(!require('./gps-quality').usable(fix,now===undefined?Date.now():now))return this.heading;
  if(this.position&&fix.timeMs<this.position.timeMs)return this.heading;
  super.update(fix);
  this.position={lat:fix.lat,lon:fix.lon,timeMs:fix.timeMs};
  return this.heading;
 }
}
function clipSegment(a,b,left,top,right,bottom){
 let lo=0,hi=1;const dx=b[0]-a[0],dy=b[1]-a[1];
 for(const [p,q] of [[-dx,a[0]-left],[dx,right-a[0]],[-dy,a[1]-top],[dy,bottom-a[1]]]){
  if(p===0){if(q<0)return null;continue;}
  const t=q/p;if(p<0)lo=Math.max(lo,t);else hi=Math.min(hi,t);if(lo>hi)return null;
 }
 return [[a[0]+lo*dx,a[1]+lo*dy],[a[0]+hi*dx,a[1]+hi*dy]];
}
module.exports={project,frameProjector,MapOrientation,MapPosition,clipSegment};
