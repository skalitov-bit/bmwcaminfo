'use strict';
const https=require('https');
const TTL=15*60*1000;
const texts={
 ru:['ПРОВЕРЬТЕ ДАТУ MGU','Не удалось проверить срок действия сертификата. Сверьте дату и время с телефоном.',
 'На 15 минут для ручной загрузки карт и базы камер. Часы автомобиля не изменятся.',
 'ГОД','МЕСЯЦ','ДЕНЬ','ЧАС','МИН','ОТМЕНА','ВРЕМЯ ВЕРНО • ПРОДОЛЖИТЬ',
 'ПРОВЕРЬТЕ ДАТУ MGU','ПОВТОРИТЕ ЗАГРУЗКУ НА СТОЯНКЕ','ЗАГРУЗКА ОТМЕНЕНА','СЕРТИФИКАТ НЕ ПРОШЁЛ ПРОВЕРКУ','ОШИБКА РЕЗЕРВНОЙ ЗАГРУЗКИ'],
 en:['CHECK THE MGU DATE','Certificate date check failed. Match the date and time to your phone.',
 'For manual map and camera downloads for 15 minutes. The car clock will stay unchanged.',
 'YEAR','MONTH','DAY','HOUR','MIN','CANCEL','TIME CORRECT • CONTINUE',
 'CHECK THE MGU DATE','RETRY MANUALLY WHEN PARKED','DOWNLOAD CANCELLED','CERTIFICATE CHECK FAILED','BACKUP DOWNLOAD FAILED'],
 de:['MGU-DATUM PRÜFEN','Zertifikatszeit ungültig. Datum und Uhrzeit mit dem Handy abgleichen.',
 'Für manuelle Karten- und Kameradaten-Downloads für 15 Minuten. Die Fahrzeuguhr bleibt unverändert.',
 'JAHR','MONAT','TAG','STUNDE','MIN','ABBRECHEN','ZEIT STIMMT • WEITER',
 'MGU-DATUM PRÜFEN','IM STAND MANUELL ERNEUT VERSUCHEN','DOWNLOAD ABGEBROCHEN','ZERTIFIKATSPRÜFUNG FEHLGESCHLAGEN','ERSATZDOWNLOAD FEHLGESCHLAGEN']
};
function strings(){return texts[require('./i18n').language()]||texts.ru;}
function failure(e){
 const s=String(e&&e.message||e);
 if(!/^DATE_DOWNLOAD_/.test(s))return null;
 const t=strings();
 return {title:t[s==='DATE_DOWNLOAD_CLOCK'?10:s==='DATE_DOWNLOAD_CANCELLED'?12:s==='DATE_DOWNLOAD_CERTIFICATE'?13:14],
 lines:s==='DATE_DOWNLOAD_CLOCK'?[t[11]]:[]};
}
function dateError(e){
 return !!e&&(/^(CERT_HAS_EXPIRED|CERT_NOT_YET_VALID)$/.test(e.code)||
  !e.code&&/^certificate (has expired|is not yet valid)$/i.test(e.message));
}
function monotonic(){const t=process.hrtime();return t[0]*1000+Math.floor(t[1]/1e6);}
function pad(v){return (v<10?'0':'')+v;}
function days(y,m){return new Date(Date.UTC(y,m,0)).getUTCDate();}
class UpdateClock {
 constructor(o){
  this.o=o;this.tick=o.tick||monotonic;this.pending=null;this.session=null;this.buttons=[];
 }
 log(s){if(this.o.log)this.o.log('UPDATE_CLOCK '+s);}
 reset(){
  const s=this.session;
  if(s){this.session=null;clearTimeout(s.timer);s.client.close();}
 }
 check(){if(this.pending&&!this.o.canAsk(this.pending.kind))this.answer(false);}
 close(){this.answer(false);this.reset();}
 async run(kind,interactive,operation,normalGet){
  // The automatic check never uses an override, even within an approved session.
  if(this.session&&this.tick()-this.session.start>=TTL)this.reset();
  if(!interactive()||!this.session){
   try{return await operation(normalGet||https.get);}
   catch(e){
    if(!dateError(e))throw e;
    this.log(kind+' '+(e.code||e.message));
    if(!interactive())throw Error('DATE_DOWNLOAD_CLOCK');
    if(!this.session){
     if(this.pending||!this.o.canAsk(kind))throw Error('DATE_DOWNLOAD_CLOCK');
     if(!await this.ask(kind))throw Error('DATE_DOWNLOAD_CANCELLED');
    }
   }
  }
  const s=this.session;
  if(!s)throw Error('DATE_DOWNLOAD_EXPIRED');
  const clock=()=>{
   const elapsed=this.tick()-s.start;
   if(s!==this.session||elapsed<0||elapsed>=TTL)throw Error('DATE_DOWNLOAD_EXPIRED');
   return s.time+elapsed;
  };
  try{
   const result=await operation((options,cb)=>s.client.get(options,cb,clock));
   this.log(kind+' transfer complete');return result;
  }catch(e){
   if(/^DATE_DOWNLOAD_/.test(e.message)&&s===this.session)this.reset();
   this.log(kind+' failure '+String(e.code||e.message).slice(0,55));throw e;
  }
 }
 ask(kind){
  const now=new Date(),zone=-now.getTimezoneOffset();
  const valid=now.getFullYear()>=2026&&now.getFullYear()<=2099;
  // A starting point for the editor only. Never trusted without explicit confirmation.
  this.values=[valid?now.getFullYear():2026,valid?now.getMonth()+1:12,valid?now.getDate():20,
    now.getHours(),now.getMinutes(),zone];
  this.mgu=now.toISOString().slice(0,16).replace('T',' ')+' UTC';
  return new Promise(resolve=>{
   this.pending={kind,resolve};this.arm();this.o.change();
  });
 }
 arm(){clearTimeout(this.timeout);this.timeout=setTimeout(()=>this.answer(false),120000);}
 answer(ok){
  const p=this.pending;if(!p)return;
  this.pending=null;this.buttons=[];clearTimeout(this.timeout);
  if(ok&&this.o.canAsk(p.kind)){
   const v=this.values,time=Date.UTC(v[0],v[1]-1,v[2],v[3],v[4])-v[5]*60000;
   const client=this.o.client?this.o.client():require('./date-transport').session(this.o.dataDir);
   this.session={client,start:this.tick(),time,timer:setTimeout(()=>this.reset(),TTL)};
   this.log(p.kind+' confirmed '+new Date(time).toISOString());
  }else this.log(p.kind+' cancelled');
  p.resolve(!!this.session);this.o.change();
 }
 adjust(i,step){
  const v=this.values,lo=[2026,1,1,0,0,-720],hi=[2099,12,days(v[0],v[1]),23,59,840];
  const next=v[i]+step*(i===5?15:1);
  v[i]=next<lo[i]?hi[i]:next>hi[i]?lo[i]:next;
  v[2]=Math.min(v[2],days(v[0],v[1]));this.arm();this.o.change();
 }
 draw(cv,style,target){
  const p=this.pending;if(!p)return;
  const C=style.colors,t=strings(),v=this.values;
  cv.fillRect(100,10,1400,500,C.panel);
  const label=(s,x,y,size,w,color)=>style.text(cv,s,x,y,size,color||C.text,{align:'center',maxWidth:w});
  label(t[0]+'   •   '+this.mgu,800,55,30,1330,C.yellow);
  label(t[1],800,99,23,1330);label(t[2],800,134,22,1330);
  this.buttons=[];
  const button=(key,s,x,y,w,h,run)=>{
   const guarded=()=>{if(this.pending===p)run();};
   this.buttons.push({x,y,w,h,run:guarded});
   cv.fillRect(x,y,w,h,C.bg);style.drawSelection(cv,x,y,w,h);
   label(s,x+w/2,y+h/2+9,25,w-16);
   target(cv,x,y,w,h,guarded,'date-get-'+key);
  };
  for(let i=0;i<6;i++){
   const x=162+i*216;
   const value=i===5?(v[i]<0?'-':'+')+pad(Math.floor(Math.abs(v[i])/60))+':'+pad(Math.abs(v[i])%60):pad(v[i]);
   label(i===5?'UTC':t[3+i],x+98,181,21,190,C.muted);
   button(i+'-plus','+',x,196,196,58,()=>this.adjust(i,1));
   label(value,x+98,304,35,194);
   button(i+'-minus','-',x,326,196,58,()=>this.adjust(i,-1));
  }
  button('cancel',t[8],162,415,450,68,()=>this.answer(false));
  button('accept',t[9],630,415,808,68,()=>this.answer(true));
 }
 tap(x,y){const b=this.buttons.find(b=>x>=b.x&&x<b.x+b.w&&y>=b.y&&y<b.y+b.h);if(b)b.run();}
}
module.exports={UpdateClock,dateError,failure,TTL};

