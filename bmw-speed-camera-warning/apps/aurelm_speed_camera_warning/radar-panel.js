'use strict';
const {hudLabels}=require('./camera-label');
const {iconFor,policeKind}=require('./point-kind');
const {hazardKind}=require('./notification-types');
const {radarSigns}=require('./control-canvas');
const {gpsMessage}=require('./gps-message');
const font=require('./cluster-text');
const i18n=require('./i18n');

const excludeRect={x:1267,y:427,w:275,h:68};

function drawHit(cv,style,hit,presentation,fix,lowAccuracy){
 const C=style.colors,c=hit.camera,labels=hudLabels(c);
 const text=(s,x,y,size,maxWidth,color=C.text,align='left')=>
  style.text(cv,s,x,y,size,color,{maxWidth,align});
 const center=(s,x,y,size,w,color)=>text(s,x,y,size,w,color,'center');
 const police=policeKind(c),hazard=hazardKind(c);
 const limit=!police&&!hazard&&Number.isFinite(c.limit)&&c.limit>0?c.limit:null;
 const estimated=presentation&&presentation.estimated,st=hit.state;
 const distance=Math.round(presentation?presentation.distanceM:hit.distanceM)+' М';
 const phase=estimated?gpsMessage('reserve'):st&&st.phase==='section'?'ДО КОНЦА УЧАСТКА':
  st&&st.phase==='rear'?(police?'ЗА ПОСТОМ':'ЗА КАМЕРОЙ'):hazard?'ДО ТОЧКИ':police?'ДО ПОСТА':'ДО КАМЕРЫ';
 const count=radarSigns(cv,c,925,229,(label,x)=>center(label,x,366,24,170,C.muted));
 if(count){
  // The left column may use the space freed by missing controls. The sign
  // group stays centred and never follows the changing number of metres.
  const room=225+(3-count)*96;
  iconFor(c).drawCanvas(cv,306,116,82,67,[245,249,252]);
  const name=labels.model||labels.control;
  const detail=labels.model&&labels.control!=='СКОРОСТЬ'&&labels.control!==name?labels.control:'';
  const localized=i18n.t(name).toUpperCase();
  if(font.width(localized,24)>room){
   const mid=Math.ceil(localized.length/2);
   const cut=localized.split('').reduce((best,ch,i)=>ch===' '&&Math.abs(i-mid)<Math.abs(best-mid)?i:best,0);
   const split=cut&&Math.abs(cut-mid)<mid/2?cut:mid;
   text(localized.slice(0,split),413,134,30,room);
   text(localized.slice(split).trim(),413,168,30,room);
   if(detail)text(detail,413,204,23,room,C.muted);
  }else{
   text(name,413,detail?146:162,43,room);
   if(detail)text(detail,413,185,26,room,C.muted);
  }
  text(distance,303,328,122,319);
  text(phase,311,376,25,312,estimated?C.yellow:C.muted);
 }else{
  // Posts, road hazards and cameras without control metadata have no badges.
  const cx=police||hazard?1220:987;
  iconFor(c).drawCanvas(cv,309,178,162,134,[245,249,252]);
  const width=police||hazard?454:262;
  text(labels.control,507,labels.model?226:264,44,width);
  if(labels.model)text(labels.model,507,283,31,width,C.muted);
  center(distance,cx,261,122,police||hazard?560:390);
  center(phase,cx,321,25,police||hazard?560:390,estimated?C.yellow:C.muted);
 }
 if(limit!==null)style.speedSign(cv,limit,1410,247,126);
 else if(!police&&!hazard){
  center('ЛИМИТ',1410,224,30,245,C.muted);
  center('Н/Д',1410,298,66,245);
 }
 if(lowAccuracy)center(gpsMessage('degraded'),925,397,20,550,C.yellow);
 cv.line(305,410,1541,410,2,'#303a46');
 const average=!estimated&&st&&st.useAverage;
 const speed=average?st.averageKmh:presentation?presentation.speedKmh:fix&&fix.speedKmh;
 const measured=Number.isFinite(speed)?Math.round(speed):null;
 text(average?(st.partialSection?'ЧАСТ. СРЕДНЯЯ':'СРЕДНЯЯ'):'СКОРОСТЬ',310,471,24,128,C.muted);
 text((measured===null?'—':measured)+' КМ/Ч',456,476,38,182);
 cv.line(650,445,650,480,2,'#303a46');
 if(!estimated&&st&&st.speeding&&limit!==null&&measured!==null&&measured>limit){
  text('ПРЕВЫШЕНИЕ',687,471,24,176,C.muted);
  text('+'+(measured-limit)+' КМ/Ч',873,476,38,240,'#ff4855');
 }else if(!estimated){
  text(hit.active?'АКТИВНОЕ УВЕДОМЛЕНИЕ':'ВПЕРЕДИ · РАДИУС 4.2 КМ',687,471,24,546,C.muted);
 }
}
module.exports={drawHit,excludeRect};
