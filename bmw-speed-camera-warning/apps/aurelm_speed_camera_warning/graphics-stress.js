'use strict';
const {Recorder,layerById,dropLayer}=require('./kit/record');
const {OP}=require('./road-texture');
const {monotonicMs}=require('./ring-pulse');
const DURATION=30000, PERIOD=100;
const messages={
 warming:'Загрузка графики HUD и приборки',timeout:'Графика не готова за 8 секунд',
 idle:'Выберите P и оставайтесь на стоянке',
 running:'Идёт проверка',complete:'Проверка завершена',partial:'Проверка завершена не на всех экранах',cancelled:'Остановлено',
 unsafe:'Нужен сигнал автомобиля 0 км/ч',busy:'Дождитесь окончания предупреждения',
 error:'Ошибка теста',hidden:'Экран закрыт',interrupted:'Проверка прервана'
};
function zero(car,gps){
 return !!car&&car.valid===true&&car.speedKmh===0&&Number.isFinite(car.ageMs)&&car.ageMs>=0&&car.ageMs<=1500&&
  !(gps&&Number.isFinite(gps.speedKmh)&&Math.abs(gps.speedKmh)>=1);
}
const speeds=[60,90,130,180,60,90,130,180,60,90];
function camera(i){
 return {id:'graphics-test-'+i,mapcamTypeCode:1,limit:[30,60,90,110,30,60,90,110,60,90][i],
  controlMask:[1,5,13,9][i%4],camera_model:['СТРЕЛКА','КОРДОН','СКАТ'][i%3]};
}
function grid(cv,count,x,y,w,h,t){
 const wave=Math.sin(t/800)*30;
 for(let i=0;i<count;i++){
  const a=i*71%w,b=i*43%h;
  const u=x+(a+Math.floor(t/24))%w,v=y+(b+i*3)%h;
  cv.line(u,v,Math.min(x+w,u+28+i%35),Math.min(y+h,Math.max(y,v+wave+i%15-8)),
   i%12?2:4,i%12?'#41566a':'#7695ad');
 }
}
// The test never injects a vehicle fix or modifies the warning database.
// Render the middle phase via the existing BETA road texture protocol.
class GraphicsStress{
 constructor(o){this.o=o;this.now=o.now||monotonicMs;this.running=false;this.status='idle';}
 reason(){
  if(!this.o.visible())return 'hidden';
  if(!this.o.safe())return 'unsafe';
  if(this.o.busy())return 'busy';
  return '';
 }
 ready(){
  const o=this.o.output,cr=o.cr;
  if(!cr||!cr.ready||cr.blocked||!o.scene||!o.scene.readiness)return false;
  const buffers=o.scene.readiness(),session=o.timing.session;
  return ['hud','kombi'].every(k=>{
   const b=buffers[k],s=session[k];
   return b&&b.icons&&b.digits&&b.plate!==false&&s&&(!s.requested||s.state==='loaded'||s.state==='shown');
  });
 }
 start(mode){
  if(this.running)return;
  const reason=this.reason();
  if(reason){this.status=reason;this.o.refresh();return;}
  const out=this.o.output;
  this.mode=out.mode;this.gps=out.gpsStatus;
  this.index=-1;this.started=this.now();this.last=this.started;this.setupAt=this.started;
  this.sample=null;this.running=true;this.status='running';
  this.report={status:'running',gpu:0,png:0,ms:0,ticks:0,draws:0,texture:0,maxGapMs:0,alerts:0,hud:0,kombi:0,bytes:0};
  this.report.metreModes=Object.assign({},out.metreModes);
  this.report.launch=mode==='cold'||mode==='warm'?mode:'current';
  this.report.speedsKmh=[60,90,130,180];
  this.beforeCadence=out.scene&&out.scene.cadence;
  this.cadence=new (require('./metre-track').Cadence)();
  this.counts=Object.assign({},this.o.perf.counts);
  this.fallbacks=out.sceneStats&&out.sceneStats.fallbacks||0;
  try{
   this.setupBytes=out.mode==='both'?this.bytes():0;
   out.setGpsStatus('');out.setMode('both');
   if(mode==='cold'&&this.mode==='both'&&out.coldBanners)this.report.rebuilt=out.coldBanners();
   this.warming=mode==='warm';
   this.timer=(this.o.every||setInterval)(()=>this.tick(),PERIOD);
   this.tick();
  }catch(_){this.stop('error');}
 }
 begin(){
   const out=this.o.output,r=this.report;
   this.warming=false;
   this.status=r.status='running';
   r.readyAtStart=this.ready();
   r.setupMs=Math.round(this.now()-this.setupAt);
   r.setupBytes=Math.max(0,this.bytes()-this.setupBytes);
   this.started=this.last=this.now();
   if(this.o.audio&&(!this.o.audio.muteReason||!this.o.audio.muteReason())){
    this.audio=new (require('./stress-audio').StressAudio)(this.o.audio);
    this.report.audio=this.audio.report;
   }
   this.counts=Object.assign({},this.o.perf.counts);
   if(out.timing)r.latency=out.timing.startTest();
   this.initial=this.bytes();
   this.initialPixels=out.cr&&out.cr.flow&&out.cr.flow.bytes||0;
 }
 bytes(){
  const cr=this.o.output.cr,f=cr&&cr.flow;
  return f?f.bytes+(f.commandBytes||0):0;
 }
 check(){
  if(!this.running)return false;
  const reason=this.reason();
  if(reason)this.stop(reason);
  return this.running;
 }
 tick(){
  if(!this.check())return;
  try{
   if(this.index===-1){
    if(this.warming&&!this.ready()){
     this.status=this.report.status='warming';
     if(this.now()-this.setupAt>=8000)this.stop('timeout');
     else this.o.refresh();
     return;
    }
    this.begin();
   }
   const now=this.now(),r=this.report,out=this.o.output;
   r.ms=Math.round(now-this.started);
   r.maxGapMs=Math.max(r.maxGapMs,Math.round(now-this.last));this.last=now;
   if(r.ms>=DURATION)return this.stop('complete');
   const i=Math.floor(r.ms/3000),t=r.ms%3000;
   // Ten independent 3 s approaches. Use the same physical speed for
   // distance, colour and the live beeper. The last two stay at the limit.
   const speedKmh=speeds[i],rate=speedKmh/3.6;
   const distance=rate*(3000-t)/1000;
   if(out.scene)out.scene.cadence=this.cadence;
   r.speedKmh=speedKmh;
   if(i!==this.index){
    this.index=i;
    this.sample=camera(i);
    out.show({camera:this.sample,distanceM:distance,stripeStartM:rate*3,phase:'point',type:speedKmh>this.sample.limit?'speeding':'camera',speedKmh});
    r.alerts++;
    if(out.predict&&i<9)out.predict(camera(i+1));
   }
   const limit=this.sample.limit;
   const state={distanceM:distance,phase:'point',speeding:speedKmh>limit,speedKmh};
   out.sync({[this.sample.id]:state});out.updateDistance(distance,false,{closingMps:rate,validMs:400,sampledAt:now});
   if(this.audio){
    try{this.audio.update(this.sample,state,r.ms);}
    catch(e){this.audio.error(e.message);this.audio.stop();this.audio=null;}
   }
   r.ticks++;r.bytes=Math.max(0,this.bytes()-this.initial);
   r.hud+=Number(!!out.layers.hud);r.kombi+=Number(!!out.layers.map);
   this.o.refresh();
  }catch(_){this.stop('error');}
 }
 stop(status='cancelled'){
  if(!this.running)return;
  this.running=false;
  if(this.audio){this.audio.stop();this.audio=null;}
  (this.o.cancel||clearInterval)(this.timer);
  const out=this.o.output,r=this.report,c=this.o.perf.counts;
  if(this.index===-1){
   r.setupMs=Math.round(this.now()-this.setupAt);r.ms=0;
   r.setupBytes=Math.max(0,this.bytes()-this.setupBytes);
  }else{
   r.ms=Math.round(this.now()-this.started);
   r.bytes=Math.max(r.bytes,this.bytes()-this.initial);
   r.pixelBytes=Math.max(0,(out.cr&&out.cr.flow&&out.cr.flow.bytes||0)-this.initialPixels);
  }
  r.totalBytes=r.setupBytes+r.bytes;
  this.warming=false;
  if(out.scene&&out.scene.readiness)r.buffers=out.scene.readiness();
  if(r.launch==='warm'&&status==='complete'&&(!r.readyAtStart||!r.buffers))status='partial';
  for(const key of ['gpu','png','slow250','disconnects','backpressure'])r[key]=(c[key]||0)-(this.counts[key]||0);
  if(out.timing){
   // Capture this connection before restoring the normal display mode.
   const session=out.timing.session;
   if(session){
    const t=r.service={preload:session.preload,values:session.values};
    if(session.budget)t.cap= session.budget.cap;
    for(const k of ['hud','kombi']){
     const v=session[k];
     if(v)t[k]={state:v.state,loadMs:v.loadMs,warmAlerts:r.latency&&r.latency[k].warmAlerts||0};
    }
   }
   out.timing.test=null;
  }
  r.fallbacks=Math.max(0,(out.sceneStats&&out.sceneStats.fallbacks||0)-(this.fallbacks||0));
  // Local layer availability and bytes sent cannot confirm physical visibility.
  if(status==='complete'&&(!r.hud||!r.kombi||!r.bytes||!r.draws))status='partial';
  this.status=r.status=status;
  this.drop();
  if(out.current&&out.current.camera===this.sample)out.clear();
  r.digits=this.cadence.report(r.ms);
  r.inputHz=r.ms?Math.round(r.ticks*100000/r.ms)/100:0;
  if(status==='complete'&&r.launch!=='current'){
   const k=r.launch;
   if(!this.runs)this.runs={};
   const pair=key=>['hud','kombi'].map(name=>r.latency&&r.latency[name]&&r.latency[name][key]);
   this.runs[k]={setupMs:r.setupMs,setupBytes:r.setupBytes,totalBytes:r.totalBytes,bytes:r.bytes,pixelBytes:r.pixelBytes,
    firstSendMs:pair('firstSendMs'),firstShownMs:pair('firstShownMs'),maxNextMs:pair('maxNextMs')};
  }
  if(out.scene&&out.scene.cadence===this.cadence)out.scene.cadence=this.beforeCadence||new (require('./metre-track').Cadence)();
  if(out.mode!==this.mode)out.setMode(this.mode);
  out.setGpsStatus(this.gps);
  this.sample=null;
  this.o.refresh();
 }
 drop(){
  if(!this.layer)return;
  dropLayer(this.layer);
  if(this.owner&&this.owner.ready)this.owner.dropLayer(this.layer.layerId);
  this.owner=this.layer=null;
 }
 paint(cv,x,y,w,h){
  if(!this.running||this.warming)return;
  const r=this.report,t=r.ms,gpu=this.o.perf.display&&this.o.perf.display.gpu;
  r.draws++;
  cv.fillRect(x,y,w,h,'#101c28');
  if(t>=10000&&t<20000&&gpu&&gpu.roadTexture&&cv._grow&&cv.place){
   if(gpu!==this.owner)this.drop();
   if(!this.layer){
    const sheet=new Recorder(1024,1024).clear('#101c28');
    grid(sheet,1600,0,0,1024,1024,100);
    this.layer={layerId:0x5ffffffe,w:1024,h:1024,words:sheet.words().slice()};
    layerById.set(this.layer.layerId,this.layer);this.owner=gpu;
   }
   cv.clip(x,y,w,h);cv._grow(8);
   const i=cv.n,a=t/2400;
   cv.u[i]=OP;cv.u[i+1]=this.layer.layerId;
   cv.f.set([x+w/2,y+h/2,512,Math.cos(a),Math.sin(a),1],i+2);
   cv.n+=8;cv.noclip();
   (cv.layersUsed||(cv.layersUsed=new Set())).add(this.layer.layerId);
   r.texture++;
  }else{
   this.drop();
   grid(cv,cv.place?(t<10000?250:800):60,x,y,w,h,t);
  }
  cv.fillRect(x,y+h-6,w*t/DURATION,6,'#50cafa');
 }
 message(){return messages[this.status];}
}
module.exports={GraphicsStress,zero};
