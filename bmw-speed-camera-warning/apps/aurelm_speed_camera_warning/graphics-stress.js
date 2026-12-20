'use strict';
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
  return !!(cr&&cr.ready&&!cr.blocked&&o.layers.hud&&o.layers.map);
 }
 watch(out){
  const cr=this.client=out.cr;
  if(!cr)return;
  this.rows={};
  this.layer=(ref,state)=>{
   if(state!=='shown'||!this.sample)return;
   for(const k of ['hud','kombi']){
    if(ref!==out.layers[k==='hud'?'hud':'map'])continue;
    const r=this.report.latency[k];
    if(r.lastIndex===this.index)continue;
    r.lastIndex=this.index;r.shown++;
    const ms=Math.round(this.now()-this.approachAt);
    if(r.firstShownMs==null)r.firstShownMs=ms;
    else r.maxNextMs=Math.max(r.maxNextMs||0,ms);
   }
  };
  this.disconnected=()=>{this.report.disconnects++;};
  cr.on('layer',this.layer);cr.on('disconnected',this.disconnected);
  cr.onStressImage=(ref,rects)=>{
   if(!this.sample||!out.current||out.current.camera!==this.sample)return;
   const key=ref===out.layers.hud?'hud':ref===out.layers.map?'kombi':null;
   if(!key||rects.length&&!rects.some(box=>box.h>16))return;
   const distance=Math.round(out.current.distanceM),at=this.now();
   const row=this.rows[key]||(this.rows[key]={count:0,max:0});
   if(row.index===this.index&&row.distance===distance)return;
   if(row.index===this.index)row.max=Math.max(row.max,at-row.at);
   row.index=this.index;row.distance=distance;row.at=at;row.count++;
  };
 }
 finish(out,r){
  const cr=this.client;
  if(cr){
   cr.removeListener('layer',this.layer);cr.removeListener('disconnected',this.disconnected);
   cr.onStressImage=null;
   r.backpressure=cr.flow.blocks-this.blocks;
   this.client=null;
  }
  r.digits={displayHz:null};
  for(const key of ['hud','kombi']){
   const row=this.rows&&this.rows[key];
   delete r.latency[key].lastIndex;
   if(!row)r.digits[key]={commandHz:0,commandGapMs:null};
   else r.digits[key]={commandHz:r.ms?Math.round(row.count*100000/r.ms)/100:0,commandGapMs:Math.round(row.max)};
  }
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
  this.report.metreModes={hud:'stable',kombi:'stable'};
  this.report.disconnects=0;
  this.report.latency={hud:{shown:0},kombi:{shown:0}};
  this.report.launch=mode==='cold'||mode==='warm'?mode:'current';
  this.report.speedsKmh=[60,90,130,180];
  try{
   this.setupBytes=out.mode==='both'?this.bytes():0;
   out.setGpsStatus('');out.setMode('both');
   this.blocks=out.cr?out.cr.flow.blocks:0;this.watch(out);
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
   if(this.o.audio){
    this.audio=new (require('./stress-audio').StressAudio)(this.o.audio);
    this.report.audio=this.audio.report;
   }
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
   r.speedKmh=speedKmh;
   if(i!==this.index){
    this.index=i;this.approachAt=now;
    this.sample=camera(i);
    out.show({camera:this.sample,distanceM:distance,stripeStartM:rate*3,phase:'point',type:speedKmh>this.sample.limit?'speeding':'camera',speedKmh});
    r.alerts++;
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
  const out=this.o.output,r=this.report;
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
  this.finish(out,r);
  if(r.launch==='warm'&&status==='complete'&&!r.readyAtStart)status='partial';
  // Local layer availability and bytes sent cannot confirm physical visibility.
  if(status==='complete'&&(!r.hud||!r.kombi||!r.bytes||!r.draws||!r.digits.hud.commandHz||!r.digits.kombi.commandHz||r.disconnects))status='partial';
  this.status=r.status=status;
  if(out.current&&out.current.camera===this.sample)out.clear();
  r.inputHz=r.ms?Math.round(r.ticks*100000/r.ms)/100:0;
  if(status==='complete'&&r.launch!=='current'){
   const k=r.launch;
   if(!this.runs)this.runs={};
   const pair=key=>['hud','kombi'].map(name=>r.latency&&r.latency[name]&&r.latency[name][key]);
   this.runs[k]={setupMs:r.setupMs,setupBytes:r.setupBytes,totalBytes:r.totalBytes,bytes:r.bytes,pixelBytes:r.pixelBytes,
    firstSendMs:pair('firstSendMs'),firstShownMs:pair('firstShownMs'),maxNextMs:pair('maxNextMs')};
  }
  if(out.mode!==this.mode)out.setMode(this.mode);
  out.setGpsStatus(this.gps);
  this.sample=null;
  this.o.refresh();
 }
 paint(cv,x,y,w,h){
  if(!this.running||this.warming)return;
  const r=this.report,t=r.ms;
  r.draws++;
  cv.fillRect(x,y,w,h,'#101c28');
  // The stable renderer uses the same vector workload as stock GPU BETA.
  grid(cv,cv.place?(t<10000?250:800):60,x,y,w,h,t);
  cv.fillRect(x,y+h-6,w*t/DURATION,6,'#50cafa');
 }
 message(){return messages[this.status];}
}
module.exports={GraphicsStress,zero};
