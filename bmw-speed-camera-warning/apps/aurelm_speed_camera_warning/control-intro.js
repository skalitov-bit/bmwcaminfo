'use strict';
// Logical pixels. All banner textures use the same 2x supersampling.
const {isDummy,policeKind}=require('./point-kind');
const {hazardKind}=require('./notification-types');
const {controlsSpeed}=require('./notification-priority');
const {inflateSync}=require('zlib');
const GROW=480,FRAME=33,DIAMETER=32*1.2;
// Keep the housing clear of the compact HUD halo and live distance patches.
const layouts={
 hud:{cx:79.5,cy:68.5},
 map:{cx:111.5,cy:57.5},
 short:{cx:60,cy:70.5},
 central:{cx:93,cy:87,scale:140/60,staticSigns:true},
 widget:{cx:38,cy:34,scale:.9,staticSigns:true}
};
// Original lens centres and the travel beyond each lens, in logical pixels.
const slots=[[-15,10],[-15,-10],[5,0]];
// Centre the odd-sized 77 px sprites on half texture pixels. Each opaque
// disc covers its 8.5 px lens, including the side facing the other badges.
const opened=[[-18.75,19.25],[-18.75,-19.25],[14.75,.25]];
const original=[[-18,16.5],[-18,-16.5],[12,0]];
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
// The HUD and KOMBI use native resolution once the rings have opened.
function paint(px,stride,source,w,h,left,top,width,height){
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
 if(!bits||ms>=GROW)return null;
 return {ms,key:Math.floor(ms/FRAME)};
}
function position(g,id,ms){
 // Start moving immediately, easing to rest as the ring reaches full size.
 // Use one time curve for both axes and diameter, independent of lens size.
 const t=Math.max(0,Math.min(1,ms/GROW)),u=t*(1+t-t*t);
 const scale=g.scale||1;
 const first=2*Math.round(3*scale),last=g.staticSigns?2*Math.round(32*scale):Math.round(2*DIAMETER*scale);
 const width=first+Math.floor((last-first)*u);
 // Interpolate between pixel-aligned endpoints so even fractional widget
 // scales cannot leave a one-pixel tail outside the final update rectangle.
 const edge=(center,axis)=>{
  const start=Math.round(2*(center+slots[id][axis]*scale));
  const end=2*(center+(g.staticSigns?original:opened)[id][axis]*scale);
  const finalEdge=Math.round(end-last/2);
  return Math.round(start+(finalEdge+last/2-start)*u-width/2);
 };
 return {x:edge(g.cx,0),y:edge(g.cy,1),w:width,h:width,id};
}
function badge(px,stride,p,x=0,y=0){
 const n=p.w<12?8:p.w<=36?36:p.w<=64?64:77;
 paint(px,stride,sprite(n,p.id),n,n,p.x-x,p.y-y,p.w,p.h);
}
function drawCamera(px,stride,layout,c,empty){
 const g=layouts[layout];
 paint(px,stride,sprite('camera'),144,128,g.cx*2-72,g.cy*2-64,144,128);
 if(empty)return;
 const bits=mask(c);
 for(let i=0;i<3;i++)if(bits&(1<<i))badge(px,stride,position(g,i,Infinity));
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
// The final footprint contains every frame and never touches live text.
class Intro{
 constructor(bits,now){
  this.ids=[0,1,2].filter(i=>bits&(1<<i));
  this.started=now;this.end=GROW;this.targets={};
 }
 positions(g,ms){return this.ids.map(id=>position(g,id,ms));}
 attach(target,layout,frame,stride,ms){
  const g=layouts[layout],points=this.positions(g,ms);
  const area=bounds(this.positions(g,this.end));
  const base=Buffer.alloc(area.w*area.h*4);
  copyRect(frame,stride,area,base);
  this.targets[target]={g,points,area,base,patch:Buffer.alloc(base.length)};
  for(const p of points)badge(frame,stride,p);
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
   // Restore the clean housing under the growing edges.
   base.copy(patch);
   for(const p of next)badge(patch,area.w,p,area.x,area.y);
   const r=bounds(changed);
   const data=Buffer.allocUnsafe(r.w*r.h*4);
   copyRect(patch,area.w,{x:r.x-area.x,y:r.y-area.y,w:r.w,h:r.h},data);
   send(key,r,data);
  }
 }
}
// Reuse the settled artwork for the settings miniature at the chosen scale.
function preview(cv,layout,x,y,k){
 const icons=require('./control-canvas');
 icons.housing(cv,layout,x,y,k);
 icons.badges(cv,layout,{controlMask:13},null,x,y,k);
}
module.exports={camera,mask,sprite,layouts,position,start,sample,drawCamera,preview,Intro,GROW,FRAME};
