'use strict';
const {Canvas}=require('./kit/canvas');
const {CityMapRenderer,viewportBounds}=require('./city-map-renderer');
const {frameProjector,clipSegment}=require('./map-projection');
const {drawLine,drawTrail}=require('./road-line');
const {hudLabels}=require('./camera-label');
const {gpsMessage}=require('./gps-message');
const {text,speedSign}=require('./screen-style');
const font=require('./cluster-text');
const i18n=require('./i18n');
const controls=require('./control-intro'),icons=require('./control-canvas');

const area={x:0,y:0,w:384,h:256};
const clip=(a,b)=>clipSegment(a,b,1,1,382,254);

const TOP=4,HEIGHT=60,SIGN_DIAMETER=50,SIGN_STEP=SIGN_DIAMETER+8;
const SIGNS_TOP=TOP+HEIGHT+6;
function drawBanner(cv,title,event,metres,limit,bits){
 const middle=TOP+HEIGHT/2;
 cv.fillRect(4,TOP,area.w-8,HEIGHT,'#0b1119ef');
 const signed=limit>0;
 const distanceRight=signed?311:369;
 const camera=event&&controls.camera(event.camera),left=camera?72:14;
 if(camera)icons.housing(cv,'widget',0,0,1);
 const labelWidth=event?distanceRight-105-left:356;
 drawCaption(cv,title,left,middle,labelWidth);
 if(event){
  text(cv,metres+' м',distanceRight,middle+font.capHeight(34)/2,34,event.type==='speeding'?'#ff5364':'#ffce42',{align:'right',maxWidth:99});
  if(signed)speedSign(cv,limit,347,middle,SIGN_DIAMETER/2);
  if(bits){
   const ids=[0,1,2].filter(id=>bits&(1<<id));
   const firstX=(area.w-(ids.length-1)*SIGN_STEP)/2;
   const y=SIGNS_TOP+SIGN_DIAMETER/2;
   ids.forEach((id,i)=>icons.controlSign(cv,id,firstX+i*SIGN_STEP,y,SIGN_DIAMETER));
  }
 }
}
function drawCaption(cv,title,left,middle,labelWidth){
 const caption=i18n.t(title).toUpperCase();
 const words=caption.split(/\s+/);
 if(words.length>1&&font.width(caption,25)>labelWidth){
  // Balance two lines in the reserved title column, even with four distance digits.
  let best=1,narrowest=Infinity;
  for(let i=1;i<words.length;i++){
   const widest=Math.max(font.width(words.slice(0,i).join(' '),22),font.width(words.slice(i).join(' '),22));
   if(widest<narrowest){narrowest=widest;best=i;}
  }
  text(cv,words.slice(0,best).join(' '),left,middle-3,22,'#f3f6fa',{maxWidth:labelWidth});
  text(cv,words.slice(best).join(' '),left,middle+21,22,'#f3f6fa',{maxWidth:labelWidth});
 }else{
  text(cv,caption,left,middle+font.capHeight(25)/2,25,'#f3f6fa',{maxWidth:labelWidth});
 }
}

class MapWidget{
 constructor(){this.reset();}
 reset(){
  this.roads=new CityMapRenderer();this.frames=new Map();this.next=0;this.nextLoad=0;
  this.base=null;this.baseKey=null;this.reader=null;this.hadAlert=false;this.hasPosition=false;this.hasSigns=false;
 }
 background(state,reader){
  const {position,heading,scale,line}=state;
  const cv=new Canvas(area.w,area.h);cv.clear('#10171e');
  if(!position)return cv;
  const xy=frameProjector(position,scale,area,heading,true);
  const project=p=>xy(p.lat,p.lon);
  const stroke=(a,b,w,c)=>cv.line(a[0],a[1],b[0],b[1],Math.max(1,w*.65),c);
  if(reader)this.roads.draw(cv,reader,position,scale,heading,area,xy,clip,text,
   this.hasSigns?SIGNS_TOP+SIGN_DIAMETER+4:0);
  else this.roads.window=null;
  drawTrail(state.track,position,project,clip,stroke);
  if(line)drawLine(line,project,clip,stroke,null);
  function pin(c,selected){
   const [x,y]=project(c);
   if(x<4||x>380||y<5||y>251)return;
   cv.circle(x,y,selected?8:4,'#100e13');cv.circle(x,y,selected?6:3,selected?line.color:'#e15666');
   if(selected)cv.circle(x,y,2,'#ffffff');
  }
  for(const camera of state.cameras)pin(camera,false);
  if(line&&line.camera)pin(line.camera,true);
  const [x,y]=project(position);
  const tip=[x,y-15],left=[x-10,y+9],right=[x+10,y+9],notch=[x,y+4],ridge=[x,y-4];
  cv.quad([tip,left,notch,ridge],state.live?'#ffffff':'#9a9fa5');
  cv.quad([tip,ridge,notch,right],state.live?'#c9d6e0':'#767c83');
  if(reader){
   cv.fillRect(34,217,316,19,'#10171ee8');
   text(cv,'OpenStreetMap contributors / ODbL 1.0',192,231,12,'#bac6cf',{align:'center',maxWidth:302});
  }
  return cv;
 }
 refreshMap(getState,now){
  this.next=now+250;
  const state=getState(),{position,heading,scale,store,line,track,cameras}=state;
  if(position&&now>=this.nextLoad){
   this.nextLoad=now+1000;
   store.ensure(position,6500,viewportBounds(position,scale,heading,area,true)).catch(e=>{store.lastError=String(e.message);});
  }
  const reader=position&&store.reader&&store.reader.contains(position)?store.reader:null;
  const lang=i18n.language();
  const baseKey=JSON.stringify([lang,this.hasSigns,position&&position.lat,position&&position.lon,heading,scale,state.live,
   reader&&reader.version,line&&line.timeMs,line&&line.target,line&&line.color,track.length,
   track.length&&track[track.length-1].timeMs,cameras.map(c=>[c.id,c.lat,c.lon])]);
  const changed=baseKey!==this.baseKey||reader!==this.reader;
  if(changed){
   this.base=this.background(state,reader);this.baseKey=baseKey;this.reader=reader;
   for(const last of this.frames.values())last.key=null;
  }
  this.hasPosition=!!position;
 }
 update(widget,instances,getState,event,status,now){
  if(!instances.length){if(this.base)this.reset();return;}
  // Live distance and control changes do not require reloading roads.
  const bits=event?controls.mask(event.camera):0;
  const due=!this.base||now>=this.next||this.hasSigns!==!!bits;
  if(!due&&!event&&!this.hadAlert)return;
  this.hadAlert=!!event;
  this.hasSigns=!!bits;
  if(due)this.refreshMap(getState,now);
  const title=event?hudLabels(event.camera).control:status==='off'?'КОНТРОЛЬ ВЫКЛЮЧЕН':
   status?gpsMessage(status):!this.hasPosition?gpsMessage('searching'):'';
  const metres=event?Math.max(0,Math.round(event.distanceM)):null;
  const limit=event&&event.camera.limit;
  const key=JSON.stringify([title,metres,limit,event&&event.type,event&&event.camera.id,bits]);
  const pending=instances.filter(i=>{const last=this.frames.get(i.spawnId);return !last||last.key!==key||now-last.at>=5000;});
  if(!pending.length)return;
  const cv=new Canvas(area.w,area.h);cv.d.set(this.base.d);
  if(title)drawBanner(cv,title,event,metres,limit,bits);
  for(const i of pending){
   if(!this.frames.has(i.spawnId))for(const name of ['TextRecordings','TextCam'])widget.set(i.spawnId,name,'','Text');
   widget.image(i.spawnId,cv);this.frames.set(i.spawnId,{key,at:now});
  }
 }
}
module.exports={MapWidget};
