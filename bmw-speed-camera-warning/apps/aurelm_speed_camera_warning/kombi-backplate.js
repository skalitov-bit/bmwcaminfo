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
function roundedPoints(){
 const out=[];
 const curve=(a,b,c,d)=>{for(let j=0;j<=48;j++){const t=j/48,u=1-t;out.push([0,1].map(k=>u*u*u*a[k]+3*u*u*t*b[k]+3*u*t*t*c[k]+t*t*t*d[k]));}};
 curve([13.8,H],[45,33],[50,0],[105,0]);
 // Straight top joins both curves tangentially; no lower red border.
 curve([W-105,0],[W-50,0],[W-45,33],[W-13.8,H]);
 // Insets are in display pixels relative to the original curve.
 const topInset=10,bottomInset=-2;
 for(const point of out){
  const inset=topInset+(bottomInset-topInset)*point[1]/H;
  point[0]+=(point[0]<W/2?1:-1)*inset/SCALE;
 }
 return out;
}
function layout(targets,target,position){
 const panel=target==='panel'||target==='slot105';
 const match=(panel?/(?:^|[^a-z])panel:(\d+)x(\d+)/i:/(?:^|[^a-z])map:(\d+)x(\d+)/i).exec(String(targets||''));
 const valid=match&&Number(match[1])>=W&&Number(match[2])>=H;
 const width=valid?Number(match[1]):panel?1920:1088,height=valid?Number(match[2]):panel?720:480;
 // Cluster Layouts' factory map window is (416,120,1088,480) in PANEL.
 const bottom=panel?Math.max(H,Math.round(height*600/720)):height;
 // Align the complete banner 3 display pixels left of the canvas centre.
 const axis=(v,fallback,max)=>Math.max(0,Math.min(max,Number.isFinite(v)?Math.round(v):fallback));
 const x=axis(position&&position.x,Math.round((width-W)/2)-3,width-W);
 const y=axis(position&&position.y,bottom-H,height-H);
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
// Keep the maximum stripe length and follow the current shoulder contour.
const HALF=(W-210)*SCALE*.6*S,FADE=45*SCALE*1.2*S;
let accent;
function prepareAccent(pixels,points,dx,dy){
 const half=Math.ceil(HALF),width=2*half,top=new Float64Array(width);
 const y=Math.floor(dy*S);
 let end=y;
 for(let col=0;col<width;col++){
  const localX=((IW/2-half+col+.5)/S-dx)/SCALE;
  let height=H;
  for(let j=0;j<points.length;j++){
   const a=points[j],b=points[(j+1)%points.length];
   if(a[0]!==b[0]&&localX>=Math.min(a[0],b[0])&&localX<=Math.max(a[0],b[0]))
    height=Math.min(height,a[1]+(localX-a[0])*(b[1]-a[1])/(b[0]-a[0]));
  }
  top[col]=(dy+height*SCALE)*S-y;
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
function stripePatch(progress,buffer,color=RED,transparency){
 const level=normalizeTransparency(transparency);
 // The clean rows under the moving stripe must match the current background.
 if(!accent||accent.level!==level)makePixels(0,color,level);
 const {rect,base,top}=accent,px=buffer||Buffer.alloc(base.length);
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
function makePixels(progress=1,color=RED,transparency){
 const level=normalizeTransparency(transparency),opacity=(100-level)/100;
 const pixels=Buffer.alloc(IW*IH*4),points=roundedPoints();
 const dx=W*(1-SCALE)/2,dy=H*(1-SCALE)/2;
 function fill(x,y,w,h,color){
  const p=points.map(v=>[(x+v[0]/W*w)*S,(y+v[1]/H*h)*S]);
  const coverageRow=new Float32Array(IW);
  for(let row=Math.max(0,Math.floor(y*S));row<Math.min(IH,Math.ceil((y+h)*S));row++){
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
   const rgb=color||gradient(((row+.5)/S-y)/h);
   for(let col=0;col<IW;col++){
    const coverage=coverageRow[col];if(!coverage)continue;
    // Nested shape coverage replaces its portion of the outer silhouette.
    // Source-over here would leave a red fringe at the shared open bottom.
    const i=(row*IW+col)*4,old=pixels[i+3]/255,remaining=Math.max(0,old-coverage);
    const ink=coverage*(color?1:opacity),alpha=remaining+ink;
    for(let k=0;k<3;k++)pixels[i+k]=Math.round((rgb[k]*ink+pixels[i+k]*remaining)/alpha);
    pixels[i+3]=Math.round(alpha*255);
   }
  }
 }
 if(opacity>0)fill(dx,dy,W*SCALE,H*SCALE,null);
 if(!accent||accent.level!==level)accent=Object.assign(prepareAccent(pixels,points,dx,dy),{level});
 if(progress>0){
  const {rect,px}=stripePatch(progress,null,color,level);
  for(let row=0;row<rect.h;row++)
   px.copy(pixels,((rect.y+row)*IW+rect.x)*4,row*rect.w*4,(row+1)*rect.w*4);
 }
 return pixels;
}
module.exports={W,H,S,IW,IH,INSET_X,INSET_Y,layout,makePixels,stripePatch,normalizeTransparency};
