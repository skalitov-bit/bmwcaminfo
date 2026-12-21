'use strict';
const {monotonicMs}=require('./ring-pulse');
const MAP_MS=100,WINDOW=250;
const round=n=>Math.round(n*100)/100;
class Samples{
 constructor(){this.values=[];this.count=0;}
 add(n){if(Number.isFinite(n)&&n>=0)this.values[this.count++%WINDOW]=n;}
 read(){
  const v=this.values.slice().sort((a,b)=>a-b),n=v.length;
  if(!n)return null;
  return {n,avg:round(v.reduce((a,b)=>a+b,0)/n),p95:round(v[Math.ceil(n*.95)-1]),max:round(v[n-1])};
 }
}
class GraphicsPerformance{
 constructor(display,now=monotonicMs){
  this.display=display;this.now=now;this.start=now();this.metrics={};
  for(const key of ['movingIntervalMs','movingRenderMs','renderMs','gpuRenderMs','pngRenderMs','drainMs','queueDelayMs','inputToRenderMs','sendToNextTickMs','roadMs','cameraMs','frameBytes'])this.metrics[key]=new Samples();
  this.counts={gpu:0,png:0,errors:0,slow250:0,moving:0,overBudget:0,merged:0,throttled:0,
   sent:0,backpressure:0,overlapping:0,disconnects:0,fallbacks:0,roadHits:0,cameraHits:0};
  this.slow=[];this.links=[];this.connectionFailures=0;
  Object.assign(this.counts,{deferred:0,replaced:0,rendererErrors:0,roadReplays:0});
  this.watch();
 }
 // Measured at entry to the real 100 ms distance timer, also when hidden.
 // A delayed callback alone does not establish what occupied the CPU.
 heartbeat(view,alert){
  const now=this.now();
  if(!this.loop){
   this.loop={intervalMs:100,ticks:0,lag100:0,lag250:0,lag1000:0,maxLagMs:0,alertMaxLagMs:0,recent:[]};
   this.lag=new Samples();this.beatAt=now;return;
  }
  const s=this.loop,delay=Math.max(0,now-this.beatAt-s.intervalMs);
  this.beatAt=now;this.lag.add(delay);s.ticks++;
  const ms=Math.round(delay);
  const c=this.cluster;
  if(c&&c.timing&&c.timing.note){
   c.timing.loopLag=ms;c.timing.note('lag',ms);
   if(c.cr&&c.cr.ready){
    if(!this.uploadCounters)this.uploadCounters=new (require('./cluster-counters'))();
    this.uploadCounters.sample(now,c.timing.session);
   }
  }
  s.maxLagMs=Math.max(s.maxLagMs,ms);
  if(alert)s.alertMaxLagMs=Math.max(s.alertMaxLagMs,ms);
  const worst=this.worst;this.worst=null;
  if(delay<100)return;
  if(worst&&(!this.lagJob||this.lagJob.lagMs<ms))this.lagJob=Object.assign({lagMs:ms},worst);
  s.lag100++;
  if(delay>=250)s.lag250++;
  if(delay>=1000)s.lag1000++;
  s.recent.push({atMs:Math.round(now-this.start),lagMs:ms,view,alert,
   job:this.worker&&this.worker.job?this.worker.job.kind:null});
  if(s.recent.length>4)s.recent.shift();
 }
 // Exclusive time only: a synchronous banner built inside warnings inside
 // GPS must not be attributed to all three operations.
 measure(name,run){
  const parent=this.operation,op={start:this.now(),nested:0};
  this.operation=op;
  try{return run();}
  finally{
   const elapsed=this.now()-op.start,ms=Math.round(elapsed-op.nested);
   this.operation=parent;
   if(parent)parent.nested+=elapsed;
   if(ms>=25){
    if(!this.costs)this.costs={};
    this.costs[name]=Math.max(this.costs[name]||0,ms);
    if(!this.worst||ms>this.worst.ms)this.worst={name,ms,atMs:Math.round(op.start-this.start)};
   }
  }
 }
 watch(){
  const g=this.display&&this.display.gpu;
  if(this.g===g)return;
  if(this.g&&this.events)for(const e of Object.keys(this.events))this.g.removeListener(e,this.events[e]);
  this.g=g;this.resetLink();
  if(!g||!g.on||!g.removeListener)return;
  this.events={
   roadFallback:()=>{if(this.onRoadFallback)this.onRoadFallback();},
   frameSent:(bytes,accepted)=>{
    const now=this.now();
    if(this.lastWrite!=null)this.frameGap=Math.max(this.frameGap||0,Math.round(now-this.lastWrite));
    this.lastWrite=now;this.counts.sent++;this.metrics.frameBytes.add(bytes);
    if(!accepted){this.counts.backpressure++;this.drainAt=this.lastWrite;}
    if(this.sentAt!=null)this.counts.overlapping++;
    else this.sentAt=this.lastWrite;
   },
   frameDeferred:replaced=>{this.counts.deferred++;if(replaced)this.counts.replaced++;},
   frameDrain:()=>{if(this.drainAt!=null)this.metrics.drainMs.add(this.now()-this.drainAt);this.drainAt=null;},
   rendererError:()=>{this.counts.rendererErrors++;this.lastRendererError=this.now();},
   connectFailed:(cause,code)=>{
    this.connectionFailures++;
    this.lastFailure={atMs:Math.round(this.now()-this.start),cause,code:code||null};
   },
   // TICK can also follow SHOW/PLACE. This is a response interval, not GPU execution time.
   tick:()=>{this.tickAt=this.now();if(this.sentAt!=null){this.ackMax=Math.max(this.ackMax||0,Math.round(this.tickAt-this.sentAt));this.metrics.sendToNextTickMs.add(this.tickAt-this.sentAt);this.sentAt=null;}},
   stats:s=>{
    this.stats={fps:s.fps,avgUs:s.avgUs,maxUs:s.maxUs};this.statsAt=this.now();
    if(this.prevMoving!=null&&this.statsAt-this.prevMoving<250){
     this.movingStats=this.stats;this.movingStatsAt=this.statsAt;
    }
   },
   close:(cause,code)=>{
    const at=this.now(),event={atMs:Math.round(at-this.start),cause:cause||'unknown',view:this.view||null,
     tickAgeMs:this.tickAt==null?null:Math.round(at-this.tickAt),pending:this.sentAt!=null};
    if(g.roadReport){
     const b=g.roadReport();
     event.road={active:!!b.active,wait:b.pendingMs,age:b.tickAgeMs};
    }
    if(code)event.code=code;
    if(this.lastRendererError!=null)event.rendererErrorAgeMs=Math.round(at-this.lastRendererError);
    if(this.drainAt!=null)event.drainWaitMs=Math.round(at-this.drainAt);
    this.links.push(event);if(this.links.length>4)this.links.shift();
    this.counts.disconnects++;this.resetLink();
   },
   ready:()=>{
    const last=this.links[this.links.length-1];
    if(last&&last.readyAfterMs==null)last.readyAfterMs=Math.max(0,Math.round(this.now()-this.start)-last.atMs);
    this.resetLink();
    // Display's READY handler may immediately replay the retained GPU frame.
    // Reset before that handler sends it, so its TICK and drain are measured.
   }
  };
  for(const e of Object.keys(this.events)){
   if(e==='ready'&&g.prependListener)g.prependListener(e,this.events[e]);
   else g.on(e,this.events[e]);
  }
 }
 resetLink(){this.tickAt=null;this.lastRendererError=null;this.drainAt=null;this.sentAt=null;this.stats=null;this.prevMoving=null;}
 pause(){this.prevMoving=null;this.mode=null;this.sentAt=null;}
 begin(mode,moving,view,late,input){
  const at=this.now();this.watch();
  this.frame={at,view,moving,late:Math.max(0,late),road:0,camera:0,submit:null,syncEnd:null};
  if(this.mode==='GPU'&&mode==='PNG'){
   this.counts.fallbacks++;
   const d=this.display;
   this.lastFallback={atMs:Math.round(at-this.start),view,reason:d&&d.renderDiagnostics?d.renderDiagnostics().reason:'unknown'};
  }
  this.mode=mode;this.view=view;this.metrics.queueDelayMs.add(Math.max(0,late));
  if(input!=null)this.metrics.inputToRenderMs.add(at-input);
  if(moving&&mode==='GPU'){
   if(this.prevMoving!=null)this.metrics.movingIntervalMs.add(at-this.prevMoving);
   this.prevMoving=at;this.lastMoving=at;this.counts.moving++;
  }else this.prevMoving=null;
  return at;
 }
 stage(name,ms){
  this.metrics[name+'Ms'].add(ms);
  if(this.frame)this.frame[name]+=ms;
 }
 submitting(){if(this.frame)this.frame.submit=this.now();}
 submitted(){if(this.frame)this.frame.syncEnd=this.now();}
 recordSlow(f,elapsed,mode,error){
  const before=f.submit==null?elapsed:f.submit-f.at;
  const sync=f.syncEnd==null?elapsed:f.syncEnd-f.at;
  const phases={roads:f.road,cameras:f.camera,draw:Math.max(0,before-f.road-f.camera),
   submit:Math.max(0,sync-before),wait:Math.max(0,elapsed-sync)};
  // Dominant measured interval, not a guess about hardware or the server.
  const phase=Object.keys(phases).reduce((a,b)=>phases[a]>=phases[b]?a:b);
  const event={atMs:Math.round(f.at-this.start),view:f.view,mode,ms:round(elapsed),phase:error?'error':phase};
  if(f.moving)event.moving=true;
  if(f.late>=1)event.queueMs=round(f.late);
  for(const k of Object.keys(phases))if(phases[k]>=.01)event[k+'Ms']=round(phases[k]);
  this.slow.push(event);
  // Keep the session's worst frame even after a burst of smaller overruns.
  if(this.slow.length>6)this.trimSlow(this.slow);
 }
 trimSlow(rows){
  const worst=rows.reduce((a,b)=>a.ms>b.ms?a:b);
  rows.splice(rows[0]===worst?1:0,1);
 }
 end(at,mode,moving,error){
  const elapsed=this.now()-at;
  if(error)this.counts.errors++;
  else this.counts[mode==='GPU'?'gpu':'png']++;
  this.metrics.renderMs.add(elapsed);
  this.metrics[mode==='GPU'?'gpuRenderMs':'pngRenderMs'].add(elapsed);
  if(this.frame&&(error||elapsed>250||moving&&mode==='GPU'&&elapsed>MAP_MS))
   this.recordSlow(this.frame,elapsed,mode,error);
  this.frame=null;
  if(elapsed>250)this.counts.slow250++;
  if(moving&&mode==='GPU'){
   this.metrics.movingRenderMs.add(elapsed);
   if(elapsed>MAP_MS)this.counts.overBudget++;
  }
  return elapsed;
 }
 report(){
  const now=this.now(),d=this.display,info=d&&d.renderDiagnostics?d.renderDiagnostics():{};
  const metrics={};for(const k of Object.keys(this.metrics))metrics[k]=this.metrics[k].read();
  const interval=metrics.movingIntervalMs;
  const report={schema:1,uptimeMs:Math.round(now-this.start),windowSamples:WINDOW,view:this.view||null,
   mode:info.mode==='HMI'?'PNG':info.mode||this.mode||null,reason:info.reason||null,
   ackAgeMs:info.ackAgeMs==null?null:info.ackAgeMs,recoveryAttempts:info.recoveryAttempts||0,
   renderer:this.stats?Object.assign({ageMs:Math.round(now-this.statsAt)},this.stats):null,
   movingRenderer:this.movingStats?Object.assign({ageMs:Math.round(now-this.movingStatsAt)},this.movingStats):null,
   pendingMs:this.sentAt==null?null:round(now-this.sentAt),movingTargetFps:1000/MAP_MS,
   lastMovingAgeMs:this.lastMoving==null?null:Math.round(now-this.lastMoving),
   movingAppFps:interval&&interval.avg>0?round(1000/interval.avg):null,
   counts:Object.assign({},this.counts),metrics,
   slowFrames:this.slow.map(x=>Object.assign({},x)),lastFallback:this.lastFallback||null,
   connection:{controllerRetries:info.controllerRetryAttempts||0,controller:info.controllerRecovery||null,
    failedAttempts:this.connectionFailures,lastFailure:this.lastFailure||null,closes:this.links.map(x=>Object.assign({},x))}};
  if(this.loop){
   const tail=this.lag.read();
   report.mainLoop=Object.assign({},this.loop,{p95LagMs:tail&&tail.p95,recent:this.loop.recent.slice()});
  }
  if(this.costs)report.maxSyncMs=Object.assign({},this.costs);
  if(this.lagJob)report.lagJob=Object.assign({},this.lagJob);
  if(this.stress&&this.stress.report)report.stress=Object.assign({},this.stress.report);
  if(d&&d.spec&&d.spec.id==='aurelm_speed_camera_warning'){
   const gpu=d.gpu;
   report.recovery={total:d.recoveryTotal||0,cancelledPng:d.cancelledPng||0,
    retryMs:gpu&&gpu.retryDelay||3000,stallAgeMs:d.softDone&&d.softStallT?Math.max(0,Date.now()-d.softStallT):0,
    ackMaxMs:this.ackMax||0,frameGapMs:this.frameGap||0,lock:d.recoveryLocked||null};
  }
  if(this.worker)report.worker=this.worker.report();
  // Road counters describe a subset of this same connection, never add them twice.
  const gpu=d&&d.gpu,cr=this.cluster&&this.cluster.cr;
  if(gpu&&gpu.roadReport)report.betaGpu=gpu.roadReport();
  if(gpu)report.input={available:!!(gpu.info&&gpu.info.controller),grabRequested:!!gpu.grabbing,
   events:d.ccuEvents||0,lastMs:d.lastCcuAt?Math.max(0,Date.now()-d.lastCcuAt):null};
  const link=require('./uplink').diagnostics;
  if(link)report.network=link();
  if(this.cluster&&this.cluster.metreModes&&!report.stress)report.metreModes=this.cluster.metreModes;
  if(this.cluster&&this.cluster.timing){
   const timing=this.cluster.timing;
   report.banners=timing.report();
   const trip=timing.trip&&timing.trip.report();
   if(trip)report.tripMetres=trip;
  }
  if(this.cluster&&this.cluster.scene&&this.cluster.scene.readiness)
   report.bannerBuffers=this.cluster.scene.readiness();
  if(report.stress&&this.stress.runs)report.stress.runs=Object.assign({},this.stress.runs);
  if(cr&&cr.queueReport)report.clusterQueue=cr.queueReport();
  if(report.clusterQueue&&this.cluster.sceneStats)report.clusterQueue.scene=Object.assign({},this.cluster.sceneStats);
  if(this.cluster&&this.cluster.scene&&this.cluster.scene.cadence&&!(this.stress&&this.stress.running)){
   const digits=this.cluster.scene.cadence.report();
   if(digits.hud||digits.kombi)report.digits=digits;
  }
  // Voice Service 0.1.60 accepts a maximum of 4096 bytes for this section.
  const fits=()=>Buffer.byteLength(JSON.stringify(report))<=4096;
  // Keep the road-only counts in preference to mixed synthetic scene estimates.
  if(report.tripMetres&&report.digits&&!fits())delete report.digits;
  if(report.stress&&report.stress.buffers&&report.bannerBuffers&&
     JSON.stringify(report.stress.buffers)===JSON.stringify(report.bannerBuffers))delete report.bannerBuffers;
  const events=report.banners&&report.banners.events;
  while(events&&events.length>1&&!fits())events.shift();
  while(!fits()&&report.slowFrames.length>2)this.trimSlow(report.slowFrames);
  // Keep the latest disconnect causes, even after a manual retry.
  if(!fits())for(const k of ['cameraMs','roadMs','movingIntervalMs','renderMs','frameBytes']){
   delete metrics[k];if(fits())break;
  }
  while(!fits()&&report.connection.closes.length>2)report.connection.closes.shift();
  while(!fits()&&report.mainLoop&&report.mainLoop.recent.length>1)report.mainLoop.recent.shift();
  if(!fits()&&report.slowFrames.length===2)this.trimSlow(report.slowFrames);
  // Keep the summary and latest link evidence within the collector limit
  // even when counters and timings have grown during a long session.
  if(!fits())for(const item of report.slowFrames){
   for(const k of ['queueMs','roadsMs','camerasMs','drawMs','submitMs','waitMs'])delete item[k];
  }
  if(!fits())for(const key of ['frameBytes','queueDelayMs','drainMs','movingIntervalMs']){
   delete metrics[key];if(fits())break;
  }
  if(!fits())for(const k of Object.keys(metrics)){
   delete metrics[k];if(fits())break;
  }
  if(!fits()){
   report.connection.closes=report.connection.closes.map(x=>({atMs:x.atMs,cause:x.cause,tickAgeMs:x.tickAgeMs}));
   if(report.worker)report.worker=Object.assign({},report.worker,{lastError:undefined});
   if(report.slowFrames.length)report.slowFrames=report.slowFrames.map(x=>({atMs:x.atMs,ms:x.ms,view:x.view}));
  }
  if(!fits()){
   delete report.movingRenderer;delete report.renderer;
   delete report.connection.controller;
   if(report.mainLoop)report.mainLoop.recent=[];
  }
  if(!fits()){
   const w=report.worker;
   if(w)report.worker={state:w.state,timeouts:w.timeouts,errors:w.errors,roadMode:w.roadMode};
   report.connection={failedAttempts:this.connectionFailures,closes:report.connection.closes};
  }
  if(!fits()){
   const q=report.clusterQueue,g=report.betaGpu;
   if(q)report.clusterQueue={bytes:q.bytes,commandBytes:q.commandBytes,scene:q.scene};
   if(g)report.betaGpu={mode:g.mode,scm1:g.scm1,texture:g.texture,active:g.active,retries:g.retries,uploads:g.uploads,ready:g.ready,disconnects:g.disconnects,connectFailures:g.connectFailures,reason:g.reason,fallbacks:g.fallbacks,maxWaitMs:g.maxWaitMs};
   report.slowFrames=[];
  }
  // The alert timer survives a temporary stress-test mode even if the
  // original display mode was off and there is no longer a live client.
  if(!fits()&&report.banners){
   delete report.banners.idle;
   for(const k of ['startup','alert'])delete report.banners[k].maxPacket;
  }
  if(!fits()){
   const q=report.clusterQueue;
   if(q&&q.scene)q.scene={mode:q.scene.mode,fallbacks:q.scene.fallbacks,reason:q.scene.reason};
   delete report.lastFallback;delete report.lastMovingAgeMs;
  }
  if(!fits()){
   const c=report.counts;
   report.counts={gpu:c.gpu,png:c.png,disconnects:c.disconnects,errors:c.errors,slow250:c.slow250};
   delete report.metrics;delete report.view;
  }
  // Preserve the negotiated features and timing even with verbose native
  // reasons and a full stress report. Only compact this report's copy.
  if(!fits()&&report.banners){
   const b=report.banners,service=b.service||{};
   for(const item of [service.hud,service.kombi,service.budget])if(item)delete item.reason;
   for(const key of ['startup','prediction','alert']){
    const t=b[key];
    if(t)b[key]={bytes:t.bytes,maxDrainMs:t.maxDrainMs,maxWaitMs:t.maxWaitMs};
   }
   if(!fits())for(const key of ['hud','kombi']){
    const t=b[key];
    b[key]={requests:t.requests,sent:t.sent,shown:t.shown,continuous:t.continuous,hits:t.hits,
     redHits:t.redHits,late:t.late,firstSendMs:t.firstSendMs,maxSendMs:t.maxSendMs,
     maxShownMs:t.maxShownMs,last:t.last,pendingMs:t.pendingMs};
   }
   if(!fits()){
    delete report.lagJob;delete report.reason;delete report.recovery;
    report.connection={failedAttempts:report.connection.failedAttempts};
   }
   if(!fits()){
     const small={schema:report.schema,uptimeMs:report.uptimeMs,banners:b,counts:report.counts,input:report.input,network:report.network};
     if(report.betaGpu){const g=report.betaGpu;small.betaGpu={ready:g.ready,scm1:g.scm1,texture:g.texture,active:g.active};}
     if(report.tripMetres)small.tripMetres=report.tripMetres;
     if(report.digits)small.digits=report.digits;
     if(report.bannerBuffers)small.bannerBuffers=report.bannerBuffers;
     if(report.metreModes)small.metreModes=report.metreModes;
     if(report.stress)small.stress={metreModes:report.stress.metreModes,status:report.stress.status,audio:report.stress.audio,digits:report.stress.digits,
      inputHz:report.stress.inputHz,maxGapMs:report.stress.maxGapMs,launch:report.stress.launch,
      readyAtStart:report.stress.readyAtStart,setupMs:report.stress.setupMs,bytes:report.stress.bytes,
      setupBytes:report.stress.setupBytes,totalBytes:report.stress.totalBytes,
      pixelBytes:report.stress.pixelBytes,buffers:report.stress.buffers,runs:report.stress.runs};
     if(Buffer.byteLength(JSON.stringify(small))>4096){
      for(const key of ['hud','kombi'])if(service[key])service[key]={state:service[key].state,holder:service[key].holder,retryMs:service[key].retryMs};
      delete b.startup;delete b.prediction;
     }
     if(Buffer.byteLength(JSON.stringify(small))>4096){
      delete b.events;delete b.alert;delete small.network;
     }
     if(Buffer.byteLength(JSON.stringify(small))>4096){
      delete small.digits;delete small.input;delete b.prediction;delete b.startup;
      if(small.stress&&small.stress.buffers)delete small.bannerBuffers;
      for(const key of ['hud','kombi'])delete b[key].last;
     }
     if(Buffer.byteLength(JSON.stringify(small))>4096&&small.stress){
      const a=small.stress.audio;
      if(a)small.stress.audio={voiceOk:a.voiceOk,beeperAcks:a.beeperAcks,errors:a.errors};
      delete small.banners.service;
     }
     // A long drive and an earlier parked test can share one report.
     const tooBig=()=>Buffer.byteLength(JSON.stringify(small))>4096;
     if(tooBig()&&small.stress){
      delete small.stress.buffers;delete small.stress.runs;delete small.bannerBuffers;
     }
     if(tooBig())delete small.banners;
     if(tooBig())return {schema:1,uptimeMs:report.uptimeMs,tripMetres:report.tripMetres,
      stress:small.stress&&{status:small.stress.status,metreModes:small.stress.metreModes,digits:small.stress.digits}};
     return small;
    }
  }
  return report;
 }
}
module.exports={GraphicsPerformance,MAP_MS};
