'use strict';
// A ResourceId names a packaged widget PNG. A successful write is not evidence
// that BMW's small template actually renders that cell.
const empty='sc-empty.png';
const frames={
 icon:{GraphicReplacement:['sc-camera.png']},
 banner:{Map:['sc-banner.png']},
 cycle:{GraphicReplacement:['sc-40.png','sc-60.png','sc-90.png'],Map:['sc-40.png','sc-60.png','sc-90.png']}
};
const messages={
 absent:'Малый виджет не найден',unavailable:'Виджет недоступен',waiting:'Ожидание малого виджета',loading:'Подготовка изображений',
 moving:'Для проверки остановите автомобиль',warning:'Активно предупреждение',
 error:'Ошибка отправки. Подробности в отчёте',sent:'Отправлено. Проверьте главный экран BMW',
 expired:'Время проверки истекло',stopped:'Проверка остановлена',sleep:'Проверка прервана'
};
class WidgetProbe{
 constructor(widget,options){
  this.widget=widget;this.o=options;this.now=options.now||Date.now;
  this.results={};this.active=null;this.last=null;
  if(widget&&widget.onChange)widget.onChange(()=>{
   if(this.active){this.active.refresh=0;this.tick();}
  });
 }
 blocked(){
  if(this.o.moving())return 'moving';
  if(this.o.warning())return 'warning';
  const w=this.widget;
  return !w||!w.ready||!w.comp||!w.comp.setValue||!w.instances?'unavailable':'';
 }
 start(mode){
  if(!Object.prototype.hasOwnProperty.call(frames,mode))return;
  this.stop('switched');
  const r={mode,at:Date.now(),state:this.blocked()||'waiting',sent:{},visible:null};
  this.results[mode]=this.last=r;
  if(r.state!=='waiting')return;
  this.active={r,end:this.now()+30000,slots:new Map(),refresh:0,ready:false,loading:false};
  this.tick();
 }
 failed(r,cell,e){
  r.error=cell+': '+String(e&&e.message||e).slice(0,100);
 }
 async prepare(s){
  s.loading=true;s.r.state='loading';
  try{
   const c=this.widget.comp,b=c.getResourceBundle&&c.getResourceBundle();
   if(b){
    const files=new Set([empty]);
    const cells=frames[s.r.mode];
    for(const k of Object.keys(cells))for(const f of cells[k])files.add(f);
    const missing=Array.from(files).filter(f=>b.getResourceHandle(f)==null);
    if(missing.length)await b.createResourceHandles(missing);
   }
   if(this.active!==s)return;
   s.ready=true;this.tick();
  }catch(e){
   this.failed(s.r,'resources',e);
   if(this.active===s)this.stop('error');
  }
 }
 async send(s,id,cell,file){
  const r=s.r;
  try{
   // Dispatch synchronously in order, even when acknowledgements are delayed.
   const accepted=await this.widget.comp.setValue(id,cell,file,'ResourceId');
   if(accepted===false)throw Error('rejected');
   if(file===empty)return;
   r.sent[cell]=(r.sent[cell]||0)+1;
   if(this.active===s&&r.state!=='waiting')r.state='sent';
  }catch(e){
   this.failed(r,cell,e);
   if(this.active===s&&!Object.keys(r.sent).length)r.state='error';
  }
 }
 clear(s,id,slot,big){
  if(this.widget._forget)this.widget._forget(id);
  if(this.widget.set)this.widget.set(id,'GraphicReplacementVisible',false,'Bool');
  // On resize the large widget already owns Map (an Asset).
  for(const cell of slot.cells)if(!big||cell==='GraphicReplacement')this.send(s,id,cell,empty);
  s.slots.delete(id);
 }
 tick(){
  const s=this.active;
  if(!s)return;
  const now=this.now(),reason=this.blocked();
  if(reason||now>=s.end){this.stop(reason||'expired');return;}
  const instances=this.widget.instances();
  for(const [id,slot] of s.slots){
   const i=instances.find(v=>v.spawnId===id);
   if(!i)s.slots.delete(id);
   else if(i.big)this.clear(s,id,slot,true);
  }
  const small=instances.filter(i=>!i.big);
  if(!small.length){s.r.state='waiting';return;}
  if(!s.ready){if(!s.loading)this.prepare(s);return;}
  const cells=frames[s.r.mode];
  for(const i of small){
   const id=i.spawnId;
   let slot=s.slots.get(id);
   if(!slot){
    slot={start:now,index:-1,cells:Object.keys(cells)};
    s.slots.set(id,slot);
   }
   if(i.visible&&!slot.shown)slot.start=now;
   const index=s.r.mode==='cycle'?Math.floor((now-slot.start)/2000)%3:0;
   if(index!==slot.index||slot.shown!==i.visible||now>=s.refresh){
    if(s.r.state==='waiting')s.r.state='loading';
    if(this.widget.set)this.widget.set(id,'GraphicReplacementVisible',s.r.mode!=='banner','Bool');
    slot.index=index;slot.shown=i.visible;
    for(const cell of slot.cells)this.send(s,id,cell,cells[cell][index]);
   }
  }
  if(now>=s.refresh)s.refresh=now+5000;
 }
 stop(reason){
  const s=this.active;
  if(!s)return;
  this.active=null;
  const r=s.r;
  if(reason==='expired'&&!Object.keys(r.sent).length){
   if(r.state==='waiting')reason='absent';
   else{if(!r.error)r.error=r.state+' timeout';reason='error';}
  }
  r.state=reason||'stopped';
  const w=this.widget;
  if(w&&w.ready)for(const i of w.instances()){
   const slot=s.slots.get(i.spawnId);
   if(slot)this.clear(s,i.spawnId,slot,i.big);
  }
 }
 confirm(value){
  if(!this.last||!Object.keys(this.last.sent).length)return;
  this.stop();this.last.visible=!!value;
 }
 status(){
  const r=this.last;
  return {mode:r&&r.mode,seconds:this.active?Math.max(0,Math.ceil((this.active.end-this.now())/1000)):0,
   message:r?messages[r.state]:'Выберите проверку',confirm:!!(r&&Object.keys(r.sent).length),visible:r&&r.visible};
 }
 report(){return this.last?this.results:null;}
}
module.exports={WidgetProbe};
