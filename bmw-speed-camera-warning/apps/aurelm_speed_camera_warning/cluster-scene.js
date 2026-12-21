'use strict';
const fs=require('./cluster-shaders'),control=require('./control-intro'),plate=require('./kombi-backplate');
const {pulseOpacity,PULSE}=require('./ring-pulse');
// One local 200 ms clock for two 100 ms samples. The shader splits each
// sample into thirds. The stripe only receives a new endpoint at the start.
const CLOCK_MS=200;
const metres=require('./metre-track');
const pulseKeys=[];
for(let t=0;t<=PULSE.riseMs+PULSE.fadeMs+PULSE.pauseMs;t+=PULSE.frameMs)
 pulseKeys.push([t,Number(pulseOpacity(t).toFixed(4))]);

const params=require('./banner-params');
const modes=require('./metre-modes');
class BannerScene{
 constructor(cr,stats,fail,selection){
  this.modes=modes.normalize(selection);
  this.direct=new modes.Direct(this);
  this.cadence=new metres.Cadence();
  this.cr=cr;this.stats=stats;this.fail=fail;this.items=new Map();
  this.flush=()=>{
   const next=this.pending;
   this.pending=null;
   try{
    if(next)this.distance(...next);
    this.direct.resume();
   }catch(err){this.fail(err.message);}
  };
  this.uploaded=ref=>{
   try{
    for(const item of this.items.values()){
     this.markReady(item);
     if(item.waiting)this.visible(item,true);
    }
   }
   catch(err){this.fail(err.message);}
  };
  cr.on('uploaded',this.uploaded);
  cr.on('writable',this.flush);
 }
 static supported(cr){
  return cr.backend==='id7'&&['asset','bind','effect','uniform','animate','stop','drop'].every(k=>typeof cr[k]==='function');
 }
 create(opts,kind,config,onLayer){
  const cr=this.cr;

  const mode=modes.modeFor(this.modes,kind);
  const shader=kind==='plate'?fs.backingFor(mode):kind==='ring'?fs.ring:fs.cardFor(config.layout,mode);
  const ref=cr.effect(Object.assign({},opts,modes.layer(mode),{fs:shader}));
  if(!ref)throw Error('effect');
  const item={ref,kind,mode,opts,config,created:cr.now(),refs:[],cache:[],values:{},visible:false};
  this.items.set(ref,item);
  // Start loading a hidden target before inflating or sending any artwork.
  if(onLayer)onLayer(ref);
  if(kind!=='ring'){
   this.value(item,'u_step',[CLOCK_MS]);
   this.value(item,'u_from',[0,0,0]);
  }
  if(kind==='ring')this.value(item,'u_pulse',[0]);
  else if(kind==='plate'){
   item.base=this.asset(item,plate.PACK_W,7+plate.IH/2);
   cr.bind(ref,'u_base',item.base);
   this.value(item,'u_live',[0,0,0,0]);
  }else{
   item.base=this.asset(item,params.W,params.H);
   cr.bind(ref,'u_base',item.base);
   item.sheet=this.asset(item,fs.AW,fs.AH);
   this.upload(item.base,null,params.texture(config.layout),'startup');
   this.upload(item.sheet,null,fs.atlas(),'startup');
   cr.bind(ref,'u_sheet',item.sheet);
   const r=config.rect,g=control.layouts[config.layout];
   this.value(item,'u_box',[r.x,r.y,r.w,r.h]);
   this.value(item,'u_hub',[g.cx*2,g.cy*2]);
   this.value(item,'u_grow',[1]);
   this.value(item,'u_live',[-1,0,0,0]);
   this.value(item,'u_mask',[0,0,0]);
   this.geometry(item,false);
   this.markReady(item);
  }
  // Forced time is relative to each effect's own creation.
  if(kind==='kombi'&&mode!=='forced'&&cr.values&&cr.sharedValue&&!this.noShare){
   const plate=Array.from(this.items.values()).find(i=>i.kind==='plate'&&i.opts.target===opts.target);
   if(plate)this.shareMotion(item,plate);
  }
  return ref;
 }
 // Only uniforms within one physical target may share a RAMSES value.
 // The plate reads only colour, progress and the clock from these values.
 shareMotion(card,plate){
  const refs={};
  for(const name of ['u_live','u_from','u_step']){
   const v=card.values[name].split(' ').map(Number);
   const id=refs[name]=this.cr.sharedValue(card.opts.target,v);
   this.cr.link(card.ref,name,id);this.cr.link(plate.ref,name,id);
  }
  this.shared={card,plate,refs};
  this.stats.shared=true;
 }
 unshare(){
  const s=this.shared;
  if(!s)return;
  const moving=!!s.card.track;
  this.stopSlide(s.card);
  if(moving)this.value(s.card,'u_live',s.card.live);
  this.shared=null;this.stats.shared=false;
  for(const id of Object.values(s.refs))this.cr.drop(id);
 }
 sharedError(op,ref){
  const s=this.shared;
  if(this.noShare&&(op==='link'||op==='value'))return true;
  if(!s||!(op==='link'||op==='value'||Object.values(s.refs).includes(ref)))return false;
  this.noShare=true;
  this.unshare();
  // Dropping a value restores each layer's private uniforms. Push the
  // latest sample immediately, including when GPS is currently idle.
  for(const item of [s.plate,s.card]){
   item.live=s.card.live;
   for(const name of Object.keys(s.refs)){
    const v=s.card.values[name].split(' ').map(Number);
    delete item.values[name];this.value(item,name,v);
   }
  }
  return true;
 }
 asset(item,w,h){
  const ref=this.cr.asset({target:item.opts.target,w,h,format:'rgba8',sampling:'bilinear',role:item.kind});
  if(!ref)throw Error('asset');
  item.refs.push(ref);
  return ref;
 }
 upload(ref,rects,px,phase){
  if(!this.cr.pixels(ref,rects,px,phase))throw Error('texture upload');
 }
 // Local transport completion is not an acknowledgement of physical scan-out.
 markReady(item){
  if(!item.sheet||item.readyMs!=null)return;
  for(const name of ['sheet','base']){
   const ref=item[name],l=this.cr.layers.get(ref);
   if(l&&l.have&&!this.cr.waiting(ref)&&item[name+'Ms']==null)
    item[name+'Ms']=Math.max(0,Math.round(this.cr.now()-item.created));
  }
  if(item.sheetMs!=null&&item.baseMs!=null)item.readyMs=Math.max(item.sheetMs,item.baseMs);
 }
 readiness(){
  const state={};
  for(const item of this.items.values()){
   if(!item.sheet)continue;
   this.markReady(item);
   const other=Array.from(this.items.values()).find(i=>i.kind==='plate'&&i.opts.target===item.opts.target);
   const ready=ref=>{const layer=this.cr.layers.get(ref);return !!(layer&&layer.have&&!this.cr.waiting(ref));};
   state[item.kind]={icons:ready(item.base),digits:ready(item.sheet),iconsMs:item.baseMs,digitsMs:item.sheetMs,readyMs:item.readyMs==null?null:item.readyMs};
   if(other)state[item.kind].plate=ready(other.base);
  }
  return state;
 }
 value(item,name,v){
  const key=v.join(' ');
  if(item.values[name]===key)return;
  const shared=this.shared;
  if(shared&&item===shared.card&&shared.refs[name])this.cr.setValue(shared.refs[name],v);
  else this.cr.uniform(item.ref,name,v,v.length>4?{type:'vec4'}:undefined);
  if(name==='u_live'&&v[0]>=0&&this.cr.timing&&this.cr.timing.trip)
   this.cr.timing.trip.command(item.kind,this.cr.now(),v[0]);
  item.values[name]=key;this.stats.params++;return true;
 }
 geometry(item,enabled){
  const g=item.config;
  item.stripe=enabled;
  this.value(item,'u_geo',[item.opts.iw,item.opts.ih,g.center*2,enabled?g.stripeWidth:0]);
 }
 visible(item,yes){
  let pending=false,keepLive=false;
  if(yes&&this.cr.waiting){
   // Plate, ring and card on one target form a group. A slow KOMBI upload
   // never delays the HUD. A spare face does not hold up the active one.
   for(const other of this.items.values()){
    if(other.opts.target!==item.opts.target)continue;
    if(other.face&&other.visible)keepLive=true;
    for(const ref of [other.sheet,other.base]){
     if(!ref)continue;
     const l=this.cr.layers.get(ref);
     if(l)l.urgent=true;
     if(this.cr.waiting(ref))pending=true;
    }
   }
  }
  // A plate setting change must not blink the existing banner off.
  if(keepLive&&pending&&item.visible){item.waiting=true;return;}
  item.waiting=pending;
  const show=yes&&!pending,kept=item.visible;
  if(show&&item.startGrow){
   const start=item.startGrow;item.startGrow=null;start();
  }
  if(item.visible!==show){
   item.visible=show;
   if(!show)this.cancelWatch(item);
   this.cr.set(item.ref,{visible:show});
  }
  if(show&&this.cr.timing&&item.face&&this.cr.phase==='alert')
   this.cr.timing.sent(item.kind,item.ref,kept);
 }
 backing(ref,level,shape){
  const item=this.items.get(ref),key=level+'/'+shape;
  if(item.shape===key)return;
  const bounds=plate.plateBounds(shape);
  this.value(item,'u_axis',[(bounds.left+bounds.right)*plate.S/2]);
  this.value(item,'u_plate',[shape==='rounded'?1:0,1-plate.normalizeTransparency(level)/100]);
  if(item.shape==null)this.upload(item.base,null,params.texture('plate'),'startup');
  item.shape=key;
 }
 // Double-buffer descriptors. The two immutable atlases never change on
 // a camera transition, including a change of language or overspeed.
 forget(){
  this.predicting=false;
  for(const item of this.items.values()){
   if(item.next&&this.cr.timing)this.cr.timing.targets[item.kind].discarded++;
   item.next=null;
  }
 }
 descriptor(item,opts){
  let face=item.cache.find(c=>c.key===opts.key);
  if(face){this.stats.hits++;return face;}
  face={key:opts.key,data:params.content(item.config.layout,opts.camera,opts.lang)};
  if(item.cache.length===2)item.cache.splice(item.cache.findIndex(c=>c!==item.face),1);
  item.cache.push(face);this.stats.builds++;
  return face;
 }
 prepare(ref,id,opts){
  const item=this.items.get(ref);
  if(!item||!item.sheet)return false;
  if(item.next&&item.next.id===id&&item.next.face.key===opts.key)return true;
  const face=this.descriptor(item,opts);
  item.next={id,face,readyAt:this.cr.now()};
  if(this.cr.timing)this.cr.timing.targets[item.kind].prepared++;
  return true;
 }
 select(item,opts){
  const next=item.next,match=next&&next.id===opts.id&&next.face.key===opts.key;
  if(match){
   item.next=null;
   this.stats.hits++;
   if(this.cr.timing){
    const t=this.cr.timing.targets[item.kind],test=this.cr.timing.test&&this.cr.timing.test[item.kind];
    if(item.readyMs==null){t.late++;if(test)test.late++;}
    else{
     t.hits++;if(test)test.hits++;
     t.lastLeadMs=Math.max(0,Math.round(this.cr.now()-Math.max(next.readyAt,item.created+item.readyMs)));
     if(opts.red)t.redHits++;
    }
   }
  }
  item.face=match?next.face:this.descriptor(item,opts);
  this.value(item,'u_symbol',item.face.data.symbol);
  params.bind(this,item,params.rows(item.config.layout,item.face.data,opts.caption));
 }
 animate(item,name,keys,loop){
  const id=this.cr.animate(item.ref,{property:'uniform',name,keys,loop});
  if(!id)throw Error('animation');
  this.stats.animations++;
  return id;
 }
 stopIntro(item){
  item.startGrow=null;
  if(item.timer)clearTimeout(item.timer);
  item.timer=null;
  if(item.grow)this.cr.stop(item.ref,item.grow);
  item.grow=0;
 }
 card(ref,e,now,opts){
  const item=this.items.get(ref);
  this.select(item,opts);
  this.geometry(item,opts.stripe);
  const bits=control.mask(e.camera),intro=[e.camera.id,bits,e.controlStartedAt].join('/');
  this.value(item,'u_mask',[bits&1,(bits>>1)&1,(bits>>2)&1]);
  if(item.intro===intro)return;
  this.stopIntro(item);
  item.intro=intro;
  const sample=control.sample(e,now);
  if(sample&&!(this.cr.pressure&&this.cr.pressure()))item.startGrow=()=>{
   const elapsed=Math.floor(sample.ms);
   item.grow=this.animate(item,'u_grow',[[0,elapsed/control.GROW],[control.GROW-elapsed,1]],false);
   // A scene republished by BMW restarts live animations. Retire this
   // one-shot after it settles. u_grow's underlying value is already 1.
   item.timer=setTimeout(()=>this.stopIntro(item),control.GROW-elapsed+160);
  };
 }
 stopSlide(item){
  if(item.mode==='direct')this.direct.remove(item);
  if(item.settle){clearTimeout(item.settle);item.settle=null;}
  if(item.track){
   this.cadence.record(item,this.cr.now(),null);
   item.track=null;
   this.value(item,'u_from',[0,0,0]);
   if(item.mode!=='legacy')this.value(item,'u_step',[CLOCK_MS]);
  }
  const clock=item.clock;
  if(!clock)return;
  clearTimeout(clock.timer);
  this.cr.stop(clock.ref,clock.id);
  item.clock=null;
 }
 startClock(item,now,barStart,track){
  const shared=this.shared&&this.shared.card===item&&this.shared.refs.u_step;
  const ref=shared||item.ref,old=item.clock;
  const duration=track?track.ms:CLOCK_MS;
  const keys=[[0,0],[duration,duration]];
  const opts=shared?{property:'value',keys}:{property:'uniform',name:'u_step',keys};
  if(old)opts.replace=old.id;
  const id=this.cr.animate(ref,opts);
  if(!id)throw Error('motion animation');
  if(old)clearTimeout(old.timer);
  // Retire a settled track so a scene republished by BMW cannot replay it.
  item.clock={ref,id,at:now,barStart,timer:setTimeout(()=>{
   if(track){
    const end=Math.round(metres.sample(track,track.at+track.ms,true));
    item.live=[end,1-.8*Math.min(1,end/track.start),item.live[2],item.live[3]];
    this.value(item,'u_live',item.live);
   }
   this.stopSlide(item);
  },duration+80)};
  this.stats.animations++;
  this.stats.clocks=(this.stats.clocks||0)+1;
 }
 timed(item,next,target,now){
  const first=!item.track,changed=first||item.live[2]!==target[2]||(next!==item.track&&next.jump);
  item.live=target;
  if(item.track===next&&!changed)return;
  if(item.track!==next)this.cadence.record(item,now,next);
  item.track=next;
  if(item.mode==='direct'){
   this.direct.update(item,now,changed);
   return;
  }
  this.value(item,'u_step',[next.ms]);
  this.value(item,'u_from',[next.rate,next.bias,-next.start]);
  if(this.value(item,'u_live',[next.metres,next.phase,target[2],modes.stamp(item,next.at)]))
   this.cadence.command(item,now);
  if(item.settle)clearTimeout(item.settle);
  item.settle=setTimeout(()=>{
   item.settle=null;
   if(item.track!==next)return;
   try{
    const end=Math.round(metres.sample(next,next.at+next.ms,true));
    item.live=[end,1-.8*Math.min(1,end/next.start),item.live[2],0];
    this.stopSlide(item);
    this.value(item,'u_live',item.live);
   }catch(e){this.fail(e.message);}
  },Math.max(1,next.at+next.ms+80-now));
 }
 live(item,target,motion,now,pressure,fix){
  if(fix&&motion){
   const next=target[0]>0&&pressure<2&&metres.plan(item.track,fix,now);
   if(next){
    if(item.mode!=='legacy')return this.timed(item,next,target,now);
    const same=next===item.track;
    item.live=target;
    if(this.value(item,'u_live',[next.metres,next.phase,target[2],target[3]]))this.cadence.command(item,now);
    if(same)return;
    this.cadence.record(item,now,next);
    item.track=next;
    this.value(item,'u_from',[next.rate,next.bias,-next.start]);
    this.startClock(item,now,0,next);
    this.stats.slides=(this.stats.slides||0)+1;
    this.stats.barSlides=(this.stats.barSlides||0)+1;
    return;
   }
   // Explicit stop, stale or unreliable sample, rear hold or arrival.
   motion=false;
  }
  if(!fix||!fix.rate||!fix.validMs||!target[0])this.cadence.resetGap(item);
  if(item.track){this.stopSlide(item);motion=false;}
  const prev=item.live,plate=item.kind==='plate';
  const bar=plate||item.stripe||this.shared&&item===this.shared.card;
  if(!bar)target[1]=0;
  // A new warning, colour, zero or GPS correction must win immediately.
  const smooth=item.mode==='legacy'&&motion&&prev&&prev[2]===target[2]&&target[0]>0&&pressure<2&&
   Math.abs(prev[0]-target[0])<=25&&Math.abs(prev[1]-target[1])<=.15;
  if(!smooth){
   this.stopSlide(item);
   item.live=target;this.value(item,'u_live',target);
   return;
  }
  const clock=item.clock,age=clock?now-clock.at:Infinity;
  // Allow timer jitter but do not replay a missed interval on a stale clock.
  const second=clock&&!clock.second&&age>=75&&age<=125;
  if(plate&&clock&&age<CLOCK_MS-15)return;
  if(second)target[1]=prev[1];
  if(plate&&prev[1]===target[1])return;
  if(prev.every((x,i)=>x===target[i]))return;
  item.live=target;
  this.value(item,'u_live',target);
  if(!plate&&prev[0]!==target[0])this.stats.slides=(this.stats.slides||0)+1;
  if(second){
   clock.second=true;
   this.value(item,'u_from',[prev[0],clock.barStart,100]);
  }else{
   const barStart=pressure?target[1]:prev[1];
   if(barStart!==target[1])this.stats.barSlides=(this.stats.barSlides||0)+1;
   if((plate||prev[0]===target[0])&&barStart===target[1]){this.stopSlide(item);return;}
   this.value(item,'u_from',[prev[0],barStart,0]);
   this.startClock(item,now,barStart);
  }
 }
 distance(distance,progress,red,ru,motion,fix){
  // Keep the latest sample only. Never postpone visibility, a new alert
  // or clearing an old alert behind an unrelated texture upload.
  if(motion&&this.cr.blocked&&(!fix||distance>0&&fix.rate>0&&fix.validMs>0)){
   if(this.pending)this.stats.merged++;
   this.pending=[distance,progress,red,ru,true,fix];
   return;
  }
  this.pending=null;
  if(!Number.isInteger(distance)||distance<0||distance>999999)throw Error('distance range');
  const now=this.cr.now(),pressure=this.cr.pressure?this.cr.pressure():0;
  progress=Math.round(progress*100000)/100000;
  this.items.forEach(item=>{
   if(item.kind==='plate'){
    if(!this.shared||item!==this.shared.plate)this.live(item,[distance,progress,red,0],motion,now,pressure,fix);
    this.visible(item,true);return;
   }
   if(item.kind==='ring')return;
   const g=item.config;
   this.value(item,'u_font',[g.font/96,2*g.maxWidth,ru?126:143,ru?1:0]);
   this.live(item,[distance,progress,red,0],motion,now,pressure,fix);
   this.visible(item,true);
  });
 }
 blink(on){
  this.items.forEach(item=>{
   if(item.kind!=='ring')return;
   if(!!item.loop===on){this.visible(item,on);return;}
   if(on)item.loop=this.animate(item,'u_pulse',pulseKeys,true);
   else{this.cr.stop(item.ref,item.loop);item.loop=0;}
   this.visible(item,on);
  });
 }
 idle(status){
  this.pending=null;
  for(const item of this.items.values()){
   item.waiting=false;
   for(const ref of item.refs){
    const l=this.cr.layers&&this.cr.layers.get(ref);
    if(l)l.urgent=false;
   }
  }
  this.blink(false);
  this.items.forEach(item=>{
   if(item.kind==='ring')return;
   this.cadence.resetGap(item);this.stopSlide(item);item.live=null;this.stopIntro(item);item.intro=null;
   const show=!!status&&item.kind!=='plate';
   if(show){
    params.bind(this,item,params.gps(item.config.layout,status));
    this.value(item,'u_live',[-1,0,0,0]);
   }
   this.visible(item,show);
  });
 }
 cancelWatch(item){
  if(item.watch)clearTimeout(item.watch);
  item.watch=null;
 }
 state(ref,state,reason){
  const item=this.items.get(ref);
  if(!item)return;
  this.cancelWatch(item);
  if(state==='error')this.fail('layer '+reason);
  else if(state==='stalled'&&item.visible)
   item.watch=setTimeout(()=>this.fail('stalled '+item.kind),1500);
  // A waiting or suspended target can be held by BMW. Never force it.
 }
 owns(ref){
  return this.items.has(ref)||Array.from(this.items.values()).some(i=>i.refs.includes(ref));
 }
 drop(ref){
  const item=this.items.get(ref);
  if(!item)return;
  if(this.shared&&(this.shared.card===item||this.shared.plate===item))this.unshare();

  this.cancelWatch(item);this.cadence.resetGap(item);this.stopSlide(item);this.stopIntro(item);
  this.items.delete(ref);
  this.cr.drop(ref);
  item.refs.forEach(r=>this.cr.drop(r));
 }
 close(){
  this.cr.removeListener('uploaded',this.uploaded);
  this.cr.removeListener('writable',this.flush);
  this.pending=null;
  Array.from(this.items.keys()).forEach(ref=>this.drop(ref));
 }
}
module.exports=BannerScene;
