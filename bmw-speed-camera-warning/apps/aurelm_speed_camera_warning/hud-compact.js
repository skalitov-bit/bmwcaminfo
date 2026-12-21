'use strict';
// Fixed geometry shared by complete frames and the 10 Hz numeric patch.
const text=require('./cluster-text'),{hudLabels}=require('./camera-label');
const {iconFor,policeKind}=require('./point-kind');
const banner=require('./banner-text');
const controls=require('./control-intro');
const {gpsMessage}=require('./gps-message');
const W=244,H=227,S=2,IW=W*S,IH=H*S;
const WHITE=[245,249,252,255],RED=[211,44,54,255],GOLD=[255,205,74,255];
// Fixed anchors in logical HUD pixels. The active scale is applied to the layer.
const FULL={center:176,width:112,gap:5,signY:65,cameraY:40,stripeWidth:252};
FULL.cameraX=FULL.center-FULL.width/2-FULL.gap-60;
FULL.signX=FULL.center+FULL.width/2+FULL.gap+32;
const FONT={title:21.6,shortTitle:22.8,model:19.2,distance:38.4,shortDistance:42,limit:38.4,unknown:13.2,status:14.4,notice:10.8,shortNotice:13.2};
function fit(maxWidth,options){return Object.assign({align:'center',maxWidth},options);}
// Leave the fully opened speed badge above the 10 Hz distance patch.
const DISTANCE={x:20*S,y:112*S,w:160*S,h:35*S};
const FOOTER={x:0,y:147*S,w:224*S,h:43*S};
// Match the full HUD: 60 x 49.5 px icon, 64 px speed sign, ~2 px stroke.
// Clear that same stroke width
// around the overlapping sign, retaining alpha rather than painting black.
const GEOMETRY={W,H,IW,IH,signX:130,signY:68,signRadius:32,signGap:2,cameraCenter:100,cameraX:70,cameraY:43,cameraWidth:60,cameraHeight:49.5,stripeWidth:200};
function label(px,iw,ih,value,x,y,size,color,options){return text.draw(px,iw,ih,S,value,x,y,size,color,options);}
function distance(e,buffer){
 const r=DISTANCE,px=buffer&&buffer.length===r.w*r.h*4?buffer:Buffer.alloc(r.w*r.h*4);px.fill(0);
 const red=e.type==='speeding'&&!policeKind(e.camera)&&!require('./notification-types').hazardKind(e.camera);
 label(px,r.w,r.h,banner.distance(e.distanceM),80,2,FONT.shortDistance,red?RED:GOLD,{align:'center',maxWidth:156,preserveCase:true});return px;
}
function status(e,value,buffer){
 const r=FOOTER,px=buffer&&buffer.length===r.w*r.h*4?buffer:Buffer.alloc(r.w*r.h*4);px.fill(0);
 if(value.text)label(px,r.w,r.h,banner.status(value.text,FONT.status,196),GEOMETRY.cameraCenter,5,FONT.status,value.color,fit(196));
 if(value.notice)label(px,r.w,r.h,value.notice,GEOMETRY.cameraCenter,24,FONT.shortNotice,GOLD,fit(196));
 return px;
}
function patch(px,r,data){for(let y=0;y<r.h;y++)data.copy(px,((r.y+y)*IW+r.x)*4,y*r.w*4,(y+1)*r.w*4);}
function circle(px,cx,cy,r,color){for(let y=Math.floor((cy-r)*S);y<Math.ceil((cy+r)*S);y++)for(let x=Math.floor((cx-r)*S);x<Math.ceil((cx+r)*S);x++){
 const a=Math.max(0,Math.min(1,r*S+.5-Math.hypot(x+.5-cx*S,y+.5-cy*S)));if(!a)continue;
 const i=(y*IW+x)*4;for(let k=0;k<3;k++)px[i+k]=color[k];px[i+3]=Math.round(a*255);
}}
// Same 60 x 49.5 outline and stroke as the camera. Clear the overlapping
// camera pixels, including a transparent gap, rather than filling with black.
function unknownLimit(px,iw,ih,cx,cy){
 const hw=30*S,hh=24.75*S,radius=3*S,stroke=2*S,gap=GEOMETRY.signGap*S;
 const ox=cx*S,oy=cy*S;
 for(let y=Math.floor(oy-hh-gap);y<Math.ceil(oy+hh+gap);y++){
  for(let x=ox-hw-gap;x<ox+hw+gap;x++){
   const dx=Math.abs(x+.5-ox)-hw+radius,dy=Math.abs(y+.5-oy)-hh+radius;
   const d=Math.hypot(Math.max(0,dx),Math.max(0,dy))+Math.min(0,Math.max(dx,dy))-radius;
   if(d>=gap+.5)continue;
   const i=(y*iw+x)*4;
   if(d>gap-.5){px[i+3]=Math.round(px[i+3]*(d-gap+.5));continue;}
   const a=Math.max(0,Math.min(1,.5-d,stroke+d+.5));
   if(!a){px.fill(0,i,i+4);continue;}
   px[i]=WHITE[0];px[i+1]=WHITE[1];px[i+2]=WHITE[2];px[i+3]=Math.round(255*a);
  }
 }
 label(px,iw,ih,'ЛИМИТ',cx,cy-13,FONT.unknown,WHITE,fit(54));
 label(px,iw,ih,'Н/Д',cx,cy+2,18,WHITE,fit(54));
}
function clearSignGap(px){
 const g=GEOMETRY,r=g.signRadius+g.signGap;
 for(let y=Math.floor((g.signY-r)*S);y<Math.ceil((g.signY+r)*S);y++)for(let x=Math.floor((g.signX-r)*S);x<Math.ceil((g.signX+r)*S);x++){
  const coverage=Math.max(0,Math.min(1,r*S+.5-Math.hypot(x+.5-g.signX*S,y+.5-g.signY*S)));
  const i=(y*IW+x)*4;px[i+3]=Math.round(px[i+3]*(1-coverage));
  if(px[i+3]===0)px.fill(0,i,i+4);
 }
}
function frame(e,value,stripe,intro=false,baseOnly=false,part,buffer){
 const px=buffer||Buffer.alloc(IW*IH*4),c=e.camera||{},titles=hudLabels(c);
 if(stripe!==false)require('./hud-stripe').draw(px,IW,GEOMETRY.stripeWidth*S,5*S,e);
 // Stationary is a control category, not a hardware model: retain it in title.
 const title=policeKind(c)==='stationary'?'СТАЦИОНАРНЫЙ ПОСТ ДПС':titles.control;
 if(!part||part==='title')label(px,IW,IH,banner.title(title,FONT.shortTitle,196),GEOMETRY.cameraCenter,12,FONT.shortTitle,WHITE,fit(196));
 const g=GEOMETRY;
 if(!part||part==='icon'){
 if(controls.camera(c))controls.drawCamera(px,IW,'short',c,intro);
 else iconFor(c).drawPixels(px,IW,IH,g.cameraX*S,g.cameraY*S,g.cameraWidth*S,g.cameraHeight*S,WHITE);
 }
 if(part&&part!=='sign')return px;
 // A hazard's recorded limit may be displayed without treating it as a speed
 // camera or changing the voice/beeper rules. Never invent a missing limit.
 const hazard=!!require('./notification-types').hazardKind(c),noLimit=!!policeKind(c),limit=Number(c.limit);
 if(!noLimit&&Number.isFinite(limit)&&limit>0){
  clearSignGap(px);
  circle(px,g.signX,g.signY,g.signRadius,RED);circle(px,g.signX,g.signY,26,[255,255,255,255]);
  banner.limit(px,IW,IH,S,g.signX,g.signY,limit,FONT.limit);
 }else if(!noLimit&&!hazard){
  unknownLimit(px,IW,IH,g.signX,g.signY);
 }
 if(!baseOnly){patch(px,DISTANCE,distance(e));patch(px,FOOTER,status(e,value));}return px;
}
function gps(status){
 const px=Buffer.alloc(IW*IH*4),value=gpsMessage(status==='reserve'?'lost':status);
 label(px,IW,IH,value,GEOMETRY.cameraCenter,H-21,FONT.shortNotice,GOLD,fit(196));
 return px;
}
module.exports={clearSignGap,FULL,FONT,fit,unknownLimit,GEOMETRY,DISTANCE,FOOTER,frame,distance,status,gps,patch};
