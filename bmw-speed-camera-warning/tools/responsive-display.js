'use strict';
// SpeedCAM opt-in. READY reports renderer coordinates, not necessarily panel pixels.
// Keep the entire app page (including y=0..38), with uniform scale and opaque gutters.
const {Canvas}=require('./canvas');
const {Recorder}=require('./record');
const PAGE={w:1600,h:520}, BASE={w:1920,h:720};
function valid(s){return !!s&&Number.isFinite(s.w)&&Number.isFinite(s.h)&&s.w>=320&&s.h>=200&&s.w<=8192&&s.h<=4096;}
function geometry(screen){
 const s=valid(screen)?screen:BASE;
 const x=Math.round(84*s.w/BASE.w),y=Math.round(80*s.h/BASE.h);
 const box={x,y,w:s.w-x,h:s.h-y};
 const scale=Math.min(box.w/PAGE.w,box.h/PAGE.h);
 return {x:0,y:0,w:s.w,h:s.h,full:true,scale,
  ox:box.x+(box.w-PAGE.w*scale)/2,oy:box.y+(box.h-PAGE.h*scale)/2,box};
}
function enabled(d){return !!(d.spec&&d.spec.responsiveMain&&d.screen&&d.screen.name==='MAIN');}
// Opaque RGBA, matching Canvas.drawImage. Sample at pixel centres and clamp
// both neighbours to the page so letterboxing cannot bleed into the edges.
// Interpolate red and blue in parallel. Each 8-bit channel has its own
// 16-bit lane, so a weighted sum including rounding cannot carry over.
function mixRGB(a,b,t){
 const rb=(((a&0xff00ff)*(256-t)+(b&0xff00ff)*t+0x800080)>>>8)&0xff00ff;
 const g=(((a&0xff00)*(256-t)+(b&0xff00)*t+0x8000)>>>8)&0xff00;
 return rb|g;
}
function bilinear(out,cv,x,y,w,h){
 const sw=cv.w,sh=cv.h;
 const src=new Uint32Array(cv.d.buffer,cv.d.byteOffset,sw*sh);
 const dst=new Uint32Array(out.d.buffer,out.d.byteOffset,out.w*out.h);
 const left=Math.max(0,Math.round(x)),right=Math.min(out.w,Math.round(x+w));
 const top=Math.max(0,Math.round(y)),bottom=Math.min(out.h,Math.round(y+h));
 // Use the rounded raster footprint for sampling as well as clipping.
 x=left;y=top;w=right-left;h=bottom-top;
 const columns=new Int32Array(right*3);
 for(let i=left;i<right;i++){
  const u=Math.min(sw-1,Math.max(0,(i+.5-x)*sw/w-.5)),a=Math.floor(u);
  columns[i*3]=a;columns[i*3+1]=Math.min(a+1,sw-1);
  columns[i*3+2]=Math.round((u-a)*256);
 }
 for(let j=top;j<bottom;j++){
  const v=Math.min(sh-1,Math.max(0,(j+.5-y)*sh/h-.5)),b=Math.floor(v);
  const fy=Math.round((v-b)*256),row=b*sw,next=Math.min(b+1,sh-1)*sw;
  let dest=j*out.w+left;
  for(let i=left*3;i<right*3;i+=3,dest++){
   const a=columns[i],c=columns[i+1],fx=columns[i+2];
   const upper=mixRGB(src[row+a],src[row+c],fx);
   const lower=mixRGB(src[next+a],src[next+c],fx);
   dst[dest]=mixRGB(upper,lower,fy)|0xff000000;
  }
 }
}
function softwareImage(cv,screen,destination){
 if(!(cv instanceof Canvas)||cv.w!==PAGE.w||cv.h!==PAGE.h)return cv;
 const p=geometry(screen),b=p.box,cap=Math.min(1,1836/b.w,960/b.h);
 const w=Math.round(b.w*cap),h=Math.round(b.h*cap);
 const result=(destination instanceof Canvas&&destination!==cv&&destination.w===w&&destination.h===h?destination:new Canvas(w,h)).clear('#000000');
 bilinear(result,cv,(p.ox-b.x)*cap,(p.oy-b.y)*cap,cv.w*p.scale*cap,cv.h*p.scale*cap);
 return result;
}
class SoftwareFrames {
 constructor(){this.input=null;this.free=[];}
 canvas(w,h){
  if(!this.input||this.input.w!==w||this.input.h!==h)this.input=new Canvas(w,h);
  else this.input.clear(0);
  return this.input;
 }
 image(cv,screen,send){
  if(!(cv instanceof Canvas)||cv.w!==PAGE.w||cv.h!==PAGE.h)return Promise.resolve().then(()=>send(cv));
  // Lease outputs until RHMI has finished, including coalesced uploads.
  const out=softwareImage(cv,screen,this.free.pop());
  const release=()=>{if(this.free.length<2)this.free.push(out);};
  let result;try{result=send(out);}catch(e){release();throw e;}
  return Promise.resolve(result).then(v=>{release();return v;},e=>{release();throw e;});
 }
}
function snapshot(d){
 const g=d.gpu,p=d.place;let mode='HMI',reason='NO_RENDERER';
 if(g&&!g.ready)reason='CONNECTING';
 else if(d.recoveryLocked)reason=d.recoveryLocked;
 else if(d.rendererSuspended)reason='SURFACE_SUSPENDED';
 else if(d.blocked)reason='FOREGROUND_GATE';
 else if(d.softDone)reason='NO_FRAME_ACK';
 else if(g&&g.ready&&p){
  if(typeof d._shown==='function'&&!d._shown())reason='NOT_VISIBLE';
  else {mode='GPU';reason='READY';}
 }else if(d.settings&&d.settings.get('renderer')==='software')reason='SOFTWARE_SETTING';
 if(reason==='READY'&&g&&g.info&&!g.info.controller)reason=d.controllerRecoveryStatus==='unavailable'?'CONTROLLER_UNAVAILABLE':'CONTROLLER_WAIT';
 const now=Date.now(),screen=g&&g.ready&&valid(g.screen)?g.screen:null;
 return {mode,reason,rendererScreen:screen,geometry:geometry(screen),
  coordinateSpace:screen?'renderer-logical':'default-profile',
  ackAgeMs:d.tickT?Math.max(0,now-d.tickT):null,
  connected:!!(g&&g.ready),native:!!(g&&g.native),touch:!!(g&&g.touch),
  controller:!!(g&&g.info&&g.info.controller),modes:g&&g.info&&g.info.modes,
  controllerRecovery:d.controllerRecoveryStatus||null,controllerRetryAttempts:d.controllerRetryAttempts||0,
  onScreen:g&&g.onScreen,front:d.rendererFront,
  touchEvents:d.touchEvents||0,ccuEvents:d.ccuEvents||0,recoveryAttempts:d.recoveryAttempts||0,
  path:g&&g.path||null,layout:'wide-no-bar'};
}
// Keep input coordinates and scene geometry unchanged. Only snap thin UI
// dividers and frames on the MAIN recorder, never the shared renderer.
function alignPage(cv,p){
 cv.pixelX=p.ox;cv.pixelY=p.oy;
 if(cv.pixelAligned)return cv;
 cv.pixelAligned=true;
 const line=cv.line,stroke=cv.strokeRoundRect,fill=cv.fillRect;
 function edge(n,k,o){return (Math.round(n*k+o)-o)/k;}
 cv.line=function(x,y,u,v,width,color){
  if(width>0&&width<=3&&(x===u||y===v)){
   const k=this.textScale,t=Math.max(1,Math.round(width*k));
   if(y===v)y=v=edge(y,k,this.pixelY-t/2);
   else x=u=edge(x,k,this.pixelX-t/2);
   width=t/k;
  }
  return line.call(this,x,y,u,v,width,color);
 };
 cv.strokeRoundRect=function(x,y,w,h,r,width,color){
  if(width>0&&width<=3&&w>=4&&h>=4){
   const k=this.textScale,right=edge(x+w,k,this.pixelX),bottom=edge(y+h,k,this.pixelY);
   x=edge(x,k,this.pixelX);y=edge(y,k,this.pixelY);
   w=right-x;h=bottom-y;width=Math.max(1,Math.round(width*k))/k;
  }
  return stroke.call(this,x,y,w,h,r,width,color);
 };
 cv.fillRect=function(x,y,w,h,color){
  const k=this.textScale;
  if(h>0&&h<=3&&w>=4){y=edge(y,k,this.pixelY);h=Math.max(1,Math.round(h*k))/k;}
  if(w>0&&w<=3&&h>=4){x=edge(x,k,this.pixelX);w=Math.max(1,Math.round(w*k))/k;}
  return fill.call(this,x,y,w,h,color);
 };
 return cv;
}
function install(Display){
 const proto=Display.prototype;
 const canvas=proto.canvas;
 proto.canvas=function(w,h){
  const cv=canvas.call(this,w,h);
  if(enabled(this)&&w===PAGE.w&&h===PAGE.h&&this.active())alignPage(cv,this.place);
  return cv;
 };
 const place=proto._place,chrome=proto._drawChrome,claim=proto._claimTabs;
 const ownable=proto.ownable,head=proto.headH,bar=proto.barH;
 proto._place=function(){
  if(!enabled(this))return place.call(this);
  if(!this.gpu||!this.gpu.ready)return;
  const p=geometry(this.gpu.screen),key=JSON.stringify(p);
  this.place=p;this.gpu.place(p);this._grab();this._hmiBar();
  this.recorders.clear();this.app=null;this.outRec=null;this.chromeRec=null;
  if(this.layoutKey!==key){this.layoutKey=key;this.log.info('DISPLAY_GEOMETRY '+key);this._layoutChanged();}
 };
 proto.ownable=function(){if(!enabled(this))return ownable.call(this);const g=this.gpu;return !!(g&&g.ready&&g.native&&g.touch&&valid(g.screen));};
 proto.headH=function(){return enabled(this)?geometry(this.gpu&&this.gpu.screen).box.y:head.call(this);};
 proto.barH=function(){return enabled(this)?0:bar.call(this);};
 proto._drawChrome=function(r){
  if(!enabled(this))return chrome.call(this,r);
  const p=this.place,b=p.box||geometry({w:p.w,h:p.h}).box;
  const c=new Recorder(p.w,p.h);c.tabRects=[];this.chromeRec=c;this.headEnd=b.x;
  // Fill letterboxing around the whole logical page, without covering any app pixels.
  const right=p.ox+PAGE.w*p.scale,bottom=p.oy+PAGE.h*p.scale;
  c.fillRect(b.x,b.y,b.w,Math.max(0,p.oy-b.y),'#000000');
  c.fillRect(b.x,bottom,b.w,Math.max(0,p.h-bottom),'#000000');
  c.fillRect(b.x,p.oy,Math.max(0,p.ox-b.x),PAGE.h*p.scale,'#000000');
  c.fillRect(right,p.oy,Math.max(0,p.w-right),PAGE.h*p.scale,'#000000');
  c.clip(0,0,p.w,b.y).clear(0).noclip();
  c.clip(0,b.y,b.x,p.h-b.y).clear(0).noclip();
  r.xf(1,0,0).append(c).xf();
 };
 proto._claimTabs=function(rects,r){
  if(!enabled(this))return claim.call(this,rects,r);
  if(!this.own()){this.gpu.claim([]);return;}
  const p=this.place,b=p.box;
  this.gpu.claim([{x:(b.x-p.ox)/p.scale,y:(b.y-p.oy)/p.scale,w:b.w/p.scale,h:b.h/p.scale}]);
 };
 proto.renderDiagnostics=function(){return snapshot(this);};
}
module.exports={alignPage,install,geometry,softwareImage,snapshot,enabled,SoftwareFrames};
