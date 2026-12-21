'use strict';
// A single RenderClient owns the complete scene. Bound road submissions to
// one outstanding frame + one latest snapshot. Controls never wait for a map.
const {layerById}=require('./record');
const {monotonicMs}=require('../ring-pulse');
const DEADLINE=500, UPLOAD_LIMIT=1350, SLOW=200, SLOW_LIMIT=3;
module.exports=function attach(g,clock,totals){
 if(g.appId!=='aurelm_speed_camera_warning'||g.opts.file||!g.opts.native)return;
 const now=clock?clock.now:monotonicMs,later=clock?clock.delay:setTimeout,cancel=clock?clock.cancel:clearTimeout;
 const frame=g.frame.bind(g),drop=g.dropLayer.bind(g);
 const stats=totals&&totals.stats||{mode:'idrive7-renderd',retries:0,bulk:0,sent:0,bytes:0,uploads:0,uploadBytes:0,
  deferred:0,replaced:0,blocks:0,maxDrainMs:0,ticks:0,maxWaitMs:0,slow:0,
  fallbacks:0,disconnects:0,errors:0,connectFailures:0};
 if(totals)totals.stats=stats;
 let supported=false,failed=false,active=false,timer=null,pending=null,next=null,
  drainAt=null,lastTick=null,lastStats=null,slow=0;
 let deadline=DEADLINE,upload=0,retryAt=null,retries=0,healthy=0,vectorAt=null;
 const age=t=>t==null?null:Math.max(0,Math.round(now()-t));
 g.roadReport=()=>Object.assign({},stats,{ready:!!g.ready,socket:g.path||null,scm1:supported,texture:!!g.roadTexture,active,disabled:failed,
  queued:!!next,pendingMs:age(pending),drainMs:age(drainAt),tickAgeMs:age(lastTick),renderer:lastStats});
 function finishDrain(){
  if(drainAt!=null)stats.maxDrainMs=Math.max(stats.maxDrainMs,age(drainAt));
  drainAt=null;
 }
 function forget(){
  if(timer!=null)cancel(timer);
  timer=null;pending=null;next=null;slow=0;active=false;finishDrain();
 }
 function fallback(reason){
  if(failed||!supported)return;
  // A service error is not transient congestion. Retry only after three
  // timely vector responses, with a bounded backoff per foreground session.
  retryAt=reason==='renderer'||reason==='send'||retries>=3?null:now()+1500*(1<<retries);
  healthy=0;vectorAt=null;
  failed=true;stats.fallbacks++;stats.reason=reason;
  if(pending!=null)stats.maxWaitMs=Math.max(stats.maxWaitMs,age(pending));
  forget();g.roadTexture=false;
  g.log.warn('SpeedCAM shared renderer: vector fallback '+reason);
  // Keep the UI, input and PNG recovery on the original connection.
  g.emit('roadFallback',reason);
 }
 g.on('ready',()=>{
  forget();failed=false;retryAt=vectorAt=null;retries=0;lastStats=null;lastTick=null;
  supported=!!(g.native&&g.roadTexture);g.roadTexture=supported;
 });
 g.on('close',()=>{stats.disconnects++;forget();g.roadTexture=supported=false;});
 g.on('closed',forget);
 g.on('hidden',forget);
 g.on('replacePlacement',forget);
 g.on('state',s=>{
  if(!s.front||!s.onScreen)forget();
  if(!s.front){failed=false;retryAt=vectorAt=null;retries=0;g.roadTexture=supported;}
 });
 g.on('connectFailed',()=>{stats.connectFailures++;});
 g.on('rendererError',()=>{stats.errors++;fallback('renderer');retryAt=null;});
 g.on('stats',s=>{lastStats={fps:s.fps,avgUs:s.avgUs,maxUs:s.maxUs};});
 g.on('atlasUpload',n=>{if(active)upload+=n;});
 g.on('roadUpload',n=>{upload+=n;stats.uploads++;stats.uploadBytes+=n;});
 g.on('frameSent',(bytes,accepted)=>{
  if(!active){
   if(retryAt!=null&&vectorAt==null)vectorAt=now();
   return;
  }
  stats.sent++;stats.bytes+=bytes;
  if(!accepted){
   stats.blocks++;drainAt=now();
   // An initial atlas + FBO can block the same socket a vector redraw
   // would use. Extend only this upload, never a normal stalled frame.
   if(upload>=262144){
    stats.bulk++;deadline=UPLOAD_LIMIT;
    cancel(timer);timer=later(()=>fallback(drainAt==null?'timeout':'drain'),Math.max(1,deadline-age(pending)));
   }
  }
 });
 g.dropLayer=id=>{
  if(next&&next.layersUsed.has(id))next=null;
  drop(id);
 };
 function arm(){
  pending=now();deadline=DEADLINE;upload=0;
  timer=later(()=>fallback(drainAt!=null?'drain':'timeout'),DEADLINE);
 }
 function send(r){
  try{arm();return frame(r);}
  catch(e){stats.errors++;fallback('send');return false;}
 }
 function complete(){
  if(pending==null||g.waiting||g.drainPending||drainAt!=null)return;
  const ms=age(pending);
  stats.maxWaitMs=Math.max(stats.maxWaitMs,ms);
  if(ms>=deadline)return fallback('timeout');
  if(ms>=SLOW){stats.slow++;if(++slow>=SLOW_LIMIT)return fallback('slow');}
  else slow=0;
  cancel(timer);timer=null;pending=null;
  const r=next;next=null;
  if(r&&g.ready&&g.visible&&g.roadTexture)send(r);
 }
 g.on('frameDrain',()=>{finishDrain();complete();});
 g.on('tick',()=>{
  lastTick=now();stats.ticks++;
  if(retryAt!=null&&vectorAt!=null){
   healthy=!g.drainPending&&age(vectorAt)<100?healthy+1:0;vectorAt=null;
   if(healthy>=3&&lastTick>=retryAt&&g.ready&&g.visible&&g.onScreen&&supported){
    retryAt=null;retries++;stats.retries++;failed=false;g.roadTexture=true;
   }
  }
  complete();
 });
 g.frame=r=>{
  let road=false;
  if(r.layersUsed)for(const id of r.layersUsed)if(id>=0x50000000){
   if(!g.ready||!g.visible||!g.placement||!g.roadTexture||!layerById.has(id))return false;
   road=true;
  }
  if(!road){forget();return frame(r);}
  active=true;
  if(pending==null&&!g.drainPending)return send(r);
  if(pending==null){
   // A previous page is still draining. Its queued UI is obsolete.
   g.nextFrame=null;g.waiting=false;drainAt=now();arm();
  }
  if(age(pending)>=deadline){fallback(drainAt!=null?'drain':'timeout');return false;}
  stats.deferred++;if(next)stats.replaced++;
  const words=new Uint32Array(r.words());
  next={words:()=>words,layersUsed:new Set(r.layersUsed),atlases:new Set(r.atlases||[]),
   ramps:new Set(r.ramps||[]),images:new Set(r.images||[])};
  return false;
 };
};
