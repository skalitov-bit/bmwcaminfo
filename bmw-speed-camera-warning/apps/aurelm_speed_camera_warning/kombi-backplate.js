'use strict';
// Narrow rounded shoulders, widening towards the open bottom (photo reference).
// The 420x116 information layer remains
// unchanged, inset by (20,9) in this 460x134 backing layer.
const W=460,H=134,S=2,IW=W*S,IH=H*S,INSET_X=20,INSET_Y=9;
const SCALE=.85*1.05,EDGE=460*.0065*1.2;
const DEFAULT_TRANSPARENCY=40;
function normalizeTransparency(value){
 if(typeof value==='string'&&!/^\d+$/.test(value))return DEFAULT_TRANSPARENCY;
 if(typeof value!=='string'&&typeof value!=='number'||!Number.isFinite(Number(value)))return DEFAULT_TRANSPARENCY;
 return Math.min(100,Math.max(0,Math.round(Number(value)/5)*5));
}
function normalizeShape(value){return value==='rounded'?'rounded':'classic';}
// Coordinates are in display pixels inside the unchanged 460 x 134 layer.
// The open camera badges reach x=93.5 and the lit limit ring reaches x=358.5.
// Keep both sides close to their respective icons without moving the text.
const TOP=H*(1-SCALE)/2,BOTTOM=H-TOP;
const BASE_LEFT=(W-318)/2,TOP_LEFT=(W-200)/2;
const CLASSIC={left:BASE_LEFT,right:W-BASE_LEFT,topLeft:TOP_LEFT,topRight:W-TOP_LEFT,top:TOP,bottom:BOTTOM};
const ROUNDED={left:89,right:363,radius:18,top:TOP,bottom:BOTTOM};
function plateBounds(shape){return shape==='rounded'?ROUNDED:CLASSIC;}
function rectanglePoints(){
 const points=[],{left,right,radius:r}=ROUNDED;
 for(const [x,y,start] of [[left+r,TOP+r,2],[right-r,TOP+r,3],[right-r,BOTTOM-r,0],[left+r,BOTTOM-r,1]]){
  for(let i=0;i<=24;i++){
   const angle=(start+i/24)*Math.PI/2;
   points.push([x+r*Math.cos(angle),y+r*Math.sin(angle)]);
  }
 }
 return points;
}
function roundedPoints(){
 const out=[];
 const {left,topLeft}=CLASSIC;
 // One cubic per side. Both control points lie on the top edge, so
 // the curve meets the straight section with zero slope and curvature.
 for(let i=64;i>=0;i--){
  const t=i/64,u=1-t;
  out.push([u*u*u*topLeft+3*u*u*t*98+3*u*t*t*87+t*t*t*left,TOP+(BOTTOM-TOP)*t*t*t]);
 }
 for(let i=out.length-1;i>=0;i--)out.push([W-out[i][0],out[i][1]]);
 return out;
}
function layout(targets,target,position){
 const panel=target==='panel'||require('./kombi-slot').custom(target);
 const match=(panel?/(?:^|[^a-z])panel:(\d+)x(\d+)/i:/(?:^|[^a-z])map:(\d+)x(\d+)/i).exec(String(targets||''));
 const valid=match&&Number(match[1])>=W&&Number(match[2])>=H;
 const width=valid?Number(match[1]):panel?1920:1088,height=valid?Number(match[2]):panel?720:480;
 // PANEL and both navigation slots share the same canvas. MAP has its own smaller viewport.
 const axis=(v,fallback,max)=>Math.max(0,Math.min(max,Number.isFinite(v)?Math.round(v):fallback));
 const x=axis(position&&position.x,panel?740:Math.round((width-W)/2)-3,width-W);
 const y=axis(position&&position.y,panel?536:height-H,height-H);
 return {target:panel?'panel':'map',x,y,w:W,h:H,iw:IW,ih:IH,contentX:x+INSET_X,contentY:y+INSET_Y,width,height,reported:!!valid};
}
function gradient(t){
 const stops=[[0,[37,40,44]],[.22,[17,19,21]],[.8,[3,4,5]],[1,[3,4,5]]];
 for(let i=1;i<stops.length;i++)if(t<=stops[i][0]){
  const a=stops[i-1],b=stops[i],f=Math.max(0,(t-a[0])/(b[0]-a[0]));
  return a[1].map((v,k)=>Math.round(v+(b[1][k]-v)*f));
 }
 return stops[3][1];
}
// Stay inside the common top contour of both shapes, centred on the text.
const HALF=118*S,FADE=42*S;
let accent;
function prepareAccent(pixels,points){
 const half=Math.ceil(HALF),width=2*half,top=new Float64Array(width);
 const y=Math.floor(TOP*S);
 let end=y;
 for(let col=0;col<width;col++){
  const localX=(IW/2-half+col+.5)/S;
  let height=H;
  for(let j=0;j<points.length;j++){
   const a=points[j],b=points[(j+1)%points.length];
   if(a[0]!==b[0]&&localX>=Math.min(a[0],b[0])&&localX<=Math.max(a[0],b[0]))
    height=Math.min(height,a[1]+(localX-a[0])*(b[1]-a[1])/(b[0]-a[0]));
  }
  top[col]=height*S-y;
  end=Math.max(end,y+Math.ceil(top[col]+EDGE*S));
 }
 const rect={x:IW/2-half,y,w:width,h:end-y},base=Buffer.alloc(width*rect.h*4);
 // Restore these clean rows before each draw, including when the range grows.
 for(let row=0;row<rect.h;row++){
  const start=((rect.y+row)*IW+rect.x)*4;
  pixels.copy(base,row*width*4,start,start+width*4);
 }
 return {rect,base,top};
}
function stripePatch(progress,buffer,color=RED,transparency,shape){
 shape=normalizeShape(shape);
 const level=normalizeTransparency(transparency);
 // The clean rows under the moving stripe must match the current background.
 if(!accent||accent.level!==level||accent.shape!==shape)makePixels(0,color,level,shape);
 const {rect,base,top}=accent,px=buffer&&buffer.length===base.length?buffer:Buffer.alloc(base.length);
 base.copy(px);
 const radius=HALF*progress,fade=FADE*progress,center=rect.w/2;
 for(let col=Math.floor(center-radius);col<Math.ceil(center+radius);col++){
  const t=Math.max(0,Math.min(1,(radius-Math.abs(col+.5-center))/fade)),ease=t*t*(3-2*t);
  const start=top[col],bottom=start+EDGE*ease*S;
  for(let row=Math.floor(start);row<Math.ceil(bottom);row++){
   const coverage=Math.max(0,Math.min(row+1,bottom)-Math.max(row,start)),ink=coverage*ease;
   if(!ink)continue;
   const i=((row*rect.w)+col)*4,remaining=px[i+3]/255*(1-ink),alpha=ink+remaining;
   for(let k=0;k<3;k++)px[i+k]=Math.round((color[k]*ink+px[i+k]*remaining)/alpha);
   px[i+3]=Math.round(alpha*255);
  }
 }
 return {rect,px};
}
const RED=[211,44,54];
function makePixels(progress=1,color=RED,transparency,shape){
 shape=normalizeShape(shape);
 const level=normalizeTransparency(transparency),opacity=(100-level)/100;
 const pixels=Buffer.alloc(IW*IH*4),points=shape==='rounded'?rectanglePoints():roundedPoints();
 if(opacity>0){
  const p=points.map(v=>[v[0]*S,v[1]*S]);
  const coverageRow=new Float32Array(IW);
  for(let row=Math.floor(TOP*S);row<Math.ceil(BOTTOM*S);row++){
   coverageRow.fill(0);
   // Four subrows keep the shallow rounded shoulders antialiased at 2x.
   for(let sub=0;sub<4;sub++){
    const cy=row+(sub+.5)/4,hits=[];
    for(let j=0;j<p.length;j++){
     const a=p[j],b=p[(j+1)%p.length];
     if((a[1]<=cy&&b[1]>cy)||(b[1]<=cy&&a[1]>cy))hits.push(a[0]+(cy-a[1])*(b[0]-a[0])/(b[1]-a[1]));
    }
    hits.sort((a,b)=>a-b);
    for(let j=0;j+1<hits.length;j+=2)for(let col=Math.max(0,Math.floor(hits[j]));col<Math.min(IW,Math.ceil(hits[j+1]));col++)coverageRow[col]+=Math.max(0,Math.min(col+1,hits[j+1])-Math.max(col,hits[j]))/4;
   }
   const rgb=gradient(((row+.5)/S-TOP)/(BOTTOM-TOP));
   for(let col=0;col<IW;col++){
    const coverage=coverageRow[col];if(!coverage)continue;
    const i=(row*IW+col)*4;
    for(let k=0;k<3;k++)pixels[i+k]=Math.round(rgb[k]);
    pixels[i+3]=Math.round(coverage*opacity*255);
   }
  }
 }
 if(!accent||accent.level!==level||accent.shape!==shape)accent=Object.assign(prepareAccent(pixels,points),{level,shape});
 if(progress>0){
  const {rect,px}=stripePatch(progress,null,color,level,shape);
  for(let row=0;row<rect.h;row++)
   px.copy(pixels,((rect.y+row)*IW+rect.x)*4,row*rect.w*4,(row+1)*rect.w*4);
 }
 return pixels;
}
// The first row is outside both contours. Store the top edge in its RGB
// channels (8.8 fixed point) for the stripe shader, even at 100% transparency.
function scenePixels(level,shape){
 const px=makePixels(0,RED,level,shape);
 for(let i=0;i<accent.top.length;i++){
  const y=Math.round((accent.rect.y+accent.top[i])*256),off=(accent.rect.x+i)*4;
  px[off]=y>>8;px[off+1]=y&255;
 }
 return px;
}
// The plate is symmetric about its own centre. Send one shoulder, a
// transparent gutter and a sample of the flat middle at each height.
// The unused top rows carry the original stripe heights, four rows at most.
const PACK_X=138,PACK_W=128;
function packedScene(level,shape){
 const src=scenePixels(level,shape),pitch=PACK_W*4;
 const dst=Buffer.alloc(pitch*IH);
 for(let y=5;y<IH;y++){
  const start=(y*IW+PACK_X)*4;
  src.copy(dst,y*pitch,start,start+pitch);
 }
 src.copy(dst,0,(IW/2-HALF)*4,(IW/2+HALF)*4);
 return dst;
}
module.exports={PACK_X,PACK_W,packedScene,W,H,S,IW,IH,INSET_X,INSET_Y,layout,makePixels,stripePatch,normalizeTransparency,normalizeShape,plateBounds,scenePixels,HALF,FADE,EDGE};
