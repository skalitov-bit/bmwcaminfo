'use strict';
const compact=require('./hud-compact');
const {hudLabels}=require('./camera-label');
const {policeKind}=require('./point-kind');
const {hazardKind}=require('./notification-types');
const {monotonicMs}=require('./ring-pulse');

// Cache tight pixel runs, not full 2x canvases. Keep transparent holes for
// overlapping text and symbols. Only two reusable working buffers per client.
class Parts {
 constructor(paint){
  this.paint=paint;
  this.cache=new Map();this.bytes=0;this.prepared=new Set();this.jobs=[];
 }
 warm(layout){
  if(this.prepared.has(layout))return;
  this.prepared.add(layout);
  for(const limit of [60,40,90,80,110,50,70,100,120,130]){
   const e={camera:{limit,mapcamTypeCode:1}};
   if(limit===60)this.jobs.push([layout,e,'icon','camera']);
   this.jobs.push([layout,e,'sign',limit]);
  }
  if(!this.timer)this.schedule();
 }
 schedule(){
  if(!this.jobs.length)return;
  this.timer=setTimeout(()=>{
   this.timer=null;
   const args=this.jobs.shift();
   if(args)try{this.get(...args);}catch(_){this.jobs=[];} // cold path retries with normal fallback
   this.schedule();
  },120);
  if(this.timer.unref)this.timer.unref();
 }
 close(){
  clearTimeout(this.timer);this.jobs=[];this.cache.clear();this.bytes=0;
  this.work=this.out=null;
 }
 buffer(layout,which){
  const n=layout==='short'?compact.GEOMETRY.IW*compact.GEOMETRY.IH*4:840*232*4;
  if(!this[which]||this[which].length<n)this[which]=Buffer.alloc(n);
  return this[which].slice(0,n).fill(0);
 }
 get(layout,e,part,key,stats){
  const id=JSON.stringify([layout,part,key]);
  let value=this.cache.get(id);
  if(value){
   this.cache.delete(id);this.cache.set(id,value);
   if(stats)stats.partHits=(stats.partHits||0)+1;
   return value;
  }
  const px=this.buffer(layout,'work');
  this.paint(layout,e,part,px);
  const runs=[];
  let size=0;
  for(let i=3;i<px.length;){
   if(!px[i]){i+=4;continue;}
   const start=i-3;
   while(i<px.length&&px[i])i+=4;
   const len=i-3-start;
   runs.push(start,len);size+=len;
  }
  const data=Buffer.allocUnsafe(size);
  let offset=0;
  for(let i=0;i<runs.length;i+=2){
   px.copy(data,offset,runs[i],runs[i]+runs[i+1]);offset+=runs[i+1];
  }
  value={data,runs,size:size+runs.length*8};
  this.cache.set(id,value);this.bytes+=value.size;
  while(this.bytes>2*1024*1024||this.cache.size>112){
   const oldest=this.cache.keys().next().value;
   this.bytes-=this.cache.get(oldest).size;this.cache.delete(oldest);
  }
  return value;
 }
 compose(layout,e,lang,stats){
  const start=monotonicMs(),out=this.buffer(layout,'out');
  const c=e.camera,labels=hudLabels(c),police=policeKind(c),hazard=hazardKind(c);
  const short=layout==='short',limit=Number(c.limit);
  const put=(part,key)=>{
   const {data,runs}=this.get(layout,e,part,key,stats);
   let pos=0;
   for(let i=0;i<runs.length;i+=2){
    data.copy(out,runs[i],pos,pos+runs[i+1]);pos+=runs[i+1];
   }
  };
  if(!short)put('icon',police||hazard||'camera');
  put('title',[lang,labels.control,police]);
  if(!short&&labels.model)put('model',[lang,labels.model]);
  if(short)put('icon',police||hazard||'camera');
  if(!police&&(!hazard||short)&&Number.isFinite(limit)&&limit>0){
   if(short)compact.clearSignGap(out);
   put('sign',limit);
  }else if(!police&&!hazard){
   if(short)compact.unknownLimit(out,compact.GEOMETRY.IW,compact.GEOMETRY.IH,130,68);
   else put('sign',lang+'/unknown');
  }
  stats.cacheKiB=Math.ceil(this.bytes/1024);
  stats.maxBuildMs=Math.max(stats.maxBuildMs||0,Math.ceil(monotonicMs()-start));
  return out;
 }
}
module.exports={Parts};
