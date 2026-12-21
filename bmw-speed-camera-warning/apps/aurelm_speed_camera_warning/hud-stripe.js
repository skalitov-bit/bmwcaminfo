'use strict';
// A new camera or the start of an average-speed section starts a new approach.
// Repeated events, changes in speed and resizing the HUD keep the same origin.
function start(event,previous){
 if(previous&&previous.camera.id===event.camera.id&&
   (previous.phase==='section')===(event.phase==='section'))return previous.stripeStartM;
 if(Number.isFinite(event.stripeStartM)&&event.stripeStartM>0)return event.stripeStartM;
 return Math.max(1,Math.round(event.distanceM||0));
}
function fraction(event){
 const startM=event.stripeStartM>0?event.stripeStartM:1000;
 const remaining=event.phase==='rear'?0:Math.max(0,Math.round(event.distanceM||0));
 return 1-.8*Math.min(1,remaining/startM);
}
function coverage(offset,radius){
 // The outer 20% of each half fades all the way to transparent, even at 0 m.
 const t=Math.max(0,Math.min(1,(radius-Math.abs(offset))/(radius*.2)));
 return t*t*(3-2*t);
}
// Stable colour references also let KOMBI skip redundant patch uploads.
const RED=[211,44,54,255],GOLD=[255,205,74,255];
function color(e){
 return e&&e.type==='speeding'&&!require('./point-kind').policeKind(e.camera)&&
  !require('./notification-types').hazardKind(e.camera)?RED:GOLD;
}
function draw(px,stride,width,height,e,ink=color(e)){
 const center=width/2,radius=center*fraction(e);
 const row=width*4;
 px.fill(0,0,row);
 for(let x=Math.floor(center-radius);x<Math.ceil(center+radius);x++){
  const alpha=Math.round(255*coverage(x+.5-center,radius));
  if(!alpha)continue;
  const i=x*4;
  px[i]=ink[0];px[i+1]=ink[1];px[i+2]=ink[2];px[i+3]=alpha;
 }
 for(let y=1;y<height;y++)px.copy(px,y*stride*4,0,row);
}
function preview(cv,x,y,width,scale,color){
 const center=x+width*scale/2,radius=width*scale/2*fraction({distanceM:300});
 const stops=Array.from({length:11},(_,i)=>color.concat(Math.round(255*coverage(i-5,5))));
 cv.rampRect(center-radius,y,2*radius,5*scale,0,stops);
}
module.exports={start,fraction,color,draw,preview,RED};
