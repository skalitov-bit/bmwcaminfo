'use strict';
const {monotonicMs}=require('./ring-pulse');
const {viewportBounds}=require('./city-map-renderer');
function point(p){return p&&{id:p.id,lat:p.lat,lon:p.lon,limit:p.limit};}
function line(l){
 return l&&{timeMs:l.timeMs,points:l.points.map(point),color:l.color,matched:l.matched,target:l.target,camera:point(l.camera)};
}
// Only send overlapping packages. The worker has no installation or migration
// lifecycle and reads the selected packages through its own viewport cache.
function packages(store,p){
 const result={};
 if(p)for(const id of Object.keys(store.installed)){
  const e=store.installed[id],b=e.bbox;
  if(p.lon>=b[0]&&p.lon<=b[2]&&p.lat>=b[1]&&p.lat<=b[3]&&store.storage.readable(e))
   result[id]={bbox:b,file:store.storage.path(e)};
 }
 return result;
}
function encode(cv){
 const words=typeof cv.words==='function'?cv.words():cv.words;
 return {words:Buffer.from(words.buffer,words.byteOffset,words.byteLength).toString('base64'),
  fonts:Array.from(cv.atlases,require('./hud-canvas').describe)};
}
function decode(data){
 const b=Buffer.from(data.words,'base64');
 if(b.length%4||b.length>2097152)throw Error('Invalid map commands');
 const fonts=data.fonts.map(require('./hud-canvas').register);
 return {words:new Uint32Array(b.buffer,b.byteOffset,b.length/4),fonts};
}
class GraphicsView{
 constructor(worker,perf,visible,refresh){
  this.worker=worker;this.perf=perf;this.visible=visible;this.refresh=refresh;
  this.epoch=0;
 }
 dropRoad(){
  const item=this.road;
  if(!item)return;
  this.road=null;
  require('./kit/record').dropLayer(item);
  if(item.owner&&item.owner.ready)item.owner.dropLayer(item.layerId);
 }
 attachRoad(frame,ref,gpu){
  if(!ref){this.dropRoad();return;}
  if(!gpu||!gpu.ready||!gpu.roadTexture||ref.offset<1||frame.words[ref.offset-1]!==0x53434d31)
   throw Error('Invalid road texture');
  const stats=this.worker.stats;
  if(!this.road||this.road.token!==ref.token){
   if(!ref.words||ref.words.length>620000)throw Error('Missing road buffer');
   const bytes=Buffer.from(ref.words,'base64');
   if(bytes.length%4||ref.side<1024||ref.side>2048)throw Error('Invalid road buffer');
   const words=new Uint32Array(bytes.buffer,bytes.byteOffset,bytes.length/4);
   const id=0x50000000+(this.textureSeq=(this.textureSeq||0)+1);
   const item={layerId:id,owner:gpu,token:ref.token,words,w:ref.side,h:ref.side,atlases:new Set(),ramps:new Set()};
   this.dropRoad();
   require('./kit/record').layerById.set(id,item);
   this.road=item;
   stats.textureBuilds=(stats.textureBuilds||0)+1;
   stats.textureBuildMs=ref.buildMs;
   stats.textureBytes=bytes.length;
   stats.textureKind=ref.maxKind;
  }else stats.textureHits=(stats.textureHits||0)+1;
  frame.words[ref.offset]=this.road.layerId;
  frame.roadId=this.road.layerId;
 }
 hide(){
  this.dropRoad();
  if(!this.key)return;
  this.key=null;this.last=null;this.repaint=false;this.epoch++;
 }
 draw(cv,s,store,lang,text){
  const source=s.source,h=s.located?s.sourceHeading:0;
  if(!this.worker){
   // Deterministic preview fixture, explicitly injected by the emulator.
   if(!this.scene)this.scene=new (require('./map-scene').MapScene)();
   store.ensure(source,6500,viewportBounds(source,s.scale,h,s.MAP,s.located));
   return this.scene.draw(cv,s,store.reader&&store.reader.contains(s.center)?store.reader:null,this.perf,text);
  }
  const sel=s.selection,gpu=this.display&&this.display.gpu;
  // Limit the backing FBO to 2048 physical pixels per side.
  const scale=this.display&&this.display.place&&this.display.place.scale||1;
  const side=gpu&&gpu.ready&&gpu.roadTexture&&!s.software&&s.located&&!s.mapPreview?
   Math.min(1792,Math.floor(2048/scale/2)*2):0;
  if(this.owner!==gpu){this.hide();this.owner=gpu;}
  const key=JSON.stringify([side,s.MAP.y,s.city,s.zoom,s.mapPreview,s.located,s.live,lang,store.generation,
   cv.textScale,cv.pixelAligned,cv.pixelX,cv.pixelY,sel.manual,sel.manual&&sel.camera.id]);
  if(key!==this.key){this.hide();this.key=key;this.files=null;}
  const now=monotonicMs(),epoch=this.epoch;
  // During a renderer outage retain the central warning and its controls.
  // Never replay roads locally. Discard a delayed PNG on an alert transition.
  const stuck=this.worker.job&&now-this.worker.job.start>600;
  const minimal=!!(s.software&&(this.worker.retry||this.worker.stopping||stuck&&s.alert!=null));
  if(this.minimal!==minimal||this.alert!==s.alert){
   this.outputEpoch=(this.outputEpoch||0)+1;this.minimal=minimal;this.alert=s.alert;
  }
  if(minimal){
   cv.fillRect(s.MAP.x,s.MAP.y,s.MAP.w,s.MAP.h,'#040506');
   return false;
  }
  if(!this.files||now-this.checked>=1000||Math.abs(this.lat-source.lat)+Math.abs(this.lon-source.lon)>.002){
   this.files=packages(store,source);this.checked=now;this.lat=source.lat;this.lon=source.lon;
  }
  const signature=[s.center.lat,s.center.lon,s.heading,s.hint,sel.camera&&sel.camera.id,sel.line&&sel.line.timeMs,
   s.current&&s.current.camera.id,sel.rows.length].join('/');
  // Present the last completed layer synchronously. Submitting the next
  // snapshot must never gate a fresh central warning or an input handler.
  if(!this.repaint||signature!==this.signature){
   this.signature=signature;
   const state=Object.assign({},s,{textureSide:side,knownRoad:this.road&&this.road.token,MAP:Object.assign({},s.MAP),source:point(source),position:point(s.position),
    gpsTrack:s.gpsTrack.slice(),selection:{camera:point(sel.camera),manual:sel.manual,rows:sel.rows.map(point),line:line(sel.line)}});
   const data={state,files:this.files,lang,scale:cv.textScale,aligned:cv.pixelAligned,x:cv.pixelX,y:cv.pixelY};
   this.worker.submit('map',data,r=>{
    if(!r||epoch!==this.epoch||!this.visible()||monotonicMs()-now>1200)return;
    if(r.texture&&(!gpu||!gpu.ready||!gpu.roadTexture||this.display.gpu!==gpu))return;
    const frame=decode(r);
    this.attachRoad(frame,r.texture,gpu);
    this.worker.stats.roadMode=r.texture?'texture':r.segments?'vector':'none';
    const first=!this.last;
    this.last=Object.assign(frame,{pulse:r.pulse,at:now,signature});
    for(const k of ['road','camera'])if(r[k]!=null)this.perf.metrics[k+'Ms'].add(r[k]);
    for(const k of ['roadHits','roadReplays','cameraHits'])this.perf.counts[k]+=r.counts[k];
    this.worker.stats.roads=r.segments;
    if(r.roadError)this.worker.stats.roadError=String(r.roadError).split(':')[0].slice(0,32);
    if(first||(!s.moving&&signature!==this.shown)){
     this.repaint=true;this.refresh();
    }
   });
  }
  this.repaint=false;
  const layer=this.last;
  if(!layer||now-layer.at>1500&&(s.moving||layer.signature!==signature)){
   this.last=null;
   cv.fillRect(s.MAP.x,s.MAP.y,s.MAP.w,s.MAP.h,'#040506');
   return false;
  }
  this.shown=layer.signature;
  if(layer.roadId)(cv.layersUsed||(cv.layersUsed=new Set())).add(layer.roadId);
  cv._grow(layer.words.length);cv.u.set(layer.words,cv.n);cv.n+=layer.words.length;
  layer.fonts.forEach(id=>cv.atlases.add(id));
  return layer.pulse;
 }
 // PNG fallback, including loss of GPU acknowledgement. Keep the original
 // page (no screen-space chrome) and leave HMI handles in the SDK process.
 software(page,screen,send,valid){
  const epoch=this.epoch,output=this.outputEpoch;
  const data=encode(page);
  data.screen=screen;data.w=page.w;data.h=page.h;
  const {layerById,rampList}=require('./kit/record'),ramps=new Set(page.ramps);
  // Cached tab backgrounds are separate Recorder layers with private ramps.
  data.layers=Array.from(page.layersUsed||[]).filter(id=>id<0x50000000).map(id=>{
   const layer=layerById.get(id);
   layer.ramps.forEach(k=>ramps.add(k));
   return Object.assign(encode(layer),{id,w:layer.w,h:layer.h});
  });
  data.ramps=Array.from(ramps,id=>[id,rampList[id]]);
  return new Promise((resolve,reject)=>{
   this.worker.submit('png',data,r=>{
    try{
     if(!r||epoch!==this.epoch||output!==this.outputEpoch||!this.visible()||!valid())return resolve(false);
     resolve(send(Buffer.from(r.png,'base64')));
    }catch(e){reject(e);}
   });
  });
 }
}
module.exports={GraphicsView,encode,decode,packages,point,line};
