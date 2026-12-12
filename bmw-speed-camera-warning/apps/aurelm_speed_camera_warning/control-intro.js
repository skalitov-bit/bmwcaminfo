'use strict';
// Logical pixels. All banner textures use the same 2x supersampling.
const {isDummy,policeKind}=require('./point-kind');
const {hazardKind}=require('./notification-types');
const {controlsSpeed}=require('./notification-priority');
const {inflateSync}=require('zlib');
const HOLD=1000,STEP=300,FRAME=33;
const layouts={
 hud:{cx:85,cy:65,x:176,y:28,r:19,gap:43},
 map:{cx:117,cy:58,x:210,y:26,r:19,gap:42},
 short:{cx:69,cy:68,x:100,y:20,r:14,gap:35}
};
// The central alert uses its 1456 x 174 design space; the map tile is 384 x 256.
layouts.central={cx:93,cy:87,x:449,y:46,r:38,gap:86,scale:140/60};
layouts.widget={cx:37,cy:34,x:136,y:34,r:19,gap:42,scale:.9};
const slots=[[-15,10],[-15,-10],[5,0]];
function camera(c){return !!c&&!policeKind(c)&&!hazardKind(c);}
function mask(c){
 if(!camera(c)||isDummy(c))return 0;
 const m=Number.isInteger(c.controlMask)?c.controlMask:0;
 // SPEED and AVG_SPEED share one dial. A limit alone is not evidence.
 return ((m&3)||controlsSpeed(c)||c.averageControl?1:0)|((m&12)>>1);
}
const cache={};
function sprite(size,id){
 const key=size+':'+id;
 if(!cache[key]){
  const atlas=require('./control-icons.json');
  const data=inflateSync(Buffer.from(size==='camera'?atlas.camera:atlas[size][id],'base64'));
  if(data.length!==(size==='camera'?144*128:size*size)*4)throw Error('CONTROL_ICON_SIZE');
  cache[key]=data;
 }
 return cache[key];
}
// Native sizes for both endpoints. Only the moving badge needs resampling.
function paint(px,stride,source,w,h,left,top,width,height){
 // An update of the live distance may contain just a slice of a moving badge.
 const x0=Math.max(0,-left),x1=Math.min(width,stride-left);
 const y0=Math.max(0,-top),y1=Math.min(height,px.length/(stride*4)-top);
 if(x0>=x1)return;
 for(let y=y0;y<y1;y++){
  let dst=((top+y)*stride+left+x0)*4;
  const row=Math.floor((y+.5)*h/height)*w;
  for(let x=x0;x<x1;x++,dst+=4){
   const src=(row+Math.floor((x+.5)*w/width))*4,a=source[src+3];
   if(!a)continue;
   const under=px[dst+3]*(1-a/255),sum=a+under;
   for(let j=0;j<3;j++)px[dst+j]=Math.round((a*source[src+j]+under*px[dst+j])/sum);
   px[dst+3]=Math.round(sum);
  }
 }
}
function start(event,previous,now){
 const bits=mask(event.camera);
 if(previous&&previous.camera.id===event.camera.id&&mask(previous.camera)===bits)return previous.controlStartedAt;
 return bits&&event.phase!=='rear'&&event.phase!=='section'&&!(event.distanceM<=0)?now:null;
}
function sample(event,now){
 if(!event||!Number.isFinite(event.controlStartedAt))return null;
 const bits=mask(event.camera),ms=Math.max(0,now-event.controlStartedAt);
 const count=(bits&1)+((bits>>1)&1)+((bits>>2)&1);
 if(!count||ms>=HOLD+count*STEP)return null;
 return {ms,key:ms<HOLD?'hold':Math.floor((ms-HOLD)/FRAME)};
}
function position(g,id,index,count,ms){
 const t=Math.max(0,Math.min(1,(ms-HOLD-index*STEP)/STEP)),u=t*t*(3-2*t);
 const start=g.x+(index-(count-1)/2)*g.gap;
 const scale=g.scale||1,tx=g.cx+slots[id][0]*scale,ty=g.cy+slots[id][1]*scale;
 // Both axes share the eased progress so the centre follows the straight segment.
 const x=start+(tx-start)*u,y=g.y+(ty-g.y)*u;
 const d=Math.round(36*scale+(4*g.r-36*scale)*Math.pow(1-u,1.55));
 return {x:Math.round(2*x-d/2),y:Math.round(2*y-d/2),w:d,h:d,id};
}
function badge(px,stride,p,x=0,y=0){
 const n=p.w===36?36:p.w<=56?56:76;
 paint(px,stride,sprite(n,p.id),n,n,p.x-x,p.y-y,p.w,p.h);
}
function drawCamera(px,stride,layout,c,empty){
 const g=layouts[layout];
 paint(px,stride,sprite('camera'),144,128,g.cx*2-72,g.cy*2-64,144,128);
 if(empty)return;
 const bits=mask(c);
 for(let i=0;i<3;i++)if(bits&(1<<i))badge(px,stride,position(g,i,0,1,Infinity));
}
function bounds(points){
 const x=Math.min(...points.map(p=>p.x)),y=Math.min(...points.map(p=>p.y));
 return {x,y,w:Math.max(...points.map(p=>p.x+p.w))-x,h:Math.max(...points.map(p=>p.y+p.h))-y};
}
function copyRect(src,stride,r,out){
 for(let y=0;y<r.h;y++){
  const start=((r.y+y)*stride+r.x)*4;
  src.copy(out,y*r.w*4,start,start+r.w*4);
 }
}
// One shared clock, no additional cluster layers. Retain only the fixed area
// under the animation until the last badge lands. Never replay stale digits.
class Intro{
 constructor(bits,now){
  this.ids=[0,1,2].filter(i=>bits&(1<<i));
  this.started=now;this.end=HOLD+this.ids.length*STEP;this.targets={};
 }
 positions(g,ms){return this.ids.map((id,j)=>position(g,id,j,this.ids.length,ms));}
 attach(target,layout,frame,stride,ms,distance){
  const g=layouts[layout],points=this.positions(g,ms);
  const area=bounds(this.positions(g,0).concat(this.positions(g,this.end)));
  const base=Buffer.alloc(area.w*area.h*4);
  copyRect(frame,stride,area,base);
  this.targets[target]={g,points,area,base,distance,patch:Buffer.alloc(base.length)};
  for(const p of points)badge(frame,stride,p);
 }
 updateDigits(target,digits){
  const state=this.targets[target];
  if(!state)return;
  const {area,base,distance:d,points}=state;
  const x=Math.max(area.x,d.x),endX=Math.min(area.x+area.w,d.x+d.w);
  const endY=Math.min(area.y+area.h,d.y+d.h);
  if(x>=endX||endY<=d.y)return;
  // Save the clean digits for the next animation tick before compositing
  // the current badges onto the outgoing distance-only update.
  for(let y=Math.max(area.y,d.y);y<endY;y++){
   const src=((y-d.y)*d.w+x-d.x)*4;
   digits.copy(base,((y-area.y)*area.w+x-area.x)*4,src,src+(endX-x)*4);
  }
  for(const p of points)badge(digits,d.w,p,d.x,d.y);
 }
 update(ms,send){
  for(const key of Object.keys(this.targets)){
   const state=this.targets[key],{area,base,patch,g,points}=state;
   const next=this.positions(g,ms),changed=[];
   for(let j=0;j<points.length;j++){
    const a=points[j],b=next[j];
    if(a.x!==b.x||a.y!==b.y||a.w!==b.w)changed.push(a,b);
   }
   if(!changed.length)continue;
   state.points=next;
   // Recompose overlapping icons, then send only the old/new bounding box.
   base.copy(patch);
   for(const p of next)badge(patch,area.w,p,area.x,area.y);
   const r=bounds(changed);
   const data=Buffer.allocUnsafe(r.w*r.h*4);
   copyRect(patch,area.w,{x:r.x-area.x,y:r.y-area.y,w:r.w,h:r.h},data);
   send(key,r,data);
  }
 }
}
// The settings miniature is only 22–39 px wide. Draw its outlines with the
// same primitives on the GPU recorder and the fallback PNG canvas.
function preview(cv,layout,x,y,k){
 const g=layouts[layout],cx=x+g.cx*k,cy=y+g.cy*k;
 const white='#f3f8ff',red='#ed3542',black='#030609';
 const rect=(a,b,w,h,r,t)=>cv.strokeRoundRect(cx+a*k,cy+b*k,w*k,h*k,r*k,Math.max(1,t*k),white);
 rect(-30,-24.75,60,49.5,4,2);rect(-26,-21,43,42,6,1.3);
 for(const line of [[20,11],[24,7]])cv.line(cx+line[0]*k,cy-line[1]*k,cx+line[0]*k,cy+line[1]*k,2*k,white);
 for(const slot of slots){
  const u=cx+slot[0]*k,v=cy+slot[1]*k;
  cv.circle(u,v,8.9*k,red);cv.circle(u,v,7.3*k,black);
 }
 const line=(a,b,c,d)=>cv.line(cx+a*k,cy+b*k,cx+c*k,cy+d*k,Math.max(1,1.4*k),white);
 line(-20,11,-18,7);line(-18,7,-12,7);line(-12,7,-10,11);line(-15,11,-12,8);
 cv.circle(cx-15*k,cy-13*k,1.9*k,white);line(-19,-7,-11,-7);line(-19,-6,-11,-12);
 rect(2,-5.5,6,11,1,1.2);
}
module.exports={camera,mask,sprite,layouts,position,start,sample,drawCamera,preview,Intro,HOLD,STEP,FRAME};
