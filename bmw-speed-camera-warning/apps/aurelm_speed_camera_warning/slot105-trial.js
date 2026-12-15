'use strict';
const fs=require('fs'),path=require('path');
const {binding}=require('./kombi-slot');
const {displayReport}=require('./diagnostic-report-view');
const ROOT='/dev/shm/dante-slotlab';
const INSTALL='Установите Cluster Slot Lab и перезагрузите MGU.';
const BUSY='Cluster Slot Lab занят или настроен для другого приложения.';
const STOP='Для пробы нужна стоянка и доступная скорость автомобиля.';
const NO_SLOT='Слот 0x105 занят, отключён или отсутствует в отчёте.';
const UNBOUND='PANEL не назначен на 0x105. Доступна временная проба.';
const CONFLICT='У PANEL и HUD одна сцена. Совместный вывод недоступен.';
const FAILED='Не удалось подтвердить подключение 0x105.';
const RETRY='Возврат не подтверждён. Проверьте слой через 30 секунд.';
const TRY='try 0x105 0x010004f1 0 30';
function parked(car,gps){
 const speeds=[car&&car.valid?car.speedKmh:null,gps?gps.speedKmh:null].filter(Number.isFinite);
 return speeds.length>0&&speeds.every(v=>v>=0&&v<1);
}
function state(root){
 const s={};
 try{
  fs.readFileSync(path.join(root||ROOT,'state'),'utf8').split(/\r?\n/).forEach(l=>{
   const m=/^(mode|slot|scene|class|left|msg)=(.*)$/.exec(l);
   if(m)s[m[1]]=m[2];
  });
 }catch(e){return null;}
 return s.mode?s:null;
}
// Publish a complete command atomically without replacing another app's request.
function request(root,line){
 const dest=path.join(root,'in','request'),tmp=dest+'.speedcam-'+process.pid+'-'+Date.now();
 let created=false;
 try{
  fs.writeFileSync(tmp,line+'\n',{flag:'wx',mode:0o644});created=true;
  try{fs.linkSync(tmp,dest);}
  catch(e){
   // Filesystems without hard links still support exclusive creation.
   if(['EPERM','ENOSYS','ENOTSUP','EOPNOTSUPP'].indexOf(e.code)<0)throw e;
   fs.writeFileSync(dest,line+'\n',{flag:'wx',mode:0o644});
  }
 }catch(e){throw Error(e.code==='EEXIST'?BUSY:'Нет доступа к запросам Cluster Slot Lab.');}
 finally{if(created)try{fs.unlinkSync(tmp);}catch(e){}}
}
function matches(s){
 return !!s&&s.mode==='trial'&&s.slot==='0x105'&&s.scene==='0x010004f1'&&s.class==='0'&&Number(s.left)>0;
}
function available(route,s){
 if(s&&s.mode==='trial')return BUSY;
 if(route.verified)return '';
 if(route.panel&&route.panel.slot===0x105)return route.conflict?CONFLICT:NO_SLOT;
 if(!s)return INSTALL;
 if(s.mode!=='stock')return BUSY;
 if(!route.panel||route.panel.slot!==0x203||!/^idle\b/i.test(route.panel.state))return 'Обычный PANEL занят или недоступен.';
 if(!route.free)return NO_SLOT;
 if(route.hud&&route.hud.scene===0x010004f1)return CONFLICT;
 return UNBOUND;
}
class Slot105Trial{
 constructor(active,root){this.active=active;this.root=root||ROOT;this.sent=false;}
 async prepare(output,report,wait){
  const cr=output.cr;
  report.slot105={temporary:false};
  const snap=report.slot105.before=await displayReport(cr,{}, {timeout:1400});
  await wait(0);
  if(snap.error||!require('./kombi-backplate').layout(cr.targets,'slot105').reported)throw Error(FAILED);
  const route=binding(snap.status),reason=available(route,state(this.root));
  if(reason&&reason!==UNBOUND)throw Error(reason);
  if(reason){
   if(!this.active())throw Error(STOP);
   request(this.root,TRY);this.sent=true;report.slot105.temporary=true;
   // The helper restarts the shared renderer. A hello is not proof of a binding.
   for(let i=0;i<100;i++){
    await wait(100);
    const s=state(this.root);
    if(matches(s)&&cr.ready&&output.slotVerified)break;
    if(matches(s)&&cr.ready&&i%10===9)cr.status();
    if(s&&s.mode==='trial'&&!matches(s))throw Error(BUSY);
    if(i===99)throw Error(FAILED);
   }
  }
  if(!output.slotVerified||!output.layers.map||!output.layers.hud)throw Error(FAILED);
  report.slot105.route=output.slotRoute;
 }
 // Only revert this short-lived trial, never clear a kept setting. A helper
 // timeout also rolls back if the app dies or the command cannot be delivered.
 async finish(output,report,sleep){
  if(!this.sent)return;
  this.sent=false;
  const cr=output.cr,info=report.slot105;
  let reverted=false;
  for(let i=0;i<50;i++){
   const s=state(this.root);
   if(!reverted&&matches(s)){
    request(this.root,'revert');reverted=true;
   }else if(s&&s.mode==='stock'&&cr&&cr.ready&&i%5===0&&(reverted||i>=15)&&!fs.existsSync(path.join(this.root,'in','request'))){
    const snap=await displayReport(cr,{}, {timeout:300});
    const route=binding(snap.status);
    if(route.panel&&route.panel.slot===0x203){info.restored=true;return;}
   }else if(s&&(s.mode==='kept'||s.mode==='trial'&&!matches(s)))break;
   await sleep(100);
  }
  info.restored=false;throw Error(RETRY);
 }
}
module.exports={Slot105Trial,parked,state,available,UNBOUND,STOP,FAILED,RETRY};
