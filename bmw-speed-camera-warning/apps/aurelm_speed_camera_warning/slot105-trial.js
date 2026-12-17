'use strict';
const {binding,custom}=require('./kombi-slot');
const {displayReport}=require('./diagnostic-report-view');
const SOCKET='/dev/shm/speedcam-cluster/control.sock';
const INSTALL='Проверьте SpeedCAM Cluster Service в MGU Store и перезагрузите MGU.';
const BUSY='PANEL занят. Завершите другую пробу или верните штатный режим в Slot Lab.';
const STOP='Для пробы нужна стоянка и доступная скорость автомобиля.';
const NO_SLOT='Слот 0x105 занят, отключён или отсутствует в отчёте.';
const UNBOUND='PANEL не назначен на 0x105. Доступна временная проба.';
const CONFLICT='У PANEL и HUD одна сцена. Совместный вывод недоступен.';
const FAILED='Не удалось подтвердить подключение 0x105.';
const RETRY='Возврат не подтверждён. Проверьте слой через 30 секунд.';
function message(text,target){return target==='slot103'?text.replace(/0x105/g,'0x103'):text;}
function kept(target){return target==='slot103'?'kept103':'kept';}
function previousSlot(mode){return mode==='kept103'?0x103:mode==='kept'?0x105:0x203;}
function attempt(mode,target){
 if(mode==='stock')return target==='slot103'?'try103':'try';
 return target==='slot103'?'swap103':'swap105';
}
function installed(){return require('fs').existsSync(SOCKET);}
function parked(car,gps){
 const speeds=[car&&car.valid?car.speedKmh:null,gps?gps.speedKmh:null].filter(Number.isFinite);
 return speeds.length>0&&speeds.every(v=>v>=0&&v<1);
}
// Keep one connection for the whole transaction. Losing it cancels an uncommitted route.
class Service {
 constructor(socket){this.path=socket||SOCKET;}
 send(cmd){
  return new Promise((resolve,reject)=>{
   if(!this.socket){
    const s=this.socket=require('net').createConnection(this.path);
    const failed=()=>{if(this.pending)this.pending('offline');};
    s.on('error',failed);s.on('close',failed);
    let response='';
    s.on('data',data=>{
     response+=data.toString();
     if(response.includes('\n')&&this.pending){this.pending(response.trim());response='';}
    });
   }
   if(this.pending||this.socket.destroyed)return reject(Error(INSTALL));
   const timer=setTimeout(()=>{this.close();reject(Error(FAILED));},12000);
   this.pending=value=>{
    clearTimeout(timer);this.pending=null;
    if(['stock','kept','kept103','trial'].includes(value))resolve(value);
    else reject(Error(value==='offline'?INSTALL:value==='busy'||value==='modified'?BUSY:cmd==='try103'||cmd==='swap103'?INSTALL:FAILED));
   };
   this.socket.write(cmd+'\n');
  });
 }
 close(){if(this.socket)this.socket.destroy();}
}
function available(route,mode){
 const target=route.id===0x103?'slot103':'slot105';
 if(mode==='trial')return BUSY;
 if(route.verified)return mode===kept(target)?'':BUSY;
 if(route.panel&&route.panel.slot===route.id)return route.conflict?CONFLICT:NO_SLOT;
 if(!mode)return INSTALL;
 if(!route.panel||route.panel.slot!==previousSlot(mode))return BUSY;
 if(mode==='stock'){
  if(!/^idle\b/i.test(route.panel.state))return 'Обычный PANEL занят или недоступен.';
 }else if(mode===kept(target)||route.panel.scene!==0x010004f1)return BUSY;
 if(!route.free)return NO_SLOT;
 if(route.conflict&&mode!=='stock'||!route.hud||route.hud.scene===0x010004f1)return CONFLICT;
 return UNBOUND;
}
async function confirmStock(output,sleep,mode='stock'){
 for(let i=0;i<50;i++){
  const cr=output.cr;
  if(!cr)return true; // Display output disabled.
  if(cr.ready&&i%5===0){
   const snap=await displayReport(cr,{}, {timeout:300});
   const route=binding(snap.status);
   if(route.panel&&route.panel.slot===previousSlot(mode)&&(mode==='stock'||route.panel.scene===0x010004f1))return true;
  }
  await sleep(100);
 }
 return false;
}
async function release(output,active,service=new Service()){
 try{
  const mode=await service.send('status');
  if(mode==='trial')throw Error(BUSY);
  if(mode==='kept'||mode==='kept103'){
   if(!active())throw Error(STOP);
   if(await service.send('stock')!=='stock')throw Error(RETRY);
   if(!await confirmStock(output,ms=>new Promise(r=>setTimeout(r,ms))))throw Error(RETRY);
  }
 }finally{service.close();}
}
// Only a confirmed unavailable default may fall back. The stock PANEL and HUD
// can share a scene before binding; the new PANEL must have its own scene.
function fallbackAllowed(status,mode){
 const primary=binding(status),alt=binding(status,'slot103');
 if(!primary.unavailable||primary.verified||!alt.hud||!alt.panel||!/^idle\b/i.test(alt.panel.state))return false;
 if(mode==='kept103')return alt.verified;
 return alt.free&&available(alt,mode)===UNBOUND;
}
// No test banner at startup. Keep both settings and the service reversible
// until the chosen route has been verified twice while stationary.
async function ensureDefault(output,active,service=new Service(),sleep=ms=>new Promise(r=>setTimeout(r,ms)),persistFallback){
 const preferred=output.kombiTarget;
 let target=preferred,pending=false,mode,committed=false,undo;
 const check=()=>{if(!active()||!custom(target)||output.kombiTarget!==target||output.closed)throw Error(STOP);};
 const read=async()=>{
  check();
  const cr=output.cr;
  if(!cr||!cr.ready||!require('./kombi-backplate').layout(cr.targets,target).reported)throw Error(FAILED);
  const report=await displayReport(cr,{}, {timeout:1400});
  check();
  if(report.error||cr!==output.cr||!cr.ready)throw Error(FAILED);
  return report.status;
 };
 const revert=async()=>{
  if(await service.send('revert')!==mode)throw Error(RETRY);
  pending=false;
  if(!await confirmStock(output,sleep,mode))throw Error(RETRY);
 };
 const select=async status=>{
  if(!persistFallback||target!=='slot105'||!fallbackAllowed(status,mode))return status;
  await sleep(400);
  const again=await read();
  if(!fallbackAllowed(again,mode))return again;
  target='slot103';
  output.setKombiTarget(target);
  return again;
 };
 try{
  check();
  mode=await service.send('status');
  let status=await select(await read());
  for(;;){
   const reason=available(binding(status,target),mode);
   if(!reason&&target===preferred)return;
   if(reason&&reason!==UNBOUND)throw Error(reason);
   check();
   if(reason){
    if(await service.send(attempt(mode,target))!=='trial')throw Error(BUSY);
    pending=true;
   }
   for(let i=0;i<100;i++){
    await sleep(100);check();
    if(!output.cr||!output.cr.ready)continue;
    if(!output.slotVerified){
     if(i%10===0)output.cr.status();
     continue;
    }
    const verified=text=>binding(text,target).verified&&output.slotVerified&&output.layers.map&&
     (target===preferred||output.mode!=='both'||output.layers.hud);
    if(!verified(await read()))throw Error(FAILED);
    await sleep(300);
    if(!verified(await read()))throw Error(FAILED);
    if(target!==preferred)undo=persistFallback(target);
    if(await service.send(pending?'keep':'status')!==kept(target))throw Error(FAILED);
    pending=false;committed=true;return;
   }
   // A timeout alone is insufficient. Restore the previous route and require
   // fresh reports proving 105 is unavailable before the single retry on 103.
   if(!pending||target!=='slot105'||!persistFallback)throw Error(FAILED);
   await revert();
   status=await select(await read());
   if(target!=='slot103')throw Error(FAILED);
  }
 }finally{
  try{if(pending)await revert();}
  finally{
   service.close();
   if(!committed&&target!==preferred){
    if(undo)undo();
    if(output.kombiTarget===target)output.setKombiTarget(preferred);
   }
  }
 }
}
class SlotTrial{
 constructor(active,save=false,service=new Service(),target='slot105',persist=null){
  if(!custom(target))throw Error('Invalid slot');
  this.active=active;this.save=save;this.service=service;this.target=target;this.persist=persist;
 }
 async prepare(output,report,wait){
  const cr=output.cr;
  const target=this.target,info=report[target]={temporary:false,saveRequested:this.save};
  const snap=info.before=await displayReport(cr,{}, {timeout:1400});
  await wait(0);
  if(snap.error||!require('./kombi-backplate').layout(cr.targets,target).reported)throw Error(FAILED);
  const mode=info.service=await this.service.send('status');
  const reason=available(binding(snap.status,target),mode);
  if(reason&&reason!==UNBOUND)throw Error(reason);
  if(reason){
   if(!this.active())throw Error(STOP);
   if(await this.service.send(attempt(mode,target))!=='trial')throw Error(BUSY);
   info.temporary=true;
   for(let i=0;i<100;i++){
    await wait(100);
    if(cr.ready&&output.slotVerified)break;
    if(cr.ready&&i%10===0)cr.status();
   }
  }
  if(!output.slotVerified||!output.layers.map||!output.layers.hud)throw Error(FAILED);
  info.route=output.slotRoute;
 }
 async finish(output,report,sleep){
  const target=this.target,info=report[target];
  try{
   if(!info)return;
   if(this.save&&report.phase==='completed'&&this.active()&&output.slotVerified&&output.cr.ready&&
      output.kombiTarget===target&&!report.events.some(e=>e.event==='refused')&&report.snapshots.length===2&&
      report.snapshots.every(s=>binding(s.status,target).verified)){
    // Write and verify the preference while the service can still roll back the trial.
    let undo;
    try{
     if(this.persist)undo=this.persist(target);
     if(await this.service.send(info.temporary?'keep':'status')!==kept(target))throw Error(FAILED);
     info.saved=true;info.temporary=false;info.service=kept(target);
     return;
    }catch(e){
     if(undo)undo();
     throw e;
    }
   }
   if(this.save&&report.phase==='completed')throw Error(FAILED);
  }finally{
   try{
    if(info&&info.temporary){
     const mode=await this.service.send('revert');
     info.restored=mode===info.service&&await confirmStock(output,sleep,mode);
     if(!info.restored)throw Error(RETRY);
    }
   }finally{this.service.close();}
  }
 }
}
module.exports={message,ensureDefault,SlotTrial,Slot105Trial:SlotTrial,Service,installed,release,parked,available,UNBOUND,STOP,FAILED,RETRY,INSTALL};
