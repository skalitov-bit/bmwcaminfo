'use strict';
const {binding}=require('./kombi-slot');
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
    if(['stock','kept','trial'].includes(value))resolve(value);
    else reject(Error(value==='offline'?INSTALL:value==='busy'||value==='modified'?BUSY:FAILED));
   };
   this.socket.write(cmd+'\n');
  });
 }
 close(){if(this.socket)this.socket.destroy();}
}
function available(route,mode){
 if(mode==='trial')return BUSY;
 if(route.verified)return mode==='kept'?'':BUSY;
 if(route.panel&&route.panel.slot===0x105)return route.conflict?CONFLICT:NO_SLOT;
 if(!mode)return INSTALL;
 if(mode!=='stock')return BUSY;
 if(!route.panel||route.panel.slot!==0x203||!/^idle\b/i.test(route.panel.state))return 'Обычный PANEL занят или недоступен.';
 if(!route.free)return NO_SLOT;
 if(!route.hud||route.hud.scene===0x010004f1)return CONFLICT;
 return UNBOUND;
}
async function confirmStock(output,sleep){
 for(let i=0;i<50;i++){
  const cr=output.cr;
  if(!cr)return true; // Display output disabled.
  if(cr.ready&&i%5===0){
   const snap=await displayReport(cr,{}, {timeout:300});
   const route=binding(snap.status);
   if(route.panel&&route.panel.slot===0x203)return true;
  }
  await sleep(100);
 }
 return false;
}
async function release(output,active,service=new Service()){
 try{
  const mode=await service.send('status');
  if(mode==='trial')throw Error(BUSY);
  if(mode==='kept'){
   if(!active())throw Error(STOP);
   if(await service.send('stock')!=='stock')throw Error(RETRY);
   if(!await confirmStock(output,ms=>new Promise(r=>setTimeout(r,ms))))throw Error(RETRY);
  }
 }finally{service.close();}
}
// Bind the preferred route without playing an alert on startup. Only take an
// idle, stock PANEL when the driver is stationary. A lost session auto-reverts.
async function ensureDefault(output,active,service=new Service(),sleep=ms=>new Promise(r=>setTimeout(r,ms))){
 let pending=false;
 const check=()=>{if(!active()||output.kombiTarget!=='slot105'||output.closed)throw Error(STOP);};
 try{
  check();
  const mode=await service.send('status');
  const read=async()=>{
   const cr=output.cr;
   if(!cr||!cr.ready||!require('./kombi-backplate').layout(cr.targets,'slot105').reported)throw Error(FAILED);
   const report=await displayReport(cr,{}, {timeout:1400});
   check();
   if(report.error||cr!==output.cr)throw Error(FAILED);
   return binding(report.status);
  };
  const initial=await read(),reason=available(initial,mode);
  if(!reason)return;
  if(reason!==UNBOUND)throw Error(reason);
  check();
  if(await service.send('try')!=='trial')throw Error(BUSY);
  pending=true;
  for(let i=0;i<100;i++){
   await sleep(100);check();
   if(!output.cr||!output.cr.ready)continue;
   if(!output.slotVerified){
    if(i%10===0)output.cr.status();
    continue;
   }
   const a=await read();
   if(!a.verified||!output.layers.map)throw Error(FAILED);
   await sleep(300);check();
   const b=await read();
   if(!b.verified||!output.slotVerified||!output.layers.map)throw Error(FAILED);
   if(await service.send('keep')!=='kept')throw Error(FAILED);
   pending=false;return;
  }
  throw Error(FAILED);
 }finally{
  try{if(pending&&await service.send('revert')!=='stock')throw Error(RETRY);}
  finally{service.close();}
 }
}
class Slot105Trial{
 constructor(active,save=false,service=new Service()){this.active=active;this.save=save;this.service=service;}
 async prepare(output,report,wait){
  const cr=output.cr;
  const info=report.slot105={temporary:false,saveRequested:this.save};
  const snap=info.before=await displayReport(cr,{}, {timeout:1400});
  await wait(0);
  if(snap.error||!require('./kombi-backplate').layout(cr.targets,'slot105').reported)throw Error(FAILED);
  const mode=info.service=await this.service.send('status');
  const reason=available(binding(snap.status),mode);
  if(reason&&reason!==UNBOUND)throw Error(reason);
  if(reason){
   if(!this.active())throw Error(STOP);
   if(await this.service.send('try')!=='trial')throw Error(BUSY);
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
  const info=report.slot105;
  try{
   if(!info)return;
   if(this.save&&report.phase==='completed'&&this.active()&&output.slotVerified&&output.cr.ready&&
      !report.events.some(e=>e.event==='refused')&&report.snapshots.length===2&&
      report.snapshots.every(s=>binding(s.status).verified)){
    if(await this.service.send(info.temporary?'keep':'status')!=='kept')throw Error(FAILED);
    info.saved=true;info.temporary=false;info.service='kept';
    return;
   }
   if(info.temporary){
    const mode=await this.service.send('revert');
    info.restored=mode==='stock'&&await confirmStock(output,sleep);
    if(!info.restored)throw Error(RETRY);
   }
   if(this.save&&report.phase==='completed')throw Error(FAILED);
  }finally{this.service.close();}
 }
}
module.exports={ensureDefault,Slot105Trial,Service,installed,release,parked,available,UNBOUND,STOP,FAILED,RETRY,INSTALL};
