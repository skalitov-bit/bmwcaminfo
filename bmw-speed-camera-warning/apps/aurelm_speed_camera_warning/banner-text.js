'use strict';
// Display-only wording. Never shorten the stored name, speech or selector labels.
const font=require('./cluster-text'), i18n=require('./i18n');
const REAR=' / В СПИНУ';
const SHORT={
 'ЛЕЖАЧИЙ ПОЛИЦЕЙСКИЙ':'ИСК. НЕРОВНОСТЬ',
 'ШКОЛА / ПЕРЕХОД':'ШКОЛА/ПЕРЕХОД',
 'СТАЦИОНАРНЫЙ ПОСТ ДПС':'СТАЦ. ПОСТ ДПС',
 'ОСТАНОВКА/СТОЯНКА':'ОСТ./СТОЯНКА',
 'ВЕСОВОЙ КОНТРОЛЬ':'ВЕС. КОНТРОЛЬ',
 'СРЕДНЯЯ СКОРОСТЬ':'СРЕДНЯЯ СКОР.',
 'TOLL ENFORCEMENT':'TOLL CAMERA',
 'POLICE CHECKPOINT':'POLICE CHECK',
 'FIXED POLICE CHECKPOINT':'FIXED POLICE',
 'SCHOOL / CROSSING':'SCHOOL CROSSING',
 'SCHULE / ÜBERWEG':'SCHULE',
 'POLIZEIKONTROLLE':'POLIZEI',
 'FESTE KONTROLLE':'FESTE KONT.',
 'FESTE POLIZEIKONTROLLE':'POLIZEI',
 'HALTEN / PARKEN':'PARKEN',
 'STRECKENTEMPO':'SCHNITT',
 'BODENSCHWELLE':'SCHWELLE'
};
const REAR_SHORT={
 'СКОРОСТЬ':'СКОР.', 'ВСТРОЕННАЯ':'ВСТР.', 'КРАСНЫЙ СВЕТ':'КРАСН.',
 'СРЕДНЯЯ СКОРОСТЬ':'СРЕДН.', 'СРЕДНЯЯ СКОР.':'СРЕДН.',
 'МОБИЛЬНАЯ':'МОБ.', 'МОБ. ОБГОН':'ОБГОН', 'МОБ. STOP':'STOP',
 'МОБ. ПЕРЕХОД':'ПЕШЕХ.', 'ПОЛОСА ОТ':'ПОЛ. ОТ', 'КОНТРОЛЬ ПДД':'ПДД',
 'ОПЛАТА ПРОЕЗДА':'ОПЛАТА', 'ОСТАНОВКА/СТОЯНКА':'ОСТ./СТ.',
 'ВЕСОВОЙ КОНТРОЛЬ':'ВЕСЫ', 'СТОП-ЛИНИЯ':'СТОП-Л.',
 'AVERAGE SPEED':'AVG. SPEED','AVG. SPEED':'AVG SPEED','TRAFFIC RULES':'TRAFFIC',
 'TOLL ENFORCEMENT':'TOLL','STOP / PARKING':'PARKING','WEIGHT CHECK':'WEIGHT',
 'MOBILE STOP':'MOB. STOP','OVERTAKING':'PASSING','INTEGRATED':'INTEGR.'
};
function title(value,size,width){
 const rear=value.endsWith(REAR),en=i18n.language()==='en',de=i18n.language()==='de';
 const base=i18n.t(rear?value.slice(0,-REAR.length):value).toUpperCase();
 const suffix=rear?(de?' / VON HINTEN':en?' / REAR-FACING':REAR):'';
 const fits=v=>font.width(v,size)<=width;
 if(fits(base+suffix))return base+suffix;
 if(!rear)return SHORT[base]||base;
 // Keep the rear-capture warning intact, even for an unfamiliar category.
 const tail=de?' / HINTEN':en?' / REAR':REAR;
 for(const v of [base,SHORT[base],REAR_SHORT[base]]){
  if(v&&fits(v+tail))return v+tail;
 }
 return (de?'KAMERA':en?'CAMERA':'КАМЕРА')+tail;
}
function model(value,size,width){
 const name=i18n.t(value).toUpperCase();
 if(font.width(name,size)<=width)return name;
 if(name==='СТАЦИОНАРНЫЙ')return 'СТАЦИОНАРН.';
 // Future model names may be longer than the current dictionary.
 let end=name.length;
 while(end>0&&font.width(name.slice(0,end)+'...',size)>width)end--;
 return name.slice(0,end).replace(/\s+$/,'')+'...';
}
function status(value,size,width){
 if(font.width(value,size)<=width)return value;
 if(i18n.language()==='de'){
  if(value==='УЧАСТОК / ПРЕВЫШЕНИЕ')return 'ABS. / ZU HOCH';
  if(value==='ПОСЛЕ / ПРЕВЫШЕНИЕ')return 'NACH / ZU HOCH';
  if(value.startsWith('ЧАСТ. СРЕДНЯЯ '))return 'SCHNITT '+value.split(' ').pop();
  if(value==='🛰 GPS: НЕТ СИГНАЛА / РАСЧЁТ')return '🛰 GPS: GESCHÄTZT';
  return i18n.t(value);
 }
 const en=i18n.language()==='en';
 if(value==='УЧАСТОК / ПРЕВЫШЕНИЕ')return en?'SECTION / OVER':'УЧАСТОК / ПРЕВ.';
 if(value==='ПОСЛЕ / ПРЕВЫШЕНИЕ')return en?'PAST / OVER':'ПОСЛЕ / ПРЕВ.';
 if(value.startsWith('ЧАСТ. СРЕДНЯЯ '))return (en?'PART AVG. ':'ЧАСТ. СРЕД. ')+value.split(' ').pop();
 if(value==='🛰 GPS: НЕТ СИГНАЛА / РАСЧЁТ')return en?'🛰 GPS: ESTIMATED':'🛰 GPS: НЕТ / РАСЧЁТ';
 return value;
}
function distance(metres){
 return String(Math.max(0,Math.round(metres||0)))+(i18n.language()==='ru'?' м':' m');
}
function limit(px,iw,ih,scale,x,y,value,nominal){
 const label=String(value);
 // Centre on the cap height of the actual digits, including three-digit signs.
 const size=font.fittedSize(label,nominal,42);
 font.draw(px,iw,ih,scale,label,x,y-font.capHeight(size)/2,size,[20,29,38,255],{align:'center',snapOrigin:true});
}
module.exports={title,model,status,distance,limit};
