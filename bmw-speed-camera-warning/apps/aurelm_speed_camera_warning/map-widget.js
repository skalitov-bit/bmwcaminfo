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

const {scale:K,width,height}=require('./widget-layout');
// Keep a common projection in logical pixels for road selection and the
// camera overlay. Move the anchor up to keep the arrow above the bottom fade.
const area={x:0,y:-20,w:width,h:height};
const clip=(a,b)=>clipSegment(a,b,1,1,width-2,height-2);
function roadCanvas(cv){
 return {
  line:(x,y,u,v,w,c)=>cv.line(x*K,y*K,u*K,v*K,w*K,c),
  fillRect:(x,y,w,h,c)=>cv.fillRect(x*K,y*K,w*K,h*K,c),
  circle:(x,y,r,c)=>cv.circle(x*K,y*K,r*K,c),
  quad:(points,c)=>cv.quad(points.map(([x,y])=>[x*K,y*K]),c)
 };
}
function drawBanner(cv,title,event,metres,limit,bits,fit){
 const top=K*fit.top,h=K*fit.height,side=K*fit.side,diameter=K*fit.diameter;
 const middle=top+h/2,center=cv.w/2;
 cv.fillRect(side,top,cv.w-2*side,h,'#0b1119f8');
 if(!event){
  text(cv,title,center,middle+font.capHeight(h*.48)/2,h*.48,'#f3f6fa',{align:'center',maxWidth:cv.w-2*side-24});
  return;
 }
 const camera=controls.camera(event.camera),signed=limit>0;
 if(camera){
  const g=controls.layouts.widget,k=diameter/50;
  icons.housing(cv,'widget',side+h*.55-g.cx*k,middle-g.cy*k,k);
 }
 if(signed)speedSign(cv,limit,cv.w-side-h*.55,middle,diameter/2);
 const left=side+(camera?h*1.1:12),right=cv.w-side-(signed?h*1.1:12);
 const column={align:'center',maxWidth:right-left};
 const x=(left+right)/2;
 text(cv,title,x,top+h*.37,h*.41,'#f3f6fa',column);
 text(cv,metres+' м',x,top+h*.90,h*.63,event.type==='speeding'?'#ff5364':'#ffce42',column);
 if(bits){
  const ids=[0,1,2].filter(id=>bits&(1<<id)),step=diameter+K*7;
  const y=K*fit.signsTop+diameter/2;
  ids.forEach((id,i)=>icons.controlSign(cv,id,center+(i-(ids.length-1)/2)*step,y,diameter));
 }
}

class MapWidget{
 constructor(){this.reset();}
 reset(){
  this.roads=new CityMapRenderer(true);this.frames=new Map();this.next=0;this.nextLoad=0;
  this.base=null;this.baseKey=null;this.reader=null;this.hadAlert=false;this.hasPosition=false;this.hasSigns=false;
 }
 background(state,reader,fit){
  const {position,heading,scale,line}=state;
  const cv=new Canvas(width*K,height*K).clear('#10171e'),pen=roadCanvas(cv);
  if(!position)return cv;
  const xy=frameProjector(position,scale,area,heading,true);
  const project=p=>xy(p.lat,p.lon);
  const stroke=(a,b,w,c)=>pen.line(a[0],a[1],b[0],b[1],Math.max(1,w*.65),c);
  const roadText=(_,s,x,y,size,color,options)=>text(cv,s,x*K,y*K,size*K,color,{align:options.align,maxWidth:options.maxWidth*K});
  if(reader)this.roads.draw(pen,reader,position,scale,heading,area,xy,clip,roadText,
   this.hasSigns?fit.signsTop+fit.diameter+4:0);
  else this.roads.window=null;
  drawTrail(state.track,position,project,clip,stroke);
  if(line)drawLine(line,project,clip,stroke,null);
  function pin(c,selected){
   const [x,y]=project(c);
   if(x<4||x>380||y<5||y>251)return;
   pen.circle(x,y,selected?8:4,'#100e13');pen.circle(x,y,selected?6:3,selected?line.color:'#e15666');
   if(selected)pen.circle(x,y,2,'#ffffff');
  }
  for(const camera of state.cameras)pin(camera,false);
  if(line&&line.camera)pin(line.camera,true);
  const [x,y]=project(position);
  const tip=[x,y-15],left=[x-10,y+9],right=[x+10,y+9],notch=[x,y+4],ridge=[x,y-4];
  pen.quad([tip,left,notch,ridge],state.live?'#ffffff':'#9a9fa5');
  pen.quad([tip,ridge,notch,right],state.live?'#c9d6e0':'#767c83');
  if(reader){
   pen.fillRect(fit.side,198,fit.width,14,'#10171ee8');
   text(cv,'OpenStreetMap contributors / ODbL 1.0',cv.w/2,209*K,12*K,'#cfdae4',{align:'center',maxWidth:(fit.width-8)*K});
  }
  return cv;
 }
 refreshMap(getState,now,fit){
  this.next=now+250;
  const state=getState(),{position,heading,scale,store,line,track,cameras}=state;
  if(position&&now>=this.nextLoad){
   this.nextLoad=now+1000;
   const frames=this.frames,prior=store.reader,version=prior&&prior.version;
   store.ensure(position,6500,viewportBounds(position,scale,heading,area,true)).then(()=>{
    // Pick up a late map even when the car has stopped and no GPS event arrives.
    if(frames===this.frames&&(prior!==store.reader||version!==(store.reader&&store.reader.version)))this.next=0;
   }).catch(e=>{store.lastError=String(e.message);});
  }
  const reader=position&&store.reader&&store.reader.contains(position)?store.reader:null;
  const lang=i18n.language();
  const baseKey=JSON.stringify([fit.key,lang,this.hasSigns,position&&position.lat,position&&position.lon,heading,scale,state.live,
   reader&&reader.version,line&&line.timeMs,line&&line.target,line&&line.color,track.length,
   track.length&&track[track.length-1].timeMs,cameras.map(c=>[c.id,c.lat,c.lon])]);
  const changed=baseKey!==this.baseKey||reader!==this.reader;
  if(changed){
   this.base=this.background(state,reader,fit);this.fitKey=fit.key;this.baseKey=baseKey;this.reader=reader;
   for(const last of this.frames.values())last.key=null;
  }
  this.hasPosition=!!position;
  // Retain the last home-screen sample when the user enters diagnostics.
  this.lastMap={timeMs:now,fit:fit.key,width:width*K,height:height*K,positionAvailable:!!position,scale,region:reader?store.readerId:null,
   loading:!!(store.opening||store.selecting||reader&&reader.pending),
   roads:reader?reader.rows.length:0,segments:reader?this.roads.stats.segments:0,
   limited:!!(reader&&this.roads.stats.limited),lastStoreError:String(store.lastError||'').slice(0,120)};
 }
 update(widget,instances,getState,event,status,now,fit){
  if(!instances.length){if(this.base)this.reset();return;}
  // Live distance and control changes do not require reloading roads.
  const bits=event?controls.mask(event.camera):0;
  const due=!this.base||this.fitKey!==fit.key||now>=this.next||this.hasSigns!==!!bits;
  if(!due&&!event&&!this.hadAlert)return;
  this.hadAlert=!!event;
  this.hasSigns=!!bits;
  if(due)this.refreshMap(getState,now,fit);
  const title=event?hudLabels(event.camera).control:status==='off'?'КОНТРОЛЬ ВЫКЛЮЧЕН':
   status?gpsMessage(status):!this.hasPosition?gpsMessage('searching'):'';
  const metres=event?Math.max(0,Math.round(event.distanceM)):null;
  const limit=event&&event.camera.limit;
  const key=JSON.stringify([title,metres,limit,event&&event.type,event&&event.camera.id,bits]);
  const pending=instances.filter(i=>{const last=this.frames.get(i.spawnId);return !last||last.key!==key||now-last.at>=5000;});
  if(!pending.length)return;
  const cv=new Canvas(width*K,height*K);cv.d.set(this.base.d);
  if(title)drawBanner(cv,title,event,metres,limit,bits,fit);
  for(const i of pending){
   if(!this.frames.has(i.spawnId)){
    for(const name of ['TextRecordings','TextCam'])widget.set(i.spawnId,name,'','Text');
    widget.set(i.spawnId,'ProgressbarVisible',false,'Bool');
   }
   widget.image(i.spawnId,cv);this.frames.set(i.spawnId,{key,at:now});
  }
 }
}
module.exports={MapWidget};
