'use strict';
// Reuse the HUD artwork. The native recorder accepts alpha atlases on both
// MGU renderers, whereas its image command only supports one protocol.
const controls=require('./control-intro');
const colors=[[3,6,9,255],[237,53,66,255],[243,248,255,255]];
// Build the larger sheet only when a radar sign actually appears.
const sheets={};
function atlas(size){
 if(sheets[size])return sheets[size];
 const radar=size===172,offset=radar?2:150,rows=Math.max(128,size)+4;
 const atlasW=offset+3*(size+4)-2,atlasH=rows*3,alpha=Buffer.alloc(atlasW*atlasH);
 const icons=[];
 for(let i=radar?1:0;i<4;i++){
  const w=i?size:144,h=i?size:128,x=i?offset+(i-1)*(size+4):2;
  const src=i?controls.sprite(size,i-1):controls.sprite('camera');
  icons[i]={x,w,h};
  for(let y=0;y<h;y++)for(let col=0;col<w;col++){
   const j=(y*w+col)*4,a=src[j+3],p=(y+2)*atlasW+x+col;
   const red=i?Math.max(0,Math.min(1,(src[j]-src[j+1])/184)):0;
   const light=Math.max(0,Math.min(1,(src[j+1]-6-red*47)/242));
   alpha[p]=a;
   if(i)alpha[p+rows*atlasW]=Math.round(a*red);
   alpha[p+2*rows*atlasW]=Math.round(a*light);
  }
 }
 sheets[size]={size,cacheKey:'v4',atlasW,atlasH,alpha,icons,rows};
 return sheets[size];
}
function draw(cv,id,cx,cy,width,size=76){
 const f=atlas(size),icon=f.icons[id],scale=width/icon.w,h=icon.h*scale;
 const x=cx-width/2,y=cy-h/2;
 for(let layer=0;layer<3;layer++){
  if(!id&&layer===1)continue;
  const u=icon.x,v=2+layer*f.rows;
  if(cv.recording===true){
   require('./hud-canvas').commands(cv,f,'speedcam-controls',[[x,y,width,h,u,v,u+icon.w,v+icon.h]],colors[layer]);
  }else cv._blit(f,u,v,icon.w,icon.h,x,y,scale,colors[layer]);
 }
}
function housing(cv,layout,x,y,k){
 const g=controls.layouts[layout];
 draw(cv,0,x+g.cx*k,y+g.cy*k,72*(g.scale||1)*k);
}
function badges(cv,layout,camera,sample,x,y,k){
 const bits=controls.mask(camera);
 if(!bits)return;
 const ids=[0,1,2].filter(i=>bits&(1<<i));
 ids.forEach(id=>{
  const p=controls.position(controls.layouts[layout],id,sample?sample.ms:Infinity);
  const cx=x+(p.x+p.w/2)*k/2,cy=y+(p.y+p.h/2)*k/2;
  if(p.w<12*(controls.layouts[layout].scale||1))cv.circle(cx,cy,p.w*k/4,colors[1]);
  else draw(cv,id+1,cx,cy,p.w*k/2);
 });
}
// The central banner and map widget align the visible rim with the limit sign. The
// source artwork has four transparent pixels per side in a 400 px square.
function controlSign(cv,id,cx,cy,diameter){
 draw(cv,id+1,cx,cy,diameter*400/392);
}
const radarLabels=['СКОРОСТЬ','РЕМЕНЬ','ТЕЛЕФОН'];
function radarSigns(cv,c,cx,cy,caption){
 const bits=controls.mask(c),ids=[0,1,2].filter(i=>bits&(1<<i));
 ids.forEach((id,i)=>{
  const x=cx+(i-(ids.length-1)/2)*192;
  draw(cv,id+1,x,cy,168*400/392,172);
  if(caption)caption(radarLabels[id],x);
 });
 return ids.length;
}
module.exports={housing,badges,controlSign,radarSigns};
