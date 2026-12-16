'use strict';
const cases=[
 ['m4a-installed','M4A','ПОСТОЯННЫЙ КАТАЛОГ'],
 ['m4a-temp','M4A','ВРЕМЕННЫЙ КАТАЛОГ'],
 ['wav24-installed','WAV 24 kHz · MONO','ПОСТОЯННЫЙ КАТАЛОГ'],
 ['wav48-installed','WAV 48 kHz · STEREO','ПОСТОЯННЫЙ КАТАЛОГ'],
 ['wav48-temp','WAV 48 kHz · STEREO','ВРЕМЕННЫЙ КАТАЛОГ']
];
const hint='ОДНА ФРАЗА · ГРОМКОСТЬ 40% · БЕЗ БИПЕРА. РЕЖИМ ЗВУКА НЕ МЕНЯЕТСЯ.';
const update='ОБНОВИТЕ ЗВУКОВОЙ КОМПОНЕНТ ДЛЯ ПРОВЕРКИ ФАЙЛОВ.';
class OverlayFilePanel {
 constructor(ui){this.ui=ui;this.latest={};this.note=hint;}
 open(){
  const d=this.ui;if(d.busy)return;
  d.stop();d.screen='files';this.latest={};this.question=null;this.note=hint;
  return this.send({action:'audio-file-history'});
 }
 run(test){
  if(this.ui.moving()){this.note='Для проверки остановите автомобиль.';this.ui.change();return;}
  return this.send({action:'audio-file-probe',test});
 }
 answer(hearing){
  if(!this.question)return;
  return this.send({action:'audio-file-feedback',id:this.question.id,hearing});
 }
 async send(req){
  const d=this.ui;if(d.busy||d.screen!=='files')return;
  const gen=++d.generation;
  d.testing=req.action==='audio-file-probe';d.busy=true;
  this.running=req.test;this.note=d.testing?'ВОСПРОИЗВЕДЕНИЕ ЧЕРЕЗ OVERLAY…':'ОБМЕН СО ЗВУКОВЫМ СЕРВИСОМ…';d.change();
  try{
   const r=await d.request(req);
   if(gen!==d.generation)return;
   if(r.fileProbeProtocol!==1)throw Error(update);
   this.note=hint;
   if(req.action==='audio-file-history'){
    r.probes.history.forEach(rec=>{this.latest[rec.test]=rec;});
   }else{
    const rec=r.record;
    this.latest[rec.test]=rec;
    this.question=d.testing&&rec.playerAccepted?rec:null;
    if(rec.error)this.note=rec.stage+' · '+rec.error;
   }
   if(r.storageError||(r.probes&&r.probes.storageError))this.note='ЖУРНАЛ ДОСТУПЕН ТОЛЬКО ДО ПЕРЕЗАПУСКА СЕРВИСА.';
  }catch(e){
   if(gen===d.generation)this.note=/Unknown.*action/i.test(e.message)?update:e.message;
  }finally{
   if(gen===d.generation){d.testing=false;d.busy=false;this.running=null;d.change();}
  }
 }
 cancel(){
  this.running=null;this.question=null;this.note='ПРОВЕРКА ПРЕРВАНА';
 }
 draw(cv,style,button){
  const d=this.ui,C=style.colors;
  const text=(s,x,y,size,color,width)=>style.text(cv,s,x,y,size,color,{maxWidth:width});
  const note=()=>text(this.note,282,398,21,this.note===hint?C.muted:C.yellow,1270);
  if(this.question){
   const q=this.question,c=cases.find(v=>v[0]===q.test);
   text(c[1],286,126,33,C.text,600);text(c[2],890,126,25,C.muted,660);
   text('BMW ПРИНЯЛ КОМАНДУ. ВЫ СЛЫШАЛИ ГОЛОС?',286,212,31,C.text,1260);
   button('СЛЫШНО',266,258,426,86,()=>this.answer('heard'),'file-heard',!d.busy);
   button('ТИШИНА',710,258,426,86,()=>this.answer('silent'),'file-silent',!d.busy);
   button('ПРОПУСТИТЬ',1154,258,426,86,()=>{this.question=null;d.change();},'file-skip',!d.busy);
   note();return;
  }
  const top=style.expanded?18:74,step=style.expanded?71:59;
  cases.forEach(([id,label,location],i)=>{
   const y=top+step*i,r=this.latest[id],playing=this.running===id;
   const status=playing?'ПРОБА…':!r?'—':r.error?'ОШИБКА':r.hearing==='heard'?'СЛЫШНО':r.hearing==='silent'?'ТИШИНА':'БЕЗ ОЦЕНКИ';
   button('',266,y,1314,step-7,()=>this.run(id),'file-'+id,!d.busy);
   text((i+1)+'   '+label,286,y+step/2+5,25,C.text,415);
   text(location,731,y+step/2+5,22,C.muted,470);
   text(status,1230,y+step/2+5,23,playing||r&&(r.error||r.hearing==='silent')?C.yellow:C.text,320);
  });
  note();
  button('ОТЧЁТ НА ТЕЛЕФОН',266,424,648,66,()=>{if(d.moving()){this.note='Для передачи отчёта остановите автомобиль.';d.change();return;}d.reportHome='files';return d.shareReport();},'file-report',!d.busy);
  button(d.busy?'ОСТАНОВИТЬ':'НАЗАД',932,424,648,66,()=>{
   if(d.busy){d.stop();return;}
   d.screen='channels';d.loadSaved();d.change();
  },'file-back',true);
 }
}
module.exports={OverlayFilePanel};
