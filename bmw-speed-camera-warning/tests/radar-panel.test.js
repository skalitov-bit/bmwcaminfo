'use strict';
// Run with the staged source/javascript directory containing the MGU kit.
const fs=require('fs'),path=require('path'),assert=require('assert');
const root=path.resolve(process.argv[2]),load=n=>require(path.join(root,n));
const style=load('screen-style'),i18n=load('i18n'),{drawHit,excludeRect}=load('radar-panel');
const {ExclusionPanel}=load('point-exclusions'),{Recorder,play}=load('kit/record'),{Canvas}=load('kit/canvas');
const camera={id:'a',typeNamespace:'mapcam',mapcamTypeCode:1,limit:60,camera_model:'СТРЕЛКА',controlMask:13};
const cases=[
 ['long-name',{camera_model:'АВТОУРАГАН ВСМ2 КОНТРОЛЬ ТРАНСПОРТА',rearCapture:true},{phase:'rear',speeding:true},['ЗА КАМЕРОЙ','+30 КМ/Ч']],
 ['two-signs',{mapcamTypeCode:13,limit:null,controlMask:12},{},['РЕМЕНЬ','ТЕЛЕФОН','ЛИМИТ','Н/Д']],
 ['section',{mapcamTypeCode:4,controlMask:2},{phase:'section',averageKmh:73,partialSection:true,useAverage:true,speeding:true},['ДО КОНЦА УЧАСТКА','ЧАСТ. СРЕДНЯЯ','73 КМ/Ч','+13 КМ/Ч']],
 ['school',{mapcamTypeCode:22},{},['ШКОЛА / ПЕРЕХОД','ДО ТОЧКИ']],
 ['regular',{}, {},['СТРЕЛКА','АКТИВНОЕ УВЕДОМЛЕНИЕ','РЕМЕНЬ','ТЕЛЕФОН']]
];
for(const gpu of [false,true])for(const language of ['ru','en']){
 i18n.setLanguage(language);
 for(const [name,props,state,expected] of cases){
  const c=Object.assign({},camera,props),labels=[];
  const cv=(gpu?new Recorder(1600,520):new Canvas(1600,520)).clear(style.colors.bg);
  style.heading(cv,'РАДАР','КАМЕРА ПО ХОДУ ДВИЖЕНИЯ');
  cv.roundRect(266,74,1314,436,0,style.colors.panel);
  style.drawNav(cv,'RADAR','',gpu?'GPU':'PNG');
  const tracked=Object.assign({},style,{text(canvas,s,x,y,size,color,options){
   labels.push(s);
   const max=options.maxWidth;
   assert(x+(options.align==='center'?max/2:max)<=1581);
   if(y>=410&&s!=='ИСКЛЮЧИТЬ')assert(x+max<excludeRect.x);
   style.text(canvas,s,x,y,size,color,options);
  }});
  drawHit(cv,tracked,{camera:c,distanceM:1250,state,active:true},null,{speedKmh:90},false);
  new ExclusionPanel({},()=>{},()=>{}).entry(cv,tracked,()=>{},excludeRect,c);
  for(const s of expected.concat(['ИСКЛЮЧИТЬ','1250 М']))assert(labels.includes(s),s+' missing from '+name);
  if(name==='school'||name==='two-signs')assert(!labels.includes('ПРЕВЫШЕНИЕ'));
  if(name==='school')assert(!labels.includes('ЛИМИТ')&&!labels.includes('РЕМЕНЬ'));
  if(language==='en')assert.equal(i18n.t('РЕМЕНЬ')+' '+i18n.t('ТЕЛЕФОН'),'SEAT BELT PHONE');
  const display=gpu?play(cv.words(),new Canvas(1600,520)):cv;
  if(gpu&&process.env.BMW_PREVIEW_DIR)fs.writeFileSync(path.join(process.env.BMW_PREVIEW_DIR,'radar-'+name+'-'+language+'.png'),display.png());
 }
}
console.log('PASS radar layout GPU and PNG, RU/EN, long model, rear, two controls without limit, partial average, school, normal speed');
