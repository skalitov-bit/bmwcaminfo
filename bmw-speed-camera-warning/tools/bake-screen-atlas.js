'use strict';
// Rebuild after changing cluster-font or any of the four monochrome icons.
const fs=require('fs'),path=require('path'),zlib=require('zlib'),crypto=require('crypto');
const root=path.resolve(__dirname,'../apps/aurelm_speed_camera_warning');
const load=name=>require(path.join(root,name+'.json'));
const decode=spec=>zlib.inflateSync(Buffer.from(spec.alpha,'base64'));
const font=load('cluster-font'),source=decode(font);
const sizes=[16,20,24,32,44,64,96],widths=[32,48,64,96,128,160,192];
// Integrate source coverage over the footprint of each output texel.
// For fractional last rows/columns of letters, the rest is transparent.
function paint(dst,stride,x,y,w,h,src,start,sw,sh,sx,sy){
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){
  const l=i*sx,t=j*sy,r=Math.min(sw,(i+1)*sx),b=Math.min(sh,(j+1)*sy);
  let sum=0;
  for(let v=Math.floor(t);v<b;v++)for(let u=Math.floor(l);u<r;u++)
   sum+=src[start+v*sw+u]*(Math.min(u+1,r)-Math.max(u,l))*(Math.min(v+1,b)-Math.max(v,t));
  dst[(y+j)*stride+x+i]=Math.round(sum/(sx*sy));
 }
}
function pack(items,size){
 const atlasW=1024,glyphs={};let x=1,y=1,row=0;
 items.sort((a,b)=>b.h-a.h||b.w-a.w||(a.key<b.key?-1:1));
 for(const item of items){
  if(x+item.w+1>atlasW){x=1;y+=row+2;row=0;}
  glyphs[item.key]=[x,y,item.w,item.h].concat(item.metrics||[]);
  x+=item.w+2;row=Math.max(row,item.h);
 }
 const atlasH=y+row+1,alpha=Buffer.alloc(atlasW*atlasH);
 for(const item of items){
  const [u,v,w,h]=glyphs[item.key];
  paint(alpha,atlasW,u,v,w,h,...item.params);
 }
 const cacheKey=crypto.createHash('sha256').update(alpha).digest('hex').slice(0,20);
 return {size,atlasW,atlasH,glyphs,cacheKey,alpha:zlib.deflateSync(alpha,{level:9}).toString('base64')};
}
const sheets={};
function glyphSheet(font,source,size){
 const k=size/font.size;
 return pack(Object.keys(font.glyphs).map(key=>{
  const [offset,w,h,x,y,advance]=font.glyphs[key];
  return {key,w:Math.ceil(w*k),h:Math.ceil(h*k),metrics:[x*k,y*k,advance*k],params:[source,offset,w,h,1/k,1/k]};
 }),size);
}
for(const size of sizes)sheets[size]=glyphSheet(font,source,size);
const nav=load('nav-font'),navSource=decode(nav),navSizes=[20,24,32,44];
for(const size of navSizes)sheets['nav'+size]=glyphSheet(nav,navSource,size);
const icons=[];
for(const kind of ['camera','police','school','bump']){
 const spec=load(kind+'-icon'),src=decode(spec);
 const key=kind==='camera'?'uk-camera':kind==='police'?'police-post':'hazard-'+kind+'-'+(spec.sha256||'legacy');
 for(const w of widths){
  const h=Math.round(w*spec.height/spec.width);
  icons.push({key:key+'@'+w,w,h,params:[src,0,spec.width,spec.height,spec.width/w,spec.height/h]});
 }
}
sheets.icons=pack(icons,1);
const rows=Object.values(sheets).reduce((n,s)=>n+s.atlasH,0);
if(rows>2048)throw Error('Exceeded central display atlas budget: '+rows);
const json=JSON.stringify({sizes,widths,navSizes,sheets});
fs.writeFileSync(path.join(root,'screen-atlas.json'),json+'\n');
console.log(rows+' KiB decoded, '+json.length+' bytes packaged');
