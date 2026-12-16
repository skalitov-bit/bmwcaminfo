'use strict';
const {footer,staticFrameKey,fullHud}=require('./cluster-output');
const {Canvas}=require('./kit/canvas');
const text=require('./cluster-text');
const {gpsMessage}=require('./gps-message');
const i18n=require('./i18n');
const stripe=require('./hud-stripe');
const {pulseOpacity,monotonicMs}=require('./ring-pulse');
const controls=require('./control-intro'),icons=require('./control-canvas');

const {layout,scale:K,width,height}=require('./widget-layout');
const widgetCenter=width*K/2;
function drawHudRaster(cv,pixels,zoom,widgetTop){
 const {IW,S,H,layout:g}=fullHud,step=S/zoom;
 const left=Math.max(0,Math.floor(widgetCenter-g.center*zoom));
 const right=Math.min(cv.w,Math.floor(widgetCenter+(IW/S-g.center)*zoom));
 // Resample the original supersampled HUD with alpha-weighted bilinear
 // filtering. Use the same transform for its separate ring and moving icons.
 for(let y=0;y<Math.floor(H*zoom);y++){
  const sy=Math.max(0,Math.min(H*S-1,(y+.5)*step-.5)),y0=Math.floor(sy),fy=sy-y0;
  const row=y0*IW*4,next=Math.min(y0+1,H*S-1)*IW*4;
  for(let x=left;x<right;x++){
   const sx=g.center*S+(x+.5-widgetCenter)*step-.5,x0=Math.floor(sx),fx=sx-x0;
   if(x0<0||x0+1>=IW)continue;
   const i=row+x0*4,j=next+x0*4,out=((widgetTop+y)*cv.w+x)*4;
   const a=pixels[i+3]*(1-fx)*(1-fy),b=pixels[i+7]*fx*(1-fy);
   const c=pixels[j+3]*(1-fx)*fy,d=pixels[j+7]*fx*fy,sum=a+b+c+d;
   if(!sum)continue;
   for(let k=0;k<3;k++)cv.d[out+k]=(pixels[i+k]*a+pixels[i+4+k]*b+pixels[j+k]*c+pixels[j+4+k]*d)/sum;
   cv.d[out+3]=Math.round(sum);
  }
 }
}

class RadarWidget {
 constructor(widget,probe){
  this.probe=probe;
  this.widget=widget;
  this.sent=new Map();this.nextHidden=0;this.nextImage=0;this.pngTotal=0;this.lastDraw=0;
  this.map=new (require('./map-widget').MapWidget)();
  if(widget&&widget.onChange)widget.onChange(()=>{this.sent.clear();this.map.reset();this.nextHidden=0;this.nextImage=0;});
 }
 update(output,monitoring,speed,mapState,widgetFit){
  const widget=this.widget;
  if(!widget||!widget.ready)return;
  const slots=widget.instances(),fit=layout(widgetFit);
  const event=output.current;
  const status=monitoring?output.gpsStatus:'off';
  const now=Date.now();
  // A missed BMW 'shown' event must not leave the tile frozen. Limit work
  // on hidden pages and never throttle the small native text/progress cells.
  const retry=now>=this.nextHidden;
  if(retry)this.nextHidden=now+3000;
  const scene=JSON.stringify([!!mapState,fit.key,i18n.language(),status,event&&event.camera.id,event&&event.type]);
  // The kit reports PNG time after an asynchronous push completes.
  const total=widget.timing&&widget.timing.png;
  if(total>this.pngTotal)this.nextImage=this.lastDraw+Math.min(1000,Math.ceil((total-this.pngTotal)/.15));
  this.pngTotal=total||0;
  const imageDue=scene!==this.scene||now>=this.nextImage;
  this.scene=scene;
  let visible=slots.filter(i=>(i.visible||retry)&&(!i.big||imageDue));
  const maps=mapState?visible.filter(i=>i.big):[];
  if(this.map.base&&(!mapState||!slots.some(i=>i.big)))this.map.reset();
  if(!visible.length)return;
  if(maps.length){
   this.lastDraw=now;
   this.map.update(widget,maps,mapState,event,status,now,fit);
   for(const i of maps)this.sent.delete(i.spawnId);
   visible=visible.filter(i=>!i.big);
  }
  if(!visible.length)return;
  const intro=event&&visible.some(i=>i.big)?controls.sample(event,output.now?output.now():monotonicMs()):null;
  const value=event&&footer(event);
  const base=event?JSON.stringify([event.camera.id,staticFrameKey(event),value,!!intro]):'';
  const metres=event?Math.max(0,Math.round(event.distanceM||0)):null;
  const velocity=Number.isFinite(speed)?Math.round(speed):null;
  const key=event?JSON.stringify([base,metres,stripe.fraction(event)]):
   JSON.stringify([i18n.language(),status,status?'':velocity]);
  // Retry a stationary frame after transport/reconnection errors as well.
  const blinking=event&&fullHud.shouldBlink(event)&&visible.some(i=>i.big);
  const pulse=blinking?Math.round(255*(output.blinkTimer!=null?output.blinkOpacity:pulseOpacity(now%1000))):0;
  const trial=this.probe&&this.probe.active;
  const mode=!event&&trial&&trial.ready&&Object.keys(trial.r.sent).length?trial.r.mode:'';
  const frameKey=i=>i.big?fit.key+key+'|'+pulse+'|'+(intro?intro.key:''):key+mode;
  const pending=visible.filter(i=>{const last=this.sent.get(i.spawnId);return !last||last.key!==frameKey(i)||now>=last.refreshAt;});
  if(!pending.length)return;
  const big=pending.filter(i=>i.big);
  for(const instance of pending){
   const previous=this.sent.get(instance.spawnId);
   const refresh=!previous||now>=previous.refreshAt;
   // Keep the native small text outside the temporary ResourceId test.
   // Its dynamic text fields accept ASCII in the pinned kit.
   const upper=event?metres+' m':status?(status==='off'?'OFF':'GPS: '+status.toUpperCase()):
    (velocity===null?'':velocity+' km/h');
   const limit=event&&event.camera.limit;
   const lower=event?(limit>0?limit+' km/h':'')+(event.type==='speeding'?'  !':''):
    status?'':'Radar';
   const cells=instance.big||mode==='banner'?['','']:mode?['TEST','']:[upper,lower];
   ['TextRecordings','TextCam'].forEach((name,index)=>{
    if(refresh||previous.cells[index]!==cells[index])widget.set(instance.spawnId,name,cells[index],'Text');
   });
   const showProgress=!instance.big&&!!event;
   const progress=showProgress?Math.round(100*stripe.fraction(event))/100:0;
   if(showProgress&&(refresh||previous.progress!==progress))widget.set(instance.spawnId,'Progress',progress,'Float');
   if(refresh||previous.showProgress!==showProgress)widget.set(instance.spawnId,'ProgressbarVisible',showProgress,'Bool');
   this.sent.set(instance.spawnId,{key:frameKey(instance),refreshAt:refresh?now+5000:previous.refreshAt,cells,progress,showProgress});
  }
  if(!big.length)return;
  const cv=new Canvas(width*K,height*K);
  const zoom=K*fit.width/280,widgetTop=Math.round(144*K-fullHud.H*zoom/2);
  if(event){
   if(this.base!==base||!this.pixels)this.pixels=fullHud.frame(event,false,!!intro);
   else if(this.lastContentKey!==key){
    const r=fullHud.distanceRect,bytes=r.w*4;
    this.digits=fullHud.distancePixels(event,this.digits,false);
    for(let y=0;y<r.h;y++)this.digits.copy(this.pixels,((r.y+y)*fullHud.IW+r.x)*4,y*bytes,(y+1)*bytes);
    fullHud.drawStripe(this.pixels,event);
   }
   this.lastContentKey=key;
   drawHudRaster(cv,this.pixels,zoom,widgetTop);
   if(intro)icons.badges(cv,'hud',event.camera,intro,widgetCenter-fullHud.layout.center*zoom,widgetTop,zoom);
   if(pulse>0){
    const g=fullHud.layout;
    cv.arc(widgetCenter+(g.signX-g.center)*zoom,widgetTop+g.signY*zoom,33*zoom,35*zoom,0,360,[211,44,54,pulse]);
   }
  }else{
   this.pixels=null;
   const line=(s,y,size,color)=>text.draw(cv.d,cv.w,cv.h,K,s,width/2,y,size*fit.width/264,color,{align:'center',maxWidth:fit.width-4});
   if(status==='off')line('КОНТРОЛЬ ВЫКЛЮЧЕН',117,23,[207,216,224]);
   else if(status)line(gpsMessage(status),117,23,[255,205,74]);
   else{
    if(velocity!==null)line(velocity+' КМ/Ч',100,42,[245,249,252]);
    line('ВПЕРЕДИ НЕТ КАМЕР',velocity===null?117:157,22,[207,216,224]);
   }
  }
  this.base=base;
  this.lastDraw=now;
  for(const instance of big)widget.image(instance.spawnId,cv);
 }
}
module.exports={RadarWidget};
