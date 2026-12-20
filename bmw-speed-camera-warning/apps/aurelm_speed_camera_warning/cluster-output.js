'use strict';
const slot=require('./kombi-slot');
const { ClusterRender } = require('./cluster_render_client');
const {hudLabels}=require('./camera-label');
const {gpsMessage}=require('./gps-message');
// Two-times supersampling retains antialiasing at the same on-screen size.
// At 4x, both displays use 15.5 MiB of cluster-render's GLOBAL 16 MiB
// image budget (two RGBA copies), leaving almost no room for other clients.
const W=420,H=116,S=2,IW=W*S,IH=H*S;
const RING_SIZE=84,RING_PIXELS=RING_SIZE*S;
const ALERT_RED=[211,44,54,255]; // Same red as the speed-limit sign (#D32C36).
const {FULL,FONT,fit}=require('./hud-compact');
const HUD_LAYOUT={textX:FULL.center-FULL.width/2,textWidth:FULL.width,gap:FULL.gap};
// The dots in РАСЧЁТНО / НЕТ GPS and other accented glyphs may reach
// above the footer baseline. Keep its patch separate from the distance patch.
const DISTANCE_RECT={x:(HUD_LAYOUT.textX-1)*S,y:51*S,w:(HUD_LAYOUT.textWidth+2)*S,h:33*S};
const KOMBI_DISTANCE_RECT={x:153*S,y:53*S,w:114*S,h:36*S};
const FOOTER_RECT={x:112*S,y:90*S,w:196*S,h:26*S};
const HUD_FOOTER_RECT={x:0,y:84*S,w:IW,h:32*S};
// Matching 64px side slots, centred in the free areas beside the text.
const KOMBI_ICONS={left:117,right:303,y:H/2,size:64};
// cluster-render PROTOCOL v1: alert is above overlay; z is bounded to 1000.
// Equal-priority layers use creation order: create the ring AFTER the card.
// Keep both non-exclusive: priority must not suspend unrelated display layers.
// This is priority within cluster-render, not an override of BMW slot locks.
// Let cluster-render yield the HUD to BMW lists (recent calls, media) and
// pop-ups. Both the card and the ring must agree, even during a pulse.
const ALERT_LAYER={klass:'alert',z:1000,exclusive:false,contend:false,yield:true,guide_hold:false};
// Only the KOMBI map needs to take over from stock content. PANEL stays cooperative.
const MAP_LAYER=Object.assign({},ALERT_LAYER,{contend:true,yield:false});
const kombiBackplate=require('./kombi-backplate');
// Bottom-centre of the advertised map canvas, not the whole-panel popup.
// Physical alignment with the OEM belt area still needs on-car verification.
const OUTPUT_RECT={map:{x:331,y:355},hud:{x:190,y:182}};
const {normalize:normalizeHudPosition}=require('./hud-position');
const clusterText=require('./cluster-text');
const compactHud=require('./hud-compact');
const banner=require('./banner-text');
const MODEL_WIDTH=118;
// At 18 px the widest model (МУЛЬТАРАДАР) occupies 117.84 px in this atlas.
// Keep this independent of the language selected at module load.
const MODEL_SIZE=Math.min(FONT.model,18);
const stripe=require('./hud-stripe');
const controls=require('./control-intro');
const {policeKind,iconFor}=require('./point-kind');
const noLimit=c=>!!policeKind(c)||!!require('./notification-types').hazardKind(c);
const {PULSE,pulseOpacity,monotonicMs}=require('./ring-pulse');
// Use the same sign centre on creation, redraw and position/format changes.
function ringGeometry(target,banner,e){
 const short=target==='hud'&&banner==='short';
 const cx=target==='map'?KOMBI_ICONS.right:short?compactHud.GEOMETRY.signX:hudGeometry(e).signX;
 const cy=target==='map'?KOMBI_ICONS.y:short?compactHud.GEOMETRY.signY:FULL.signY;
 return {x:cx-RING_SIZE/2,y:cy-RING_SIZE/2,w:RING_SIZE,h:RING_SIZE};
}
function hudLayerGeometry(position,e){
 const card=position.banner==='short'?compactHud.GEOMETRY:{W,H,IW,IH},k=position.scale/100;
 const ring=ringGeometry('hud',position.banner,e);
 return {card:{x:position.x,y:position.y,w:card.W*k,h:card.H*k},
  ring:{x:position.x+ring.x*k,y:position.y+ring.y*k,w:ring.w*k,h:ring.h*k}};
}
function shouldBlink(e){
 if(e&&e.estimated)return false;
 const c=e&&e.camera||{},limit=c.limit;
 const speed=e&&(e.useAverage?e.averageKmh:Number.isFinite(e.measuredSpeedKmh)?e.measuredSpeedKmh:e.speedKmh);
 return !noLimit(c)&&c.camera_family!=='dummy'&&(!c.averageControl||e.useAverage)&&
  Number.isFinite(limit)&&limit>0&&Number.isFinite(speed)&&speed-limit>20;
}
function makeRing(){
 const px=Buffer.alloc(RING_PIXELS*RING_PIXELS*4);
 for(let y=0;y<RING_PIXELS;y++)for(let x=0;x<RING_PIXELS;x++){
  const d=Math.hypot(x+.5-RING_PIXELS/2,y+.5-RING_PIXELS/2);
  const coverage=Math.max(0,Math.min(1,35*S-d,d-33*S));
  if(coverage){const i=(y*RING_PIXELS+x)*4;px[i]=ALERT_RED[0];px[i+1]=ALERT_RED[1];px[i+2]=ALERT_RED[2];px[i+3]=Math.round(255*coverage);}
 }
 return px;
}
function rgba(r,g,b,a){return [r,g,b,a===undefined?255:a];}
function put(px,x,y,c){if(x<0||y<0||x>=IW||y>=IH)return;const i=(y*IW+x)*4;px[i]=c[0];px[i+1]=c[1];px[i+2]=c[2];px[i+3]=c[3];}
function rect(px,x,y,w,h,c){for(let yy=y*S;yy<(y+h)*S;yy++)for(let xx=x*S;xx<(x+w)*S;xx++)put(px,xx,yy,c);}
function circle(px,cx,cy,r,c){const rr=r*S,ccx=cx*S,ccy=cy*S;for(let y=Math.floor(ccy-rr-1);y<=Math.ceil(ccy+rr+1);y++)for(let x=Math.floor(ccx-rr-1);x<=Math.ceil(ccx+rr+1);x++){const dx=x+0.5-ccx,dy=y+0.5-ccy,d=Math.sqrt(dx*dx+dy*dy),coverage=Math.max(0,Math.min(1,rr+0.5-d));if(coverage>0){const a=Math.round(c[3]*coverage);put(px,x,y,[c[0],c[1],c[2],a]);}}}
function cameraIcon(px,c,centered,intro){
 if(controls.camera(c))return controls.drawCamera(px,IW,centered?'map':'hud',c,intro);
 const k=KOMBI_ICONS,w=centered?k.size:60,h=w*.825;
 const x=centered?k.left-w/2:FULL.cameraX,y=centered?k.y-h/2:FULL.cameraY;
 iconFor(c).drawPixels(px,IW,IH,x*S,y*S,w*S,h*S,[245,249,252]);
}
function hudGeometry(e){
 const width=HUD_LAYOUT.textWidth,signX=HUD_LAYOUT.textX+width+HUD_LAYOUT.gap+32;
 // Centre every text row on the same axis as the progress stripe.
 const titleCenter=HUD_LAYOUT.textX+width/2;
 return {signX,titleCenter,stripeWidth:FULL.stripeWidth,stripeLeft:titleCenter-FULL.stripeWidth/2,textWidth:width,
  distanceRect:{x:DISTANCE_RECT.x,y:DISTANCE_RECT.y,w:Math.ceil(width+2)*S,h:DISTANCE_RECT.h}};
}
function distancePixels(e,buffer,centered){
 const r=centered?KOMBI_DISTANCE_RECT:hudGeometry(e).distanceRect,px=buffer||Buffer.alloc(r.w*r.h*4);px.fill(0);
 const red=!noLimit(e.camera)&&e.type==='speeding';
 clusterText.draw(px,r.w,r.h,S,banner.distance(e.distanceM),r.w/S/2,2,FONT.distance,red?ALERT_RED:rgba(255,205,74),fit(HUD_LAYOUT.textWidth,{preserveCase:true}));
 return px;
}
function baseFooter(e){
 const red=!noLimit(e.camera)&&e.type==='speeding',white=rgba(245,249,252);
 if(e.estimated)return {text:gpsMessage('reserve'),color:white};
 if(e.useAverage&&Number.isFinite(e.averageKmh))return {text:(e.partialSection?'ЧАСТ. СРЕДНЯЯ ':'СРЕДНЯЯ ')+Math.round(e.averageKmh),color:red?ALERT_RED:white};
 if(e.phase==='section'||e.phase==='rear')return {text:(e.phase==='section'?'УЧАСТОК':'ПОСЛЕ')+(red?' / ПРЕВЫШЕНИЕ':''),color:red?ALERT_RED:white};
 return {text:red?'ПРЕВЫШЕНИЕ':'',color:red?ALERT_RED:white};
}
function footer(e){const g=hudGeometry(e);return Object.assign(baseFooter(e),{notice:e.accuracyDegraded&&!e.estimated?gpsMessage('degraded'):'',hudCenter:g.titleCenter,hudSignLeft:g.signX-32});}
function footerRegions(value,centered){
 if(centered)return [FOOTER_RECT];
 // The raised caption shares vertical space with the bottom of the sign.
 // Never erase sign pixels when replacing only the footer.
 // The lower left ring extends below the camera housing to x=78.5.
 return [{x:DISTANCE_RECT.x,y:84*S,w:DISTANCE_RECT.w,h:15*S},{x:80*S,y:99*S,w:192*S,h:17*S}];
}
function footerPatches(value,buffer,centered){
 const full=footerPixels(value,buffer,centered),origin=centered?FOOTER_RECT:HUD_FOOTER_RECT,rects=footerRegions(value,centered);
 if(centered)return {rects,pixels:full};
 const pixels=Buffer.alloc(rects.reduce((sum,r)=>sum+r.w*r.h*4,0));let offset=0;
 rects.forEach(r=>{for(let y=0;y<r.h;y++){const start=((r.y-origin.y+y)*origin.w+r.x-origin.x)*4;full.copy(pixels,offset,start,start+r.w*4);offset+=r.w*4;}});
 return {rects,pixels};
}
function footerPixels(value,buffer,centered){
 const r=centered?FOOTER_RECT:HUD_FOOTER_RECT,px=buffer||Buffer.alloc(r.w*r.h*4);px.fill(0);
 const x=(centered?W/2:value.hudCenter)-r.x/S;
 const gps=value.text.indexOf('🛰')===0,textY=!centered?87:gps?96:91;
 const statusWidth=centered?(gps?r.w/S:168):HUD_LAYOUT.textWidth;
 if(value.text){
  // A long single-line status can use the space beneath the icons. When
  // a GPS note needs that line, keep both messages in their own rectangles.
  const below=!centered&&!value.notice&&(gps||clusterText.width(value.text,FONT.status)>statusWidth);
  const width=below?192:statusWidth;
  const caption=banner.status(value.text,FONT.status,width);
  clusterText.draw(px,r.w,r.h,S,caption,x,(below?101:textY)-r.y/S,FONT.status,value.color,fit(width));
 }
 if(value.notice)clusterText.draw(px,r.w,r.h,S,value.notice,x,105-r.y/S,FONT.notice,rgba(255,205,74),{align:'center',maxWidth:168});
 return px;
}
// Key the pixels, not camera identity or raw speed: equal visible content
// needs no new icon/sign/title rendering. Keep only keys, not full-frame copies.
function staticFrameKey(e){
 const c=e.camera||{},titles=hudLabels(c),police=!!noLimit(c),limit=Number(c.limit);
 return JSON.stringify([require('./i18n').language(),controls.mask(c),titles.control,titles.model,police,!police&&Number.isFinite(limit)&&limit>0?limit:null,!police&&e.type==='speeding',hudGeometry(e).signX]);
}
function fullHudStripe(px,e){
 const g=hudGeometry(e);
 stripe.draw(px.slice(g.stripeLeft*S*4),IW,g.stripeWidth*S,5*S,e);
}
function makeFrame(e,centered,intro=false){
 const layout=hudGeometry(e);
 const px=Buffer.alloc(IW*IH*4),white=rgba(245,249,252),muted=rgba(169,190,207);
 const label=(value,x,y,size,color,options)=>clusterText.draw(px,IW,IH,S,value,x,y,size,color,options);
 // Preserve transparency so OEM cluster information remains visible around the card.
 if(!centered)fullHudStripe(px,e);
 cameraIcon(px,e.camera,centered,intro);
 const titles=hudLabels(e.camera);
 // The top row sits above the sign: use its full width without shrinking type.
 // Above the icons the cluster has 182 px clear between its shoulders.
 const center=centered?W/2:layout.titleCenter,titleWidth=centered?182:layout.stripeWidth;
 label(banner.title(titles.control,FONT.title,titleWidth),center,centered?8:11,FONT.title,white,fit(titleWidth));
 if(titles.model){
  label(banner.model(titles.model,MODEL_SIZE,MODEL_WIDTH),center,centered?32:33,MODEL_SIZE,muted,fit(MODEL_WIDTH));
 }
 const r=centered?KOMBI_DISTANCE_RECT:layout.distanceRect,dp=distancePixels(e,null,centered);
 for(let row=0;row<r.h;row++)dp.copy(px,((r.y+row)*IW+r.x)*4,row*r.w*4,(row+1)*r.w*4);
 const limit=noLimit(e.camera)?NaN:Number(e.camera&&e.camera.limit);
 const signX=centered?KOMBI_ICONS.right:layout.signX,signY=centered?KOMBI_ICONS.y:FULL.signY;
 if(Number.isFinite(limit)&&limit>0){
  circle(px,signX,signY,32,ALERT_RED);circle(px,signX,signY,26,rgba(255,255,255));
  banner.limit(px,IW,IH,S,signX,signY,limit,FONT.limit);
 }else if(!noLimit(e.camera)){
  if(centered)label('ЛИМИТ Н/Д',signX,signY-clusterText.capHeight(FONT.unknown)/2,FONT.unknown,muted,fit(64));
  else compactHud.unknownLimit(px,IW,IH,signX,signY);
 }
 const patches=footerPatches(footer(e),null,centered);let offset=0;
 patches.rects.forEach(fr=>{for(let row=0;row<fr.h;row++){patches.pixels.copy(px,((fr.y+row)*IW+fr.x)*4,offset,offset+fr.w*4);offset+=fr.w*4;}});
 return px;
}
function makeGpsFrame(status,centered,stripeWidth){
 const px=Buffer.alloc(IW*IH*4),yellow=rgba(255,205,74);
 const message=gpsMessage(status==='reserve'?'lost':status);
 clusterText.draw(px,IW,IH,S,message,centered?W/2:FULL.center,98,FONT.status,yellow,{align:'center',maxWidth:260});
 return px;
}
class CameraClusterOutput{
 constructor(options){
  const o=options||{};this.log=o.log||function(){};this.mode=o.mode||'kombi';this.cr=null;this.layers={};this.rings={};this.backplate=null;this.backplateLayout='';this.blinkTimer=null;this.blinkOn=false;this.current=null;this.hideTimer=null;this.missingTimer=null;this.closed=false;
  this.onControlFrame=o.onControlFrame;
  this.introEnabled=o.controlIntro!==false;this.intro=null;this.introTimer=null;this.introKey=null;
  this.now=o.now||monotonicMs;this.blinkStarted=0;this.blinkOpacity=-1;this.gpsStatus='';
  this.frameKey=null;this.footerKey=null;
  this.kombiTransparency=kombiBackplate.normalizeTransparency(o.kombiTransparency);
  this.kombiShape=kombiBackplate.normalizeShape(o.kombiShape);
  this.kombiPositions=Object.assign({},o.kombiPositions);
  this.kombiTarget=slot.target(o.kombiTarget);this.panelUnavailable=false;
  this.hudPosition=normalizeHudPosition(o.hudPosition);this.clientName=o.clientName||'aurelm_speed_camera_warning';
  this.hudStripeWidth=Math.round(hudGeometry({distanceM:300}).stripeWidth);
  if(this.mode==='off')return;
  this._connect();
 }
 _connect(){
  this.slotVerified=false;
  try{
   const cr=this.cr=new ClusterRender(this.clientName);
   cr.on('ready',()=>{
    if(cr!==this.cr)return;
    this.log('CLUSTER_RENDER_READY backend='+cr.backend+' targets='+cr.targets);
    this._checkRoute();this._makeLayers();
    if(this.current)this._draw(this.current);else this._drawGpsStatus();
   });
   cr.on('status',text=>{
    if(cr!==this.cr||!cr.ready||!slot.custom(this.kombiTarget))return;
    const route=slot.binding(text,this.kombiTarget);
    this.slotRoute=route;
    if(this.slotVerified===route.verified)return;
    this.slotVerified=route.verified;
    if(!this.slotVerified){this.panelUnavailable=true;this._dropKombi();return;}
    this._makeLayers();
    if(this.current)this._draw(this.current);else this._drawGpsStatus();
   });
   this.cr.on('target',(name,state,holder,reason,guideDisabled,disabled)=>this.log('CLUSTER_RENDER_TARGET '+name+' '+state+(holder?' holder='+holder:'')+(reason?' '+reason:'')+' guide_disabled='+!!guideDisabled+' disabled='+!!disabled));
   this.cr.on('layer',(ref,state,reason)=>this.log('CLUSTER_RENDER_LAYER '+ref+' '+state+(reason?' '+reason:'')));
   this.cr.on('refused',(op,ref,reason)=>this.log('CLUSTER_RENDER_REFUSED '+op+' '+reason));
   cr.on('disconnected',()=>{
    if(cr!==this.cr)return;
    this.log('CLUSTER_RENDER_DISCONNECTED');
    // The client replays cached layers BEFORE the next ready event.
    if(slot.custom(this.kombiTarget)){this._dropKombi();this._checkRoute();}
   });
   cr.connect();
  }catch(e){this.log('CLUSTER_RENDER_INIT_FAILED '+String(e&&e.message||e));this.cr=null;}
 }
 _checkRoute(){
  this.slotRoute=null;this.slotVerified=false;
  this.panelUnavailable=slot.custom(this.kombiTarget);
  if(this.panelUnavailable&&this.cr&&this.cr.ready)this.cr.status();
 }
 _dropKombi(){
  if(this.cr)for(const ref of [this.rings.map,this.layers.map,this.backplate])if(ref)this.cr.drop(ref);
  delete this.rings.map;delete this.layers.map;this.backplate=null;this.backplateLayout='';
  this.frameKey=null;this.footerKey=null;
 }
 kombiLayout(){
  return kombiBackplate.layout(this.cr&&this.cr.targets,this.kombiTarget,this.kombiPositions[this.kombiTarget]);
 }
 setKombiPosition(target,position){
  this.kombiPositions[target]=position;
  if(target===this.kombiTarget&&this.cr&&this.cr.ready)this._makeLayers();
 }
 setKombiTarget(value){
  const next=slot.target(value);
  if(next===this.kombiTarget)return;
  this._dropKombi();this.kombiTarget=next;this._checkRoute();
  if(this.current)this._draw(this.current);else this._drawGpsStatus();
 }
 _makeLayers(){
  if(!this.cr||!this.cr.ready)return;
  const targets=this.mode==='both'?(this.kombiTarget!=='map'?['hud','map']:['map','hud']):[this.mode==='hud'?'hud':'map'];
  targets.forEach(target=>{
   // 'map' remains the logical KOMBI key for dirty updates. Only the wire
   // target changes. The HUD keeps its original references and pulse clock.
   if(target==='map'&&slot.custom(this.kombiTarget)&&!this.slotVerified)return;
   const wire=target==='map'?(this.kombiTarget==='map'?'map':'panel'):'hud';
   const backing=target==='map'?this.kombiLayout():null;
   if(wire==='panel'&&!backing.reported){
    if(!this.panelUnavailable)this.log('KOMBI_PANEL_UNAVAILABLE targets='+this.cr.targets);
    this.panelUnavailable=true;if(this.layers.map||this.backplate||this.rings.map)this._dropKombi();
    return;
   }
   if(backing)this.panelUnavailable=false;
   const opts=wire==='map'?MAP_LAYER:ALERT_LAYER;
   const pos=target==='hud'?this.hudPosition:{x:backing.contentX,y:backing.contentY};
   const card=target==='hud'&&this.hudPosition.banner==='short'?compactHud.GEOMETRY:{W,H,IW,IH},ring=ringGeometry(target,this.hudPosition.banner,this.current);
   const hud=target==='hud'?hudLayerGeometry(this.hudPosition,this.current):null;
   if(backing&&!this.backplate){
    this.backplate=this.cr.image(Object.assign({},opts,{target:wire,x:backing.x,y:backing.y,w:backing.w,h:backing.h,iw:backing.iw,ih:backing.ih,sampling:'bilinear',visible:false,opacity:1}));
    if(this.backplate){
     this.kombiProgress=this.current?stripe.fraction(this.current):0;
     this.kombiColor=stripe.color(this.current);
     this.cr.pixels(this.backplate,null,this._backplatePixels());
    }
   }
   if(!this.layers[target]){
   this.frameKey=null;
   const ref=this.cr.image(Object.assign({},opts,{target:wire,x:pos.x,y:pos.y,w:card.W,h:card.H,iw:card.IW,ih:card.IH,sampling:'bilinear',visible:false,opacity:1},hud?hud.card:{}));
   if(ref){this.layers[target]=ref;this.log('CLUSTER_RENDER_LAYER_CREATED target='+wire+' ref='+ref+' x='+pos.x+' y='+pos.y+' size='+card.W+'x'+card.H+' class=alert z=1000 exclusive=0 contend='+Number(opts.contend)+' yield='+Number(opts.yield)+' guide_hold=0');}else this.log('CLUSTER_RENDER_LAYER_CREATE_FAILED target='+wire);
   }
   if(this.layers[target]&&!this.rings[target]){
    const ref=this.cr.image(Object.assign({},opts,{target:wire,x:pos.x+ring.x,y:pos.y+ring.y,w:ring.w,h:ring.h,iw:RING_PIXELS,ih:RING_PIXELS,sampling:'bilinear',visible:false,opacity:0},hud?hud.ring:{}));
    if(ref){this.rings[target]=ref;this.cr.pixels(ref,null,makeRing());}
   }
   if(backing){
    const key=[backing.width,backing.height,backing.x,backing.y].join('/');
    if(key!==this.backplateLayout){
     this.backplateLayout=key;
     if(this.backplate)this.cr.set(this.backplate,{x:backing.x,y:backing.y});
     if(this.layers.map)this.cr.set(this.layers.map,{x:pos.x,y:pos.y});
     if(this.rings.map)this.cr.set(this.rings.map,{x:pos.x+ring.x,y:pos.y+ring.y});
     this.log('KOMBI_BOTTOM_BANNER target='+wire+' canvas='+key+' reported='+backing.reported+' content='+pos.x+','+pos.y+' backing='+backing.x+','+backing.y+' size='+backing.w+'x'+backing.h);
    }
   }
  });
 }
 _stopIntro(){
  if(this.introTimer!==null)clearTimeout(this.introTimer);
  this.introTimer=null;this.intro=null;
 }
 _prepareIntro(e){
  if(!this.introEnabled)return;
  const bits=controls.mask(e.camera),key=e.camera.id+':'+bits;
  if(this.introKey===key)return;
  this.introKey=key;
  if(this.intro){this._stopIntro();this.frameKey=null;}
  const sample=controls.sample(e,this.now());
  if(!sample)return;
  this.frameKey=null;
  const intro=this.intro=new controls.Intro(bits,e.controlStartedAt);
  const tick=()=>{
   if(this.intro!==intro||this.closed||!this.current)return;
   const elapsed=this.now()-intro.started;
   if(elapsed>=intro.end){
    this._stopIntro();this.frameKey=null;
    this._draw(this.current);
    if(this.onControlFrame)this.onControlFrame();
    return;
   }
   if(this.cr&&this.cr.ready)intro.update(elapsed,(target,rect,data)=>{
    if(this.layers[target])this.cr.pixels(this.layers[target],[rect],data);
   });
   this.introTimer=setTimeout(tick,Math.min(controls.FRAME,intro.end-elapsed));
   if(this.onControlFrame)this.onControlFrame();
  };
  this.introTimer=setTimeout(tick,Math.min(controls.FRAME,intro.end-sample.ms));
 }
 _draw(e){
  if(!this.cr||!this.cr.ready)return;
  this._makeLayers();
  this._prepareIntro(e);
  const key=staticFrameKey(e)+this.hudPosition.banner,status=footer(e),statusKey=JSON.stringify(status);
  if(this.frameKey!==key){
   this.hudStripeWidth=Math.round(hudGeometry(e).stripeWidth);
   this.lastDistance=Math.max(0,Math.round(e.distanceM||0));this.lastStripe=stripe.fraction(e);
   this._updateKombiStripe(this.lastStripe);
   const short=this.hudPosition.banner==='short',intro=this.intro;
   const frame=this.layers.hud?(short?compactHud.frame(e,status,this.hudPosition.stripe,!!intro):makeFrame(e,false,!!intro)):null;
   const map=this.layers.map?makeFrame(e,true,!!intro):null;
   if(intro){
    const elapsed=this.now()-intro.started;
    if(frame)intro.attach('hud',short?'short':'hud',frame,short?compactHud.GEOMETRY.IW:IW,elapsed);
    if(map)intro.attach('map','map',map,IW,elapsed);
   }
   if(this.rings.hud)this.cr.set(this.rings.hud,hudLayerGeometry(this.hudPosition,e).ring);
   this._sendFrames(frame,true,map);
   this.frameKey=key;
  }else{
   if(this.footerKey!==statusKey)Object.keys(this.layers).forEach(target=>{
    if(target==='hud'&&this.hudPosition.banner==='short'){this.compactFooterBuffer=compactHud.status(e,status,this.compactFooterBuffer);this.cr.pixels(this.layers.hud,[compactHud.FOOTER],this.compactFooterBuffer);return;}
    const bufferKey=target==='map'?'kombiFooterBuffer':'hudFooterBuffer';
    const r=target==='map'?FOOTER_RECT:HUD_FOOTER_RECT;
    if(!this[bufferKey])this[bufferKey]=Buffer.alloc(r.w*r.h*4);
    const patches=footerPatches(status,this[bufferKey],target==='map');
    this.cr.pixels(this.layers[target],patches.rects,patches.pixels);
   });
   this._uploadDistance(Math.max(0,Math.round(e.distanceM||0)));
  }
  this.footerKey=statusKey;
  this._syncBlink(e);
 }
 _sendFrames(frame,visible,kombiFrame,withoutBackplate){

  // KOMBI centres its text independently; HUD keeps its existing layout.
  // GPS cards already have centred text, but their old stripe is omitted on KOMBI.
  let mapFrame=kombiFrame||frame;
  if(!kombiFrame&&frame&&this.layers.map){mapFrame=this.layers.hud?Buffer.from(frame):frame;mapFrame.fill(0,0,IW*5*S*4);}
  if(frame&&this.layers.hud&&this.hudPosition.banner!=='short'&&!this.hudPosition.stripe)frame.fill(0,0,IW*5*S*4);
  // Request HUD first on firmware where PANEL shares the fallback scene ID.
  if(this.layers.hud){
   if(frame)this.cr.pixels(this.layers.hud,null,frame);
   this.cr.set(this.layers.hud,{visible:!!visible});
  }
  if(this.backplate)this.cr.set(this.backplate,{visible:!!visible&&!!this.layers.map&&!withoutBackplate});
  if(this.layers.map){
   if(mapFrame)this.cr.pixels(this.layers.map,null,mapFrame);
   this.cr.set(this.layers.map,{visible:!!visible});
  }
 }
 setGpsStatus(status){
  status=['searching','lost','reserve','unreliable','degraded'].indexOf(status)>=0?status:'';
  if(status===this.gpsStatus)return;
  this.gpsStatus=status;
  if(!this.current)this._drawGpsStatus();
 }
 _drawGpsStatus(){
  if(this.closed||this.current||!this.cr||!this.cr.ready)return;
  this.frameKey=null;this.footerKey=null;
  this._makeLayers();this._stopBlink();
  const frame=this.gpsStatus?(this.hudPosition.banner==='short'?compactHud.gps(this.gpsStatus):makeGpsFrame(this.gpsStatus,false,this.hudStripeWidth)):null;
  const mapFrame=this.gpsStatus&&this.layers.map?makeGpsFrame(this.gpsStatus,true):null;
  this._sendFrames(frame,!!frame,mapFrame,true);
 }
 setHudPosition(position){
  const previousStripe=this.hudPosition.stripe,previousBanner=this.hudPosition.banner;
  this.hudPosition=normalizeHudPosition(position);
  const p=this.hudPosition;
  if(previousBanner!==p.banner&&this.cr){
   // Image backing dimensions are immutable: replace only the HUD layers.
   ['layers','rings'].forEach(group=>{if(this[group].hud){this.cr.drop(this[group].hud);delete this[group].hud;}});
   this.frameKey=null;this.footerKey=null;this.distanceBuffer=null;this._makeLayers();
  }
  if(this.cr){const layout=hudLayerGeometry(p,this.current);if(this.layers.hud)this.cr.set(this.layers.hud,layout.card);if(this.rings.hud)this.cr.set(this.rings.hud,layout.ring);}
  if(previousStripe!==p.stripe||previousBanner!==p.banner){this.frameKey=null;if(this.current)this._draw(this.current);else this._drawGpsStatus();}
 }
 updateDistance(distanceM,estimated){
  if(!this.current||!Number.isFinite(distanceM))return;
  const distance=Math.max(0,Math.round(distanceM)),changed=!!this.current.estimated!==!!estimated;
  this.current.distanceM=distance;this.current.estimated=!!estimated;
  if(changed){this._draw(this.current);return;}
  this._uploadDistance(distance);
 }
 setKombiTransparency(value){
  const level=kombiBackplate.normalizeTransparency(value);
  if(level===this.kombiTransparency)return;
  this.kombiTransparency=level;
  this._refreshBackplate();
 }
 setKombiShape(value){
  const shape=kombiBackplate.normalizeShape(value);
  if(shape===this.kombiShape)return;
  this.kombiShape=shape;
  this._refreshBackplate();
 }
 _backplatePixels(){
  return kombiBackplate.makePixels(this.kombiProgress,this.kombiColor,this.kombiTransparency,this.kombiShape);
 }
 _refreshBackplate(){
  if(this.cr&&this.backplate)this.cr.pixels(this.backplate,null,this._backplatePixels());
 }
 _updateKombiStripe(progress){
  if(!this.backplate||!this.layers.map)return;
  const color=stripe.color(this.current);
  if(this.kombiProgress===progress&&this.kombiColor===color)return;
  const patch=kombiBackplate.stripePatch(progress,this.kombiStripeBuffer,color,this.kombiTransparency,this.kombiShape);
  this.kombiStripeBuffer=patch.px;
  this.cr.pixels(this.backplate,[patch.rect],patch.px);
  this.kombiProgress=progress;this.kombiColor=color;
 }
 _uploadDistance(distance){
  if(!this.cr||!this.cr.ready)return;
  const progress=stripe.fraction(this.current);
  const stripeChanged=this.layers.hud&&this.hudPosition.stripe&&progress!==this.lastStripe;
  // Phase changes (section start or rear hold) can change progress without
  // changing a digit. KOMBI also works in isolation or with the HUD stripe off.
  this._updateKombiStripe(progress);
  if(distance===this.lastDistance&&!stripeChanged)return;
  if(this.frameKey!==staticFrameKey(this.current)+this.hudPosition.banner){this._draw(this.current);return;}
  const digitsChanged=distance!==this.lastDistance;
  this.lastDistance=distance;this.lastStripe=progress;
  if(this.layers.map&&digitsChanged){
   this.kombiDistanceBuffer=distancePixels(this.current,this.kombiDistanceBuffer,true);
   this.cr.pixels(this.layers.map,[KOMBI_DISTANCE_RECT],this.kombiDistanceBuffer);
  }
  if(!this.layers.hud)return;
  // Pack both dirty rectangles in one update. No extra timer or image layer.
  const short=this.hudPosition.banner==='short',e=this.current;
  const r=short?compactHud.DISTANCE:DISTANCE_RECT;
  const bar={x:short?0:(FULL.center-FULL.stripeWidth/2)*S,y:0,w:(short?compactHud.GEOMETRY.stripeWidth:this.hudStripeWidth)*S,h:5*S};
  const bytes=r.w*r.h*4,total=bytes+bar.w*bar.h*4;
  if(!this.distanceBuffer||this.distanceBuffer.length!==total)this.distanceBuffer=Buffer.alloc(total);
  const rects=[];
  if(digitsChanged){
   const digits=this.distanceBuffer.slice(0,bytes);
   if(short)compactHud.distance(e,digits);else distancePixels(e,digits,false);
   rects.push(r);
  }
  if(stripeChanged){
   stripe.draw(this.distanceBuffer.slice(bytes),bar.w,bar.w,bar.h,e);
   rects.push(bar);
  }
  this.cr.pixels(this.layers.hud,rects,this.distanceBuffer.slice(digitsChanged?0:bytes,stripeChanged?total:bytes));
 }
 _setBlink(opacity,force){
  opacity=Math.round(Math.max(0,Math.min(1,opacity))*1000)/1000;
  if(!force&&opacity===this.blinkOpacity)return;
  this.blinkOpacity=opacity;this.blinkOn=opacity>0;
  if(this.cr)Object.keys(this.rings).forEach(target=>this.cr.set(this.rings[target],{visible:this.blinkOn,opacity}));
 }
 _stopBlink(){
  if(this.blinkTimer!==null)clearInterval(this.blinkTimer);this.blinkTimer=null;this._setBlink(0);this.blinkStarted=0;
 }
 _syncBlink(e){
  if(!shouldBlink(e)){this._stopBlink();return;}
  if(this.blinkTimer!==null){this._setBlink(pulseOpacity(this.now()-this.blinkStarted),true);return;}
  this.blinkStarted=this.now();this._setBlink(0,true);
  // Update only opacity of the cached overlay. Elapsed time avoids drift after delayed ticks.
  this.blinkTimer=setInterval(()=>{
   if(!this.current||this.closed||!shouldBlink(this.current)){this._stopBlink();return;}
   if(this.cr&&this.cr.ready)this._setBlink(pulseOpacity(this.now()-this.blinkStarted));
  },PULSE.frameMs);
 }
 show(event){
  if(!event||!event.camera||this.closed)return;
  if(slot.custom(this.kombiTarget)&&!this.slotVerified&&this.cr&&this.cr.ready)this.cr.status();
  // Start the shared animation even when the HUD/KOMBI renderer is off or connecting.
  const controlStartedAt=this.introEnabled?controls.start(event,this.current,this.now()):null;
  this.current=Object.assign({},event,{controlStartedAt,stripeStartM:stripe.start(event,this.current)});
  if(this.hideTimer)clearTimeout(this.hideTimer);
  if(this.missingTimer)clearTimeout(this.missingTimer);this.missingTimer=null;
  // Drive the centre display and widgets even without a cluster connection.
  if(this.onControlFrame)this._prepareIntro(this.current);
  this._draw(this.current);
  // Failsafe: clear stale alerts if GPS stops updating or the vehicle leaves the monitored segment.
  this.hideTimer=setTimeout(()=>this.clear(),45000);
 }
 sync(states){
  if(!this.current)return;
  // The manual output test uses a synthetic camera id that is intentionally
  // absent from the live road-guidance state map. Let its own 10s timer clear it.
  if(this.current.camera&&String(this.current.camera.id)==='camera-output-test'){
   this.log('CLUSTER_OUTPUT_SYNC_TEST_SKIP');
   return;
  }
  const state=states&&states[this.current.camera.id];
  if(!state){
   this._stopBlink();
   // GPS/state-machine updates can briefly omit a camera. Do not blank HUD/KOMBI
   // on the first missing sample; allow a short grace period for the next fix.
   if(!this.missingTimer){
    this.log('CLUSTER_OUTPUT_SYNC_MISSING camera='+this.current.camera.id+' grace_ms=10000');
    this.missingTimer=setTimeout(()=>{
     this.missingTimer=null;
     if(this.current)this.clear();
    },10000);
   }
   return;
  }
  if(this.missingTimer){clearTimeout(this.missingTimer);this.missingTimer=null;this.log('CLUSTER_OUTPUT_SYNC_RETURNED camera='+this.current.camera.id);}
  const distance=Math.max(0,Math.round(state.distanceM));
  const previousAverage=Number.isFinite(this.current.averageKmh)?Math.round(this.current.averageKmh):null;
  const nextAverage=Number.isFinite(state.averageKmh)?Math.round(state.averageKmh):null;
  const changed=this.current.phase!==state.phase||this.current.type!==(state.speeding?'speeding':'camera')||previousAverage!==nextAverage||this.current.useAverage!==state.useAverage||this.current.partialSection!==state.partialSection||!!this.current.accuracyDegraded!==!!state.accuracyDegraded;
  if((this.current.phase==='section')!==(state.phase==='section'))this.current.stripeStartM=Math.max(1,distance);
  Object.assign(this.current,{distanceM:distance,phase:state.phase,type:state.speeding?'speeding':'camera',speedKmh:state.speedKmh,measuredSpeedKmh:state.speedKmh,averageKmh:state.averageKmh,useAverage:state.useAverage,partialSection:state.partialSection,accuracyDegraded:!!state.accuracyDegraded});
  if(this.cr)this._syncBlink(this.current);
  if(Number.isFinite(distance)&&changed)this._draw(this.current);
  if(this.hideTimer)clearTimeout(this.hideTimer);
  this.hideTimer=setTimeout(()=>this.clear(),5000);
 }
 clear(){
  this._stopIntro();this.introKey=null;
  this.frameKey=null;this.footerKey=null;
  this._stopBlink();
  if(this.hideTimer)clearTimeout(this.hideTimer);this.hideTimer=null;
  if(this.missingTimer)clearTimeout(this.missingTimer);this.missingTimer=null;this.current=null;
  if(this.cr)Object.keys(this.layers).forEach(target=>this.cr.set(this.layers[target],{visible:false}));
  if(this.cr&&this.backplate)this.cr.set(this.backplate,{visible:false});
  this._drawGpsStatus();
 }
 // Only the parking test may recreate our idle image layers.
 coldBanners(){
  if(!this.cr||!this.cr.ready||this.current||this.closed)return false;
  this._stopBlink();this._stopIntro();
  for(const ref of [this.rings.hud,this.rings.map,this.layers.hud,this.layers.map,this.backplate])
   if(ref)this.cr.drop(ref);
  this.rings={};this.layers={};this.backplate=null;this.backplateLayout='';
  this.frameKey=null;this.footerKey=null;this._makeLayers();
  return true;
 }
 setMode(mode){
  mode=String(mode||'kombi');if(['kombi','hud','both','off'].indexOf(mode)<0)return;
  if(mode===this.mode)return;this.clear();if(this.cr)this.cr.close();this.cr=null;this.layers={};this.rings={};this.backplate=null;this.backplateLayout='';this.mode=mode;
  this.slotVerified=false;this.slotRoute=null;
  if(mode!=='off')this._connect();
 }
 close(){this.closed=true;this.clear();if(this.cr)this.cr.close();this.cr=null;}
}
const fullHud={IW,H,S,layout:FULL,frame:makeFrame,distanceRect:DISTANCE_RECT,distancePixels,drawStripe:fullHudStripe,shouldBlink};
module.exports={CameraClusterOutput,footer,staticFrameKey,fullHud};
