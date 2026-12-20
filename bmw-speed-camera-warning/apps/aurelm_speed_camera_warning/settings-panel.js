'use strict';
const {TYPES,enabled}=require('./notification-types');
const {donut}=require('./support-panel');
const i18n=require('./i18n');
const titles=require('./page-titles.json');
const names={home:'SETTINGS',alerts:'WARNINGS',sound:'SOUND',screens:'DISPLAYS',position:'DISPLAYS',range:'DISTANCE',threshold:'THRESHOLD',voice:'VOICE_MODE',close:'CLOSE_APP',eng:'ENGINEERING',stress:'ENGINEERING',layers:'ENGINEERING',widgets:'WIDGET_TESTS'};
const choices={range:'mapcam_distance',threshold:'mapcam_excess',voice:'mapcam_voice'};
const displayNames={kombi:'Приборка',hud:'HUD',both:'Приборка + HUD',off:'Выключено'};
const graphite=['#171b20','#0b0d10'];
function icon(cv,id,x,y,c){
 const line=(a,b,u,v)=>cv.line(x+a,y+b,x+u,y+v,3,c);
 const path=points=>points.slice(1).forEach((p,i)=>line(points[i][0],points[i][1],p[0],p[1]));
 const rect=(a,b,w,h,r)=>cv.strokeRoundRect(x+a,y+b,w,h,r||0,3,c);
 const arc=(r,a,b)=>{
  const points=[];for(let i=0;i<=24;i++){const t=(a+(b-a)*i/24)*Math.PI/180;points.push([Math.round(r*Math.cos(t)),Math.round(r*Math.sin(t))]);}
  path(points);
 };
 if(id==='alerts'){path([[-18,10],[-13,3],[-13,-6],[-10,-13],[-5,-17],[5,-17],[10,-13],[13,-6],[13,3],[18,10],[-18,10]]);line(-4,16,4,16);}
 if(id==='sound'){path([[-20,-6],[-12,-6],[-2,-16],[-2,16],[-12,6],[-20,6],[-20,-6]]);arc(11,-48,48);arc(20,-48,48);}
 if(id==='screens'){rect(-18,-16,36,32,4);line(-18,-6,18,-6);line(-6,-6,-6,16);}
 if(id==='maps'){path([[-18,-12],[-6,-18],[6,-12],[18,-18],[18,12],[6,18],[-6,12],[-18,18],[-18,-12]]);line(-6,-18,-6,12);line(6,-12,6,18);}
 if(id==='language'){line(-20,-11,6,-11);line(-7,-17,-7,-11);path([[0,-10],[-6,1],[-18,11]]);line(-15,-6,-3,6);path([[0,17],[9,-4],[18,17]]);line(4,10,14,10);}
 if(id==='support')donut(cv,x,y,32,'#15191d');
 if(id==='power'){arc(17,-48,228);line(0,-21,0,1);}
 if(id==='gps'){arc(15,0,360);line(-21,0,21,0);line(0,-21,0,21);}
 if(id==='system'){rect(-14,-14,28,28,4);rect(-6,-6,12,12);for(const n of [-8,0,8]){line(n,-20,n,-14);line(n,14,n,20);line(-20,n,-14,n);line(14,n,20,n);}}
 if(id==='phone'){rect(-11,-19,22,38,4);line(-3,13,3,13);}
 if(id==='layer'){path([[-19,-7],[0,-17],[19,-7],[0,3],[-19,-7]]);for(const n of [1,9])path([[-19,n],[0,n+10],[19,n]]);}
}
class SettingsPanel{
 constructor(){this.page='home';this.buttons=[];}
 title(){return names[this.page];}
 tap(x,y){const b=this.buttons.find(t=>x>=t.x&&x<t.x+t.w&&y>=t.y&&y<t.y+t.h);if(b)b.run();}
 draw(cv,style,target,s,a){
  const page=this.page,C=style.colors,txt=style.text,top=style.expanded?14:74;
  this.buttons=[];
  style.heading(cv,page==='stress'?'СТРЕСС-ТЕСТ ГРАФИКИ':page==='layers'?'СЛОЙ ПРИБОРКИ':page==='eng'?'ИНЖЕНЕРНОЕ МЕНЮ':titles[this.title()][0].toUpperCase(),'');
  const hit=(key,x,y,w,h,run)=>{
   const item={x,y,w,h,run:()=>{if(a.active(page))run();}};this.buttons.push(item);
   target(cv,x,y,w,h,()=>{if(this.buttons.indexOf(item)>=0)item.run();},key);
  };
  const goto=p=>()=>a.open(p);
  const label=(v,x,y,w,size=24,color=C.text,align='left')=>txt(cv,v,x,Math.round(y+size*.35),size,color,{maxWidth:w,align});
  const right=(v,x,y,w,size,color)=>label(v,x,y,w,size,color,'right');
  const center=(v,x,y,w,size,color)=>label(v,x,y,w,size,color,'center');
  const line=(x,y,u,v)=>cv.line(x,y,u,v,3,C.text);
  const arrow=(x,y)=>{line(x-6,y-9,x+3,y);line(x+3,y,x-6,y+9);};
  const mark=(x,y,on)=>{cv.fillRect(x-15,y-15,30,30,on?C.red:'#353c44');if(on){line(x-9,y,x-3,y+6);line(x-3,y+6,x+9,y-7);}};
  const foot=(key,x,w,text,run,check,danger)=>{
   cv.fillRect(x,458,w,58,danger?'#42151c':C.panel);
   if(check!==undefined)mark(x+30,487,check);
   if(text==='НАЗАД'){line(x+32,477,x+22,487);line(x+22,487,x+32,497);}
   center(text,x+w/2+(check!==undefined?20:0),487,w-(check!==undefined?64:26),21);
   hit(key,x,458,w,58,run);
  };
  const back=p=>foot('settings-back',266,176,'НАЗАД',goto(p));
  const row=k=>s.rows.find(r=>r.key===k);
  const value=k=>row(k).labels[s.index(row(k))];
  const on=k=>s.index(row(k))===0;
  const toggle=k=>()=>a.set(k,on(k)?1:0);
  const count=ch=>TYPES.filter(t=>enabled(s.get,ch,t.id)).length+' / '+TYPES.length;
  const grid=items=>{
   const step=Math.floor((454-top)/3);
   items.forEach(([key,id,title,sub,run],i)=>{
    const x=266+i%2*664,y=top+Math.floor(i/2)*step,h=step-12,cy=Math.round(y+h/2);
    cv.rampRect(x,y,650,h,0,graphite);icon(cv,id,x+54,cy,C.text);
    label(title,x+102,cy-16,480,29);label(sub,x+102,cy+23,480,21,C.muted);
    arrow(x+608,cy);hit(key,x,y,650,h,run);
   });
  };
  if(page==='home'){
   grid([['settings-alerts','alerts','УВЕДОМЛЕНИЯ','Типы точек и дистанция',goto('alerts')],
    ['settings-sound','sound','ЗВУК','Голос, бипер и микшер',goto('sound')],
    ['settings-displays','screens','ДИСПЛЕИ',displayNames[s.display],goto('screens')],
    ['settings-city-maps','maps','КАРТЫ','Загрузка и хранение',a.maps],
    ['settings-language','language','ЯЗЫК / LANGUAGE',{en:'English',de:'Deutsch',ru:'Русский'}[i18n.language()],a.language],
    ['settings-support','support','ПОДДЕРЖАТЬ ПРОЕКТ','CloudTips / Buy Me a Coffee',a.support]]);
   label(s.health[0],270,486,640,19,C.muted);
   foot('warning-setting-auto_monitor',930,322,'Автозапуск контроля',toggle('auto_monitor'),on('auto_monitor'));
   foot('settings-close',1264,316,'ЗАКРЫТЬ ПРОГРАММУ',goto('close'));return;
  }
  if(page==='widgets'){
   const t=s.widgetTest;
   label('Добавьте малый виджет SpeedCAM на главный экран BMW.',270,top+22,1300,25);
   label('На стоянке выберите пробу и нажмите HOME. Через 30 секунд вернутся обычные показания.',270,top+61,1300,22,C.muted);
   const y=top+100;
   [['icon','ЗНАЧОК КАМЕРЫ','GraphicReplacement'],['banner','БАННЕР','Map'],['cycle','СМЕНА ЗНАКОВ','40 / 60 / 90']].forEach(([mode,title,detail],i)=>{
    const x=266+i*442;
    cv.rampRect(x,y,430,122,0,t.mode===mode?['#861a28','#281014']:graphite);
    center(title,x+215,y+43,390,28);center(detail,x+215,y+86,394,22,C.muted);
    hit('widget-'+mode,x,y,430,122,()=>a.startWidget(mode));
   });
   label(t.message,270,y+172,1140,26,C.yellow);
   if(t.seconds)right(t.seconds+' s',1560,y+172,132,27);
   if(t.confirm){
    label('Вернитесь в SpeedCAM и отметьте, было ли видно изображение.',270,y+226,1300,22,C.muted);
    foot('widget-yes',636,288,'БЫЛО ВИДНО',()=>a.confirmWidget(true),t.visible===true);
    foot('widget-no',936,288,'НЕ БЫЛО ВИДНО',()=>a.confirmWidget(false),t.visible===false);
   }
   foot('widget-back',266,228,'НАЗАД',a.backWidgets);
   if(t.seconds)foot('widget-stop',1250,330,'ОСТАНОВИТЬ ПРОБУ',a.stopWidget);
   return;
  }
  if(page==='layers'){
   const y=top+54;
   label('Выберите режим вывода',270,top+22,900,23,C.muted);
   ['map','panel','slot105','slot103'].forEach((value,i)=>{
    const x=266+i*331,selected=s.savedLayer===value;
    cv.rampRect(x,y,319,112,0,selected?['#861a28','#281014']:graphite);
    mark(x+38,y+56,selected);
    center(['MAP','PANEL','SLOT 0x105','SLOT 0x103'][i],x+175,y+56,246,28);
    hit('kombi-'+value,x,y,319,112,()=>a.chooseLayer(value));
   });
   label(s.layerMessage||'Выбор 0x105 или 0x103 запустит проверку на стоянке и сохранит режим при успехе.',270,y+153,1300,24,C.yellow);
   label('Кнопка «Проба» покажет Стрелку на приборке и HUD без сохранения.',270,y+205,1300,21);
   label('При смене слота SpeedCAM Cluster Service перезапустит графический сервис.',270,y+245,1300,21,C.muted);
   label('Временная проба завершится автоматически. Возможен перерыв в работе других приложений.',270,y+281,1300,21,C.muted);
   foot('kombi-back',266,230,'НАЗАД',a.backLayer);
   if(s.layerBusy)foot('kombi-trial',1030,550,'ОСТАНОВИТЬ ПРОБУ',()=>a.trySlot(false));
   else{
    foot('kombi-trial',604,480,'ПРОБА 0x105 + HUD',()=>a.trySlot(false,'slot105'));
    foot('kombi-trial103',1100,480,'ПРОБА 0x103 + HUD',()=>a.trySlot(false,'slot103'));
   }
   return;
  }
  if(page==='stress'){
   const t=s.stress,r=t.report;
   label((r&&r.launch!=='current'?i18n.t(r.launch==='cold'?'ХОЛОДНЫЙ СТАРТ':'ПОСЛЕ ПРОГРЕВА')+' · ':'')+i18n.t(t.message()),270,top+24,556,24,t.running?C.text:C.yellow);
   center('SpeedCAM   /   HUD + KOMBI   /   0.9.141',1184,top+25,655,22);
   label('HUD + KOMBI   ·   '+(t.running&&r&&r.speedKmh?r.speedKmh:'60 / 90 / 130 / 180')+' km/h',270,top+76,560,23);
   label('Только на стоянке · P · 0 км/ч',270,top+116,560,21,C.muted);
   const audio=r&&r.audio;
   const status=audio&&(!audio.volume?'Звук выключен':audio.errors?'Ошибка звука · см. отчёт':
    !t.running&&(!audio.voiceOk||!audio.beeperAcks)?'Нет подтверждения звука':null);
   label(status||'Голос + динамический бипер',270,top+157,560,21,status?C.yellow:C.muted);
   if(r){
    label(Math.min(30,Math.floor(r.ms/1000))+' / 30 s     ·     '+r.alerts+' / 10',270,top+212,545,26);
    label('MAX GAP   '+r.maxGapMs+' ms',270,top+254,545,23);
    const digits=r.digits;
    label(digits&&digits.hud&&digits.kombi?'HUD / KOMBI   ·   CMD Hz   '+(digits.hud.commandHz||0)+' / '+(digits.kombi.commandHz||0):
     'HUD / KOMBI  ·  TICKS    '+r.hud+' / '+r.kombi,270,top+294,540,20);
   }
   if(t.running)t.paint(cv,842,top+60,720,276);
   else{
    cv.rampRect(842,top+60,720,276,0,graphite);
    center(r?'GPU   '+r.gpu+'     PNG   '+r.png:'HUD  +  KOMBI',1202,top+130,690,30);
    center(r?'Cluster Render   '+Math.round(r.bytes/1024)+' KB':'GPU  /  PNG  /  Cluster Render',1202,top+196,690,22,C.muted);
    if(audio)center(i18n.t('Ответы сервиса')+'    '+i18n.t('Голос')+' '+audio.voiceOk+'/'+audio.voiceRequests+
     '   ·   '+i18n.t('Бипер')+' '+audio.beeperAcks+'/'+audio.beeperUpdates,1202,top+260,690,21,C.muted);
    else center('Используется выбранный микшер',1202,top+260,690,21,C.muted);
   }
   foot('stress-back',266,198,'НАЗАД',a.exitStress);
   if(!t.running&&r)foot('stress-report',490,510,'ОТЧЁТ НА ТЕЛЕФОН',()=>{a.exitStress();a.phone();});
   if(t.running)foot('stress-stop',1030,550,'ОСТАНОВИТЬ ПРОБУ',()=>t.stop(),undefined,true);
   else{
    foot('stress-cold',1020,270,'ХОЛОДНЫЙ СТАРТ',()=>t.start('cold'));
    foot('stress-start',1300,280,'ПОСЛЕ ПРОГРЕВА',()=>t.start('warm'));
   }
   return;
  }
  if(page==='eng'){
   grid([['motion-diagnostics','gps','GPS И СКОРОСТЬ','Навигация и датчик скорости',a.gps],
    ['engineering-system','system','СИСТЕМА И БАЗА',s.version,a.system],
    ['engineering-audio','sound','КАНАЛЫ ЗВУКА',s.health[1],a.audio],
    ['engineering-displays','screens','ЛОГ HUD + ПРИБОРКА','Совместный вывод',a.log],
    ['engineering-kombi-target','layer','СЛОЙ ПРИБОРКИ',s.layer,a.layer],
    ['engineering-phone','phone','ОТЧЁТ НА ТЕЛЕФОН','Доступ по Wi-Fi',a.phone]]);
   foot('engineering-back',266,196,'НАЗАД',a.home);
   foot('engineering-widget',476,270,'МАЛЫЙ ВИДЖЕТ',a.widgets);
   foot('engineering-stress',760,306,'СТРЕСС-ТЕСТ ГРАФИКИ',a.stress);
   foot('engineering-test',1080,500,'ТЕСТ ГОЛОСА И ДИСПЛЕЕВ',a.test);return;
  }
  if(page==='close'){
   cv.rampRect(266,top,1314,440-top,0,graphite);icon(cv,'power',923,top+80,C.text);
   center('Закрыть SpeedCAM?',923,top+156,1100,34);
   center('Контроль камер остановится. Автозапуск будет отключён.',923,top+220,1190,25);
   center(s.error||'Для возобновления откройте SpeedCAM через ярлык.',923,top+268,1190,22,s.error?C.yellow:C.muted);
   back('home');foot('settings-cancel',946,250,'ОТМЕНА',goto('home'));
   foot('settings-confirm',1210,370,'ЗАКРЫТЬ ПРОГРАММУ',a.close,undefined,true);return;
  }
  if(page==='position'){
   s.position.draw(cv,style,hit,foot,label,center,top,goto('screens'));return;
  }
  if(page==='screens'){
   const step=Math.floor((442-top-96)/5),ty=top+4*step;
   Object.keys(displayNames).forEach((k,i)=>{
    const y=top+i*step,cy=Math.round(y+(step-8)/2),active=k===s.display;
    if(active)style.drawSelection(cv,266,y,650,step-8);else cv.rampRect(266,y,650,step-8,0,graphite);
    label(displayNames[k],288,cy,530,27);if(active)mark(868,cy,true);
    hit('display-'+k,266,y,650,step-8,()=>a.display(k));
   });
   const level=s.kombiTransparency;
   cv.fillRect(266,ty,650,88,C.panel);
   center('Прозрачность подложки приборки',591,ty+23,430,22,C.muted);
   center(level+'%',591,ty+59,200,30,C.yellow);
   for(const delta of [-5,5]){
    const plus=delta>0,x=plus?824:266,cx=x+46;
    const color=(plus?level===100:level===0)?C.muted:C.text;
    cv.rampRect(x,ty,92,88,0,graphite);
    cv.line(cx-14,ty+44,cx+14,ty+44,4,color);
    if(plus)cv.line(cx,ty+30,cx,ty+58,4,color);
    hit('kombi-transparency-'+(plus?'plus':'minus'),x,ty,92,88,()=>a.changeTransparency(delta));
   }
   const sy=ty+96,cy=Math.round((sy+442)/2),rounded=s.kombiShape==='rounded';
   cv.rampRect(266,sy,650,442-sy,0,graphite);
   label('Форма подложки',288,cy,260,23);
   right(rounded?'Прямоугольная':'Стандартная',813,cy,259,23,C.yellow);
   if(rounded)cv.roundRect(835,cy-10,58,20,4,C.text);
   else cv.quad([[835,cy+10],[846,cy-10],[882,cy-10],[893,cy+10]],C.text);
   hit('settings-kombi-shape',266,sy,650,442-sy,a.toggleKombiShape);
   cv.fillRect(930,top,650,442-top,C.panel);
   const hudHeight=78;
   label('HUD',964,top+21,95,22,C.muted);
   label(i18n.t(s.hud.banner==='short'?'Сокращённый':'Полный')+' / '+s.hud.scale+'%',1040,top+21,490,25);
   label(s.hud.stripe?'Полоса включена':'Полоса выключена',964,top+55,555,21,C.muted);
   const fit=require('./widget-layout').layout(s.get('widget_fit'));
   const controls=[
    ['settings-cluster-layer','СЛОЙ ПРИБОРКИ',require('./kombi-slot').label(s.savedLayer),a.layer],
    ['settings-kombi-position','Положение баннера',null,goto('position')],
    ['settings-hud-position','Настроить HUD',null,a.hud],
    ['settings-large-widget','Большой виджет',s.get('large_widget')==='radar'?'РАДАР':'КАРТА',a.toggleWidget],
    ['settings-widget-fit','Размер графики',fit.label,a.resizeWidget]
   ];
   controls.forEach(([key,title,detail,run],i)=>{
    const step=Math.floor((448-top-hudHeight)/controls.length),y=top+hudHeight+i*step,cy=y+Math.round((step-6)/2);
    cv.rampRect(956,y,596,step-6,0,graphite);
    label(title,982,cy,detail?320:465,24);
    if(detail)right(detail,1526,cy,204,24,C.yellow);else arrow(1516,cy);
    hit(key,956,y,596,step-6,run);
   });
   back('home');label(s.status||'ВЫБЕРИТЕ ДИСПЛЕЙ',470,487,660,20,C.muted);
   foot('settings-test',1150,430,'Проверить дисплеи',a.testScreens);return;
  }
  const choice=choices[page],warning=s.force&&!choice;
  const rows=choice?row(choice).labels.map((v,i)=>[choice+'-'+i,v,'',()=>a.set(choice,i),i===s.index(row(choice))]):
   page==='alerts'?[['banner_types','БАННЕРЫ',count('banner'),()=>a.types('banner')],['voice_types','Голосовые уведомления',count('voice'),()=>a.types('voice')],
    ['mapcam_distance','Дистанция',value('mapcam_distance'),goto('range')],['mapcam_excess','Порог превышения',value('mapcam_excess'),goto('threshold')],
    ['mapcam_repeat200','Повтор за 200 м',value('mapcam_repeat200'),toggle('mapcam_repeat200'),on('mapcam_repeat200')]]:
   [['notification_volume','Общая громкость'],['mapcam_voice','Голос',value('mapcam_voice'),goto('voice')],
    ['notification_beeper','Бипер'],
    ['beeper_sound','Звук бипера','',a.tone],['mixer','Микшер звука','Голос, бипер и музыка',a.mixer]];
  const step=Math.floor(((warning?392:452)-top)/rows.length);
  rows.forEach(([key,title,detail,run,checked],i)=>{
   const y=top+i*step,h=step-7,cy=Math.round(y+h/2);
   if(choice&&checked)style.drawSelection(cv,266,y,1314,h);else cv.rampRect(266,y,1314,h,0,graphite);
   label(title,292,cy,choice?1120:595,25);
   if(key==='notification_beeper'){
    const r=row(key),current=r.values[s.index(r)],enabled=current!=='off';
    const select=mode=>()=>a.set(key,r.values.indexOf(mode));
    if(!enabled)right(value(key),802,cy,316,22,C.muted);
    mark(852,cy,enabled);
    hit('warning-setting-'+key,266,y,632,h,select(enabled?'off':'auto'));
    ['auto','always'].forEach((mode,i)=>{
     const x=910+i*340,w=330;
     if(current===mode)style.drawSelection(cv,x,y,w,h);
     else cv.fillRect(x,y+3,w,h-6,'#24292f');
     center(r.labels[r.values.indexOf(mode)],x+w/2,cy,w-20,23);
     hit('warning-setting-'+key+'-'+mode,x,y,w,h,select(mode));
    });
    return;
   }
   if(key==='notification_volume'){
    for(let n=0;n<5;n++)cv.fillRect(1132+n*48,cy-8,42,16,n<=s.index(row(key))?C.red:'#343d45');
    [-1,1].forEach(d=>{const x=d<0?988:1438;cv.fillRect(x,y+3,130,h-6,'#24292f');center(d<0?'-':'+',x+65,cy,125,34);hit(d<0?'volume-down':'volume-up',x,y,130,h,()=>a.volume(d));});return;
   }
   right(detail,1498,cy,580,22,C.muted);
   if(checked===undefined)arrow(1540,cy);else if(!choice||checked)mark(1540,cy,checked);
   hit(key==='mixer'?'settings-mixer':'warning-setting-'+key,266,y,1314,h,run);
  });
  if(warning){
   label('Внимание! Включен принудительный режим тестирования голосовых уведомлений!',280,405,1260,18,C.yellow);
   label('Для отключения зайдите в инж. меню, нажав настройки 10 раз. > Каналы звука',280,431,1260,18,C.yellow);
  }
  back(choice?page==='voice'?'sound':'alerts':'home');
  if(page==='alerts'){label('Баннеры и голос настраиваются отдельно',470,487,730,19,C.muted);foot('settings-sound',1230,350,'ЗВУК',goto('sound'));}
  if(page==='sound'){label(s.health[1],470,487,605,17,C.muted);foot('warning-setting-voice_types',1090,490,'Типы голосовых уведомлений',()=>a.types('voice'));}
 }
}
module.exports={SettingsPanel};
