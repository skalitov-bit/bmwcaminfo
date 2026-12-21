'use strict';
// Central screen only. Physical HUD and KOMBI keep their own pixel renderer.
const data=require('./screen-atlas.json'),metrics=require('./cluster-text');
const i18n=require('./i18n');
let record;
function pick(sizes,target){
 for(const n of sizes)if(n>=target)return n;
 return sizes[sizes.length-1];
}
function sheet(key){
 const f=data.sheets[key];
 if(typeof f.alpha==='string'){
  const alpha=require('zlib').inflateSync(Buffer.from(f.alpha,'base64'));
  if(alpha.length!==f.atlasW*f.atlasH)throw Error('Invalid screen atlas '+key);
  f.alpha=alpha;
 }
 return f;
}
function snap(n,k,offset){return (Math.round(n*k+offset)-offset)/k;}
function commands(cv,f,family,rects,color){
 if(!record)record=require('./kit/record');
 const id=record.atlasId(f,family);cv.atlases.add(id);
 cv._grow(4+rects.length*8);let i=cv.n;
 cv.u[i++]=record.OP.GLYPHS;cv.u[i++]=id;cv.u[i++]=record.pack(color);cv.u[i++]=rects.length;
 for(const r of rects)for(const v of r)cv.f[i++]=v;
 cv.n=i;
}
function text(cv,value,x,top,size,color,options,face=metrics){
 const o=options||{},s=i18n.t(value).toUpperCase(),k=cv.textScale||1;size=face.fittedSize(s,size,o.maxWidth);
 const nav=face!==metrics, f=sheet(nav?'nav'+pick(data.navSizes,size*k):pick(data.sizes,size*k)),scale=size/f.size;let pen=x;
 if(o.align==='center')pen-=face.width(s,size)/2;else if(o.align==='right')pen-=face.width(s,size);
 pen=snap(pen,k,cv.pixelX||0);
 const baseline=snap(top+face.capHeight(size),k,cv.pixelY||0),rects=[];
 for(const ch of s){const g=f.glyphs[ch]||f.glyphs['?'];if(g[2]&&g[3])rects.push([pen+g[4]*scale,baseline+g[5]*scale,g[2]*scale,g[3]*scale,g[0],g[1],g[0]+g[2],g[1]+g[3]]);pen+=g[6]*scale;}
 commands(cv,f,nav?'speedcam-nav':'speedcam-screen',rects,color);return size;
}
function mask(cv,key,alpha,sw,sh,x,y,w,h,color){
 const k=cv.textScale||1,f=sheet('icons'),width=pick(data.widths,Math.max(w,h*sw/sh)*k);
 const g=f.glyphs[key+'@'+width];
 if(!g)throw Error('Missing screen icon '+key);
 const [u,v,iw,ih]=g;
 commands(cv,f,'speedcam-icons',[[snap(x,k,cv.pixelX||0),snap(y,k,cv.pixelY||0),w,h,u,v,u+iw,v+ih]],color);
}
// Recorder IDs are deterministic across processes. Transfer sheet names
// only, never the uncompressed font bitmaps.
function describe(id){
 const f=require('./kit/record').atlasById(id);
 if(!f)throw Error('Missing atlas '+id);
 const key=Object.keys(data.sheets).find(k=>data.sheets[k]===f);
 if(!key&&!f.icons)throw Error('Unsupported atlas '+id);
 return [id,key||'controls',f.size];
}
function register(a){
 const rec=require('./kit/record'),id=a[0],key=a[1];
 if(rec.atlasById(id))return id;
 const family=key==='controls'?'speedcam-controls':key==='icons'?'speedcam-icons':key.indexOf('nav')===0?'speedcam-nav':'speedcam-screen';
 const f=key==='controls'?require('./control-canvas').atlas(a[2]):sheet(key);
 if(rec.atlasId(f,family)!==id)throw Error('Atlas mismatch '+id);
 return id;
}
module.exports={text,mask,commands,describe,register};
