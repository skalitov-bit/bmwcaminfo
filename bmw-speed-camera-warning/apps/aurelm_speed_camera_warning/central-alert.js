'use strict';
const text=require('./cluster-text');
const {gpsMessage}=require('./gps-message');
const {policeKind,iconFor}=require('./point-kind');
const {drawSelection}=require('./screen-style');
const {monotonicMs}=require('./ring-pulse');
const {hudLabels}=require('./camera-label');
const controls=require('./control-intro'),icons=require('./control-canvas');
const WHITE=[245,249,252],MUTED=[169,190,207],RED=[211,44,54];
const BANNER_ANIMATION_MS=2400;
const SIGN_DIAMETER=108,SIGN_STEP=SIGN_DIAMETER+16;
// Slide a fixed transparent-ended highlight. Never register a new ramp per frame.
const GLOW=Array.from({length:15},(_,i)=>RED.concat(Math.round(36*Math.pow((1-Math.cos(2*Math.PI*i/14))/2,4))));
function drawCentralAlert(cv,event,fallbackSpeed,bounds,animationMs,drawAction){
 const original=cv,native=cv.recording===true;
 const k=bounds?bounds.w/1456:1;
 if(bounds){
  const target=cv,ox=bounds.x-72*k,oy=bounds.y-86*k;
  const scaled={
   circle:(x,y,r,c)=>target.circle(ox+x*k,oy+y*k,r*k,c),
   blit:(img,x,y)=>target.blit(img,ox+x*k,oy+y*k)
  };
  cv=scaled;
 }
 const e=event,c=e.camera||{},police=policeKind(c)||require('./notification-types').hazardKind(c),x=72,y=86,w=1456,h=174;
 const measured=e.useAverage?e.averageKmh:Number.isFinite(e.speedKmh)?e.speedKmh:fallbackSpeed;
 const speed=Number.isFinite(measured)?Math.round(measured):null;
 const limit=!police&&Number.isFinite(c.limit)&&c.limit>0?c.limit:null;
 const speeding=!police&&(e.type==='speeding'||e.speeding===true);
 const gw=Math.ceil(w*k),gh=Math.ceil(h*k),glyphs=native?null:{w:gw,h:gh,d:Buffer.alloc(gw*gh*4)};
 const label=(value,l,t,size,color,maxWidth,align)=>native?require('./hud-canvas').text(original,value,(bounds?bounds.x:x)+l*k,(bounds?bounds.y:y)+t*k,size*k,color,{maxWidth:maxWidth*k,align}):text.draw(glyphs.d,gw,gh,1,value,l*k,t*k,size*k,color,{maxWidth:maxWidth*k,align});
 const bx=bounds?bounds.x:x,by=bounds?bounds.y:y,bw=Math.round(w*k),bh=Math.round(h*k);
 drawSelection(original,bx,by,bw,bh);
 // The adjacent copy wraps at the opposite edge. Both ends are transparent.
 const now=Number.isFinite(animationMs)?animationMs:monotonicMs();
 const phase=(now/BANNER_ANIMATION_MS)%1;
 const start=bx+4,span=bw-4,offset=(phase-.5)*span;
 for(const shift of [offset,offset<0?offset+span:offset-span]){
  if(Math.abs(shift)>=span)continue;
  original.rampRect(start,by+1,span,bh-2,0,GLOW,start+shift,span);
 }
 // The centre screen has enough room for every active control at full size.
 const bits=controls.mask(c),ids=[0,1,2].filter(id=>bits&(1<<id));
 const hasSigns=ids.length>0,signX=hasSigns?944:786;
 const firstX=signX-ids.length*SIGN_STEP;
 const textWidth=Math.min(510,firstX-SIGN_DIAMETER/2-20-194);
 if(!police)icons.housing(original,'central',bx,by,k);
 else iconFor(c).drawCanvas(original,bx+23*k,by+29*k,140*k,116*k,[234,242,248]);
 ids.forEach((id,i)=>icons.controlSign(original,id,bx+(firstX+i*SIGN_STEP)*k,by+h/2*k,SIGN_DIAMETER*k));
 const titles=hudLabels(c);
 label(titles.control,194,13,30,WHITE,textWidth);
 if(titles.model)label(titles.model,194,48,26,MUTED,textWidth);
 const prefix=e.phase==='section'?'ДО КОНЦА ':e.phase==='rear'?'ЗА КАМЕРОЙ ':'ЧЕРЕЗ ';
 label(prefix+Math.max(0,Math.round(e.distanceM||0))+' М',194,90,46,speeding?RED:[255,205,74],textWidth);
 if(e.useAverage)label(e.partialSection?'СРЕДНЯЯ С МОМЕНТА ПОДКЛЮЧЕНИЯ':'СРЕДНЯЯ НА УЧАСТКЕ',194,146,18,MUTED,510);
 // On the interactive map the sign itself supplies the limit. Reserve
 // a fixed right-hand column for the action without shrinking the banner.
 const speedX=drawAction?1106:hasSigns?1316:1265,speedWidth=drawAction?202:hasSigns?232:290;
 const titleY=(h-text.capHeight(26)-12-text.capHeight(46))/2;
 const valueY=titleY+text.capHeight(26)+12;
 if(limit!==null){
  // Same 32:26 outer/inner radius ratio and foreground as HUD/KOMBI, enlarged.
  cv.circle(x+signX,y+h/2,SIGN_DIAMETER/2,'#d32c36');
  cv.circle(x+signX,y+h/2,SIGN_DIAMETER/2*26/32,'#ffffff');
  const size=text.fittedSize(String(limit),54,74);
  label(String(limit),signX,h/2-text.capHeight(size)/2,size,[20,29,38],74,'center');
  if(!drawAction){
   const captionX=signX+(hasSigns?72:78);
   label('ОГРАНИЧЕНИЕ',captionX,hasSigns?titleY:30,24,MUTED,hasSigns?160:211);
   label('КМ/Ч',captionX,hasSigns?valueY:74,30,WHITE,hasSigns?160:211);
  }
 }else if(!police){
  if(drawAction){
   label('ЛИМИТ',signX,44,26,MUTED,110,'center');
   label('Н/Д',signX,84,38,WHITE,110,'center');
  }else{
   label('ЛИМИТ',signX-38,35,32,MUTED,hasSigns?246:320);
   label('НЕ УКАЗАН',signX-38,80,30,MUTED,hasSigns?246:320);
  }
 }
 if(speeding){
  label('ПРЕВЫШЕНИЕ',speedX,titleY,26,WHITE,speedWidth,'center');
  const excess=speed!==null&&limit!==null?'+'+Math.max(0,speed-limit)+' КМ/Ч':'НЕТ ДАННЫХ';
  label(excess,speedX,valueY,46,WHITE,speedWidth,'center');
 }else{
  const centered=hasSigns||drawAction,left=centered?speedX:1120,align=centered?'center':'left';
  label(e.useAverage?'СРЕДНЯЯ':'СКОРОСТЬ',left,centered?titleY:28,26,MUTED,speedWidth,align);
  label(speed!==null?speed+' КМ/Ч':'НЕТ ДАННЫХ',left,centered?valueY:71,44,WHITE,speedWidth,align);
 }
 if(e.accuracyDegraded&&!e.estimated)label(gpsMessage('degraded'),drawAction?934:1050,146,18,[255,205,74],drawAction?530:660,'center');
 if(!native)cv.blit(glyphs,x,y);
 if(drawAction)drawAction({x:bx+Math.round(1222*k),y:by+10,w:Math.round(220*k),h:bh-20});
}
module.exports={drawCentralAlert,BANNER_ANIMATION_MS};
