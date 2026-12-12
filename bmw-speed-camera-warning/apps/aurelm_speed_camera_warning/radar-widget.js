'use strict';
const {footer,staticFrameKey,fullHud}=require('./cluster-output');
const {Canvas}=require('./kit/canvas');
const text=require('./cluster-text');
const {gpsMessage}=require('./gps-message');
const i18n=require('./i18n');
const stripe=require('./hud-stripe');
const {pulseOpacity,monotonicMs}=require('./ring-pulse');
const controls=require('./control-intro'),icons=require('./control-canvas');

// Fit the standard horizontal HUD (including the separate ring) in the 384 x 256 tile.
const zoom=1.25,widgetCenter=192,widgetTop=Math.round((256-fullHud.H*zoom)/2);
const sampleStep=fullHud.S/zoom;
function drawHudRaster(cv,pixels){
 const {IW,S,H,layout}=fullHud;
 const left=Math.max(0,Math.floor(widgetCenter-layout.center*zoom));
 const right=Math.min(cv.w,Math.floor(widgetCenter+(IW/S-layout.center)*zoom));
 for(let y=0;y<Math.floor(H*zoom);y++){
  const row=Math.floor((y+.5)*sampleStep-.5)*IW*4;
  for(let x=left;x<right;x++){
   const sx=Math.floor(layout.center*S+(x+.5-widgetCenter)*sampleStep-.5);
   if(sx<0||sx+1>=IW)continue;
   const i=row+sx*4,j=i+IW*4,out=((widgetTop+y)*cv.w+x)*4;
   const a=pixels[i+3],b=pixels[i+7],c=pixels[j+3],d=pixels[j+7],sum=a+b+c+d;
   if(!sum)continue;
   for(let k=0;k<3;k++)cv.d[out+k]=(pixels[i+k]*a+pixels[i+4+k]*b+pixels[j+k]*c+pixels[j+4+k]*d)/sum;
   cv.d[out+3]=Math.round(sum/4);
  }
 }
}

class RadarWidget {
 constructor(widget){
  this.widget=widget;
  this.sent=new Map();
  this.map=new (require('./map-widget').MapWidget)();
  if(widget&&widget.onChange)widget.onChange(()=>{this.sent.clear();this.map.reset();});
 }
 update(output,monitoring,speed,mapState){
  const widget=this.widget;
  if(!widget||!widget.ready)return;
  let visible=widget.instances().filter(i=>i.visible);
  const event=output.current;
  const intro=event&&visible.some(i=>i.big)?controls.sample(event,output.now?output.now():monotonicMs()):null;
  const status=monitoring?output.gpsStatus:'off';
  const now=Date.now();
  const maps=mapState?visible.filter(i=>i.big):[];
  this.map.update(widget,maps,mapState,event,status,now,intro);
  if(maps.length){
   for(const i of maps)this.sent.delete(i.spawnId);
   visible=visible.filter(i=>!i.big);
  }
  if(!visible.length){this.sent.clear();return;}
  const value=event&&footer(event);
  const base=event?JSON.stringify([event.camera.id,staticFrameKey(event),value,!!intro]):'';
  const metres=event?Math.round(event.distanceM):null;
  const velocity=Number.isFinite(speed)?Math.round(speed):null;
  const key=event?JSON.stringify([base,metres,stripe.fraction(event)]):
   JSON.stringify([i18n.language(),status,status?'':velocity]);
  // Retry a stationary frame after transport/reconnection errors as well.
  const blinking=event&&fullHud.shouldBlink(event)&&visible.some(i=>i.big);
  const pulse=blinking?Math.round(255*(output.blinkTimer!=null?output.blinkOpacity:pulseOpacity(now%1000))):0;
  const frameKey=i=>i.big?key+'|'+pulse+'|'+(intro?intro.key:''):key;
  const pending=visible.filter(i=>{const last=this.sent.get(i.spawnId);return !last||last.key!==frameKey(i)||now-last.at>=5000;});
  if(!pending.length)return;
  const big=pending.filter(i=>i.big);
  for(const instance of pending){
   const previous=this.sent.get(instance.spawnId);
   // The Drive Recorder template hides BackgroundImage1 at its smallest size.
   // Its dynamic text fields accept ASCII in the pinned kit.
   const upper=event?metres+' m':status?(status==='off'?'OFF':'GPS: '+status.toUpperCase()):
    (velocity===null?'':velocity+' km/h');
   const limit=event&&event.camera.limit;
   const lower=event?(limit>0?limit+' km/h':'')+(event.type==='speeding'?'  !':''):
    status?'':'Radar';
   const cells=instance.big?['','']:[upper,lower];
   ['TextRecordings','TextCam'].forEach((name,index)=>{
    if(!previous||previous.cells[index]!==cells[index])widget.set(instance.spawnId,name,cells[index],'Text');
   });
   this.sent.set(instance.spawnId,{key:frameKey(instance),at:now,cells});
  }
  if(!big.length)return;
  const cv=new Canvas(384,256);
  if(event){
   if(this.base!==base||!this.pixels)this.pixels=fullHud.frame(event,false,!!intro);
   else if(this.lastContentKey!==key){
    const r=fullHud.distanceRect,bytes=r.w*4;
    this.digits=fullHud.distancePixels(event,this.digits,false);
    for(let y=0;y<r.h;y++)this.digits.copy(this.pixels,((r.y+y)*fullHud.IW+r.x)*4,y*bytes,(y+1)*bytes);
    fullHud.drawStripe(this.pixels,event);
   }
   this.lastContentKey=key;
   drawHudRaster(cv,this.pixels);
   if(intro)icons.badges(cv,'hud',event.camera,intro,widgetCenter-fullHud.layout.center*zoom,widgetTop,zoom);
   if(pulse>0){
    const g=fullHud.layout;
    cv.arc(widgetCenter+(g.signX-g.center)*zoom,widgetTop+g.signY*zoom,33*zoom,35*zoom,0,360,[211,44,54,pulse]);
   }
  }else{
   this.pixels=null;
   const line=(s,y,size,color)=>text.draw(cv.d,cv.w,cv.h,1,s,192,y,size,color,{align:'center',maxWidth:294});
   if(status==='off')line('КОНТРОЛЬ ВЫКЛЮЧЕН',117,23,[207,216,224]);
   else if(status)line(gpsMessage(status),117,23,[255,205,74]);
   else{
    if(velocity!==null)line(velocity+' КМ/Ч',83,42,[245,249,252]);
    line('ВПЕРЕДИ НЕТ КАМЕР',velocity===null?117:150,22,[207,216,224]);
   }
  }
  this.base=base;
  for(const instance of big)widget.image(instance.spawnId,cv);
 }
}
module.exports={RadarWidget};
