'use strict';
const fs=require('fs'),path=require('path');
const DEFAULT={x:190,y:182},AREA={w:800,h:480},CARD={w:420,h:116};
function normalize(p){
 p=p||{};
 const short=require('./hud-compact').GEOMETRY;
 const card=p.banner==='short'?{w:short.W,h:short.H}:CARD;
 const scale=typeof p.scale==='number'&&Number.isFinite(p.scale)?Math.max(70,Math.min(100,Math.round(p.scale/5)*5)):100;
 const w=Math.ceil(card.w*scale/100),h=Math.ceil(card.h*scale/100);
 const axis=(v,fallback,max)=>typeof v==='number'&&Number.isFinite(v)?Math.max(0,Math.min(max,Math.round(v))):fallback;
 return {x:axis(p.x,DEFAULT.x,AREA.w-w),y:axis(p.y,Math.min(DEFAULT.y,AREA.h-h),AREA.h-h),stripe:p.stripe!==false,banner:p.banner==='short'?'short':'full',scale};
}
class HudPositionStore{
 constructor(dir){this.file=path.join(dir,'hud-position.json');}
 load(){try{const v=JSON.parse(fs.readFileSync(this.file,'utf8'));return v.schema===1?normalize(v.hud):normalize();}catch(e){return normalize();}}
 save(p){const v=normalize(p),tmp=this.file+'.tmp';if(!fs.existsSync(path.dirname(this.file)))fs.mkdirSync(path.dirname(this.file));fs.writeFileSync(tmp,JSON.stringify({schema:1,hud:v})+'\n');fs.renameSync(tmp,this.file);return v;}
}
// HUD-only position and stripe preferences; audio is unchanged.
class HudPositionEditor{
 constructor(options){this.o=options;this.store=options.store;this.output=options.output;this.draft=this.store.load();this.message='';this.active=false;this.busy=false;this.listeners=[];this.now=options.now||Date.now;}
 open(){this.stop();this.draft=this.store.load();this.message='ШАГ 5 · ВРАЩАЙТЕ ДЖОЙСТИК И НАЖИМАЙТЕ';this.active=true;}
 stop(){this.active=false;this.finish();}
 finish(message){
  if(this.busy){
   this.busy=false;
   if(this.client)this.listeners.forEach(p=>this.client.removeListener(p[0],p[1]));
   this.listeners=[];this.client=null;
   this.output.setGpsStatus('');this.output.clear();
   this.output.setHudPosition(this.store.load());this.output.setMode(this.originalMode);
   this.output.setGpsStatus(this.originalGps||'');
  }
  if(message){this.message=message;this.o.change();}
 }
 listen(name,fn){this.listeners.push([name,fn]);this.client.on(name,fn);}
 startBanner(){
  if(!this.busy||this.shown)return;
  if(this.o.moving()){this.finish('ТЕСТ ОСТАНОВЛЕН: АВТОМОБИЛЬ ДВИЖЕТСЯ');return;}
  if(!/(^|,)hud:/.test(String(this.client.targets||''))){this.finish('ОШИБКА: СЕРВИС НЕ ОБЪЯВИЛ HUD');return;}
  this.shown=true;this.deadline=this.now()+45000;
  this.output.show({camera:{id:'hud-position-test',camera_model:'ТЕСТ HUD',mapcamTypeCode:1,limit:60},type:'speeding',distanceM:300,stripeStartM:1000,speedKmh:90});
  if(this.busy){this.message='ТЕСТ HUD ОТПРАВЛЕН · 45 СЕК · БЕЗ ЗВУКА';this.o.change();}
 }
 move(dx,dy){this.draft=normalize(Object.assign({},this.draft,{x:this.draft.x+dx,y:this.draft.y+dy}));this.changed();}
 setBanner(banner){this.draft=normalize(Object.assign({},this.draft,{banner}));this.changed();}
 changeScale(delta){this.draft=normalize(Object.assign({},this.draft,{scale:this.draft.scale+delta}));this.changed();}
 toggleStripe(){this.draft.stripe=!this.draft.stripe;this.changed();}
 changed(){this.message='ИЗМЕНЕНИЯ НЕ СОХРАНЕНЫ';if(this.busy)this.output.setHudPosition(this.draft);this.o.change();}
 test(){
  if(this.o.moving()){this.message='ТЕСТ ДОСТУПЕН ПОСЛЕ ОСТАНОВКИ';this.o.change();return;}
  this.finish();this.originalMode=this.output.mode;this.originalGps=this.output.gpsStatus;
  this.busy=true;this.shown=false;this.deadline=this.now()+3500;
  this.message='ПОДКЛЮЧЕНИЕ К HUD…';
  try{
   this.output.setGpsStatus('');this.output.clear();this.output.setMode('hud');this.output.setHudPosition(this.draft);
   this.client=this.output.cr;
   if(!this.client)throw Error('НЕТ ПОДКЛЮЧЕНИЯ К СЕРВИСУ');
   this.listen('ready',()=>this.startBanner());
   this.listen('refused',(op,ref,reason)=>this.finish('ОТКАЗ HUD: '+String(reason||op).slice(0,55)));
   this.listen('disconnected',()=>this.finish('ОШИБКА: СВЯЗЬ С HUD ПОТЕРЯНА'));
   this.listen('target',(name,state,holder,reason,guideDisabled,disabled)=>{
    if(name==='hud'&&(disabled||['blocked','disabled','unavailable','denied'].indexOf(state)>=0))this.finish('HUD НЕДОСТУПЕН: '+String(reason||state).slice(0,50));
   });
   this.listen('layer',(ref,state,reason)=>{
    if(ref===this.output.layers.hud&&['blocked','refused','suspended','failed'].indexOf(state)>=0)this.finish('СЛОЙ HUD: '+String(reason||state).slice(0,55));
   });
   if(this.client.ready)this.startBanner();else this.o.change();
  }catch(e){this.finish('ОШИБКА HUD: '+String(e.message||e).slice(0,55));}
 }
 save(){try{this.draft=this.store.save(this.draft);this.o.apply(this.draft);this.message='НАСТРОЙКИ HUD СОХРАНЕНЫ';}catch(e){this.message='ОШИБКА СОХРАНЕНИЯ · ПОВТОРИТЕ';}this.o.change();}
 reset(){this.draft=normalize();if(this.busy)this.output.setHudPosition(this.draft);this.message='ПО УМОЛЧАНИЮ · НАЖМИТЕ СОХРАНИТЬ';this.o.change();}
 tick(){if(!this.busy)return;if(this.o.moving())this.finish('ТЕСТ ОСТАНОВЛЕН: АВТОМОБИЛЬ ДВИЖЕТСЯ');else if(this.now()>=this.deadline)this.finish(this.shown?'ТЕСТ HUD ЗАВЕРШЁН':'ОШИБКА: HUD НЕ ОТВЕТИЛ ЗА 3,5 СЕК');}
 buttons(){const list=[
  {key:'hud-left',label:'ВЛЕВО',arrow:[-1,0],x:290,y:116,w:190,h:50,run:()=>this.move(-5,0)},
  {key:'hud-right',label:'ВПРАВО',arrow:[1,0],x:500,y:116,w:190,h:50,run:()=>this.move(5,0)},
  {key:'hud-up',label:'ВВЕРХ',arrow:[0,-1],x:290,y:180,w:190,h:50,run:()=>this.move(0,-5)},
  {key:'hud-down',label:'ВНИЗ',arrow:[0,1],x:500,y:180,w:190,h:50,run:()=>this.move(0,5)},
  {key:'hud-test',label:'ТЕСТ HUD',x:290,y:244,w:400,h:50,run:()=>this.test()},
  {key:'hud-stripe',label:'ПОЛОСА НА БАННЕРЕ',checkbox:true,checked:this.draft.stripe,x:290,y:302,w:400,h:34,run:()=>this.toggleStripe()},
  {key:'hud-full',label:'ПОЛНЫЙ',selected:this.draft.banner==='full',x:290,y:346,w:190,h:44,run:()=>this.setBanner('full')},
  {key:'hud-short',label:'СОКРАЩЁННЫЙ',selected:this.draft.banner==='short',x:500,y:346,w:190,h:44,run:()=>this.setBanner('short')},
  {key:'hud-smaller',label:'МАСШТАБ -',x:290,y:398,w:190,h:34,run:()=>this.changeScale(-5)},
  {key:'hud-larger',label:'МАСШТАБ +',x:500,y:398,w:190,h:34,run:()=>this.changeScale(5)},
  {key:'hud-save',label:'СОХРАНИТЬ',x:266,y:442,w:422,h:60,run:()=>this.save()},
  {key:'hud-reset',label:'СБРОСИТЬ',x:710,y:442,w:422,h:60,run:()=>this.reset()},
  {key:'hud-back',label:'НАЗАД',x:1154,y:442,w:426,h:60,run:()=>this.o.back()}
 ];
  if(this.expanded)list.forEach(b=>{
   const layout={116:[18,64],180:[92,64],244:[166,64],302:[240,54],346:[304,59],398:[373,59]}[b.y];
   if(layout){b.y=layout[0];b.h=layout[1];}
  });
  return list;
 }
 tap(x,y){const b=this.buttons().find(b=>x>=b.x&&x<b.x+b.w&&y>=b.y&&y<b.y+b.h);if(b)b.run();}
 draw(cv,style,target){
  const C=style.colors,t=(s,x,y,size,c,o)=>style.text(cv,s,x,y,size,c||C.text,o);
  style.heading(cv,'ПОЛОЖЕНИЕ HUD','ТОЛЬКО ПРОЕКЦИОННЫЙ ДИСПЛЕЙ');
  this.expanded=!!style.expanded;cv.fillRect(266,this.expanded?14:74,1314,this.expanded?410:350,C.panel);
  t('ГОРИЗОНТАЛЬ: '+(this.draft.x-DEFAULT.x)+' / ВЕРТИКАЛЬ: '+(this.draft.y-DEFAULT.y)+' / МАСШТАБ: '+this.draft.scale+'%',742,this.expanded?50:104,20,C.text,{maxWidth:810});
  const x=742,y=this.expanded?66:126,k=.72;
  cv.fillRect(x,y,AREA.w*k,AREA.h*k*(this.expanded?.94:.77),'#000000');
  // Miniature uses uniform scaling; label is outside the outline.
  const areaScale=this.expanded?.65:.52,scale=areaScale*this.draft.scale/100,px=this.expanded?790:842,py=this.expanded?70:128;
  cv.strokeRoundRect(px,py,AREA.w*areaScale,AREA.h*areaScale,0,1,C.muted);
  const bx=px+this.draft.x*areaScale,by=py+this.draft.y*areaScale;
  const {FULL,FONT,GEOMETRY:g}=require('./hud-compact');
  const icon=require('./point-kind').iconFor({});
  const sign=(cx,cy)=>{
   cv.circle(cx,cy,32*scale,C.red);cv.circle(cx,cy,26*scale,'#ffffff');
   t('60',cx,cy+require('./cluster-text').capHeight(FONT.limit)*scale/2,FONT.limit*scale,'#141d26',{align:'center'});
  };
  if(this.draft.banner==='short'){
   if(this.draft.stripe)require('./hud-stripe').preview(cv,bx,by,g.stripeWidth,scale,[211,44,54]);
   t('СКОРОСТЬ',bx+g.cameraCenter*scale,by+28*scale,FONT.shortTitle*scale,C.text,{align:'center'});
   icon.drawCanvas(cv,bx+g.cameraX*scale,by+g.cameraY*scale,g.cameraWidth*scale,g.cameraHeight*scale,[245,249,252]);
   // Preview is on opaque black; the actual HUD uses a transparent cutout.
   cv.circle(bx+g.signX*scale,by+g.signY*scale,(g.signRadius+g.signGap)*scale,'#000000');
   sign(bx+g.signX*scale,by+g.signY*scale);
   t('300 м',bx+g.cameraCenter*scale,by+137*scale,FONT.shortDistance*scale,C.yellow,{align:'center'});
  }else{
   const cx=bx+FULL.center*scale;
   if(this.draft.stripe)require('./hud-stripe').preview(cv,cx-FULL.stripeWidth*scale/2,by,FULL.stripeWidth,scale,[211,44,54]);
   t('СКОРОСТЬ',cx,by+26*scale,FONT.title*scale,C.text,{align:'center'});
   t('ТЕСТ HUD',cx,by+47*scale,FONT.model*scale,C.muted,{align:'center'});
   t('300 м',cx,by+80*scale,FONT.distance*scale,C.yellow,{align:'center'});
   icon.drawCanvas(cv,bx+FULL.cameraX*scale,by+FULL.cameraY*scale,60*scale,49.5*scale,[245,249,252]);
   sign(bx+FULL.signX*scale,by+FULL.signY*scale);
  }
  t('ПРЕДПРОСМОТР ОБЛАСТИ HUD',1050,405,18,C.muted,{align:'center',maxWidth:620});
  t(this.message,742,430,16,C.yellow,{maxWidth:820});
  this.buttons().forEach(b=>{
   cv.fillRect(b.x,b.y,b.w,b.h,C.bg);cv.strokeRoundRect(b.x,b.y,b.w,b.h,0,1,C.muted);
   if(b.selected){cv.fillRect(b.x,b.y,b.w,3,C.red);cv.fillRect(b.x,b.y+b.h-3,b.w,3,C.red);}
   if(b.checkbox){
    const x=b.x+12,y=b.y+b.h/2-10;cv.strokeRoundRect(x,y,20,20,0,2,b.checked?C.red:C.muted);
    if(b.checked){cv.line(x+3,y+10,x+8,y+16,2,C.red);cv.line(x+8,y+16,x+18,y+3,2,C.red);}
    t(b.label,b.x+48,b.y+b.h/2+7,20,C.text,{maxWidth:b.w-60});
   }else if(b.arrow){
    // Geometry keeps arrows sharp and independent of the installed font glyphs.
    const cx=b.x+b.w/2,cy=b.y+b.h/2,dx=b.arrow[0],dy=b.arrow[1];
    const tipX=cx+dx*17,tipY=cy+dy*17;
    cv.line(cx-dx*17,cy-dy*17,tipX,tipY,4,C.text);
    for(const side of [-1,1])cv.line(tipX,tipY,cx+dx*3-dy*side*13,cy+dy*3+dx*side*13,4,C.text);
   }else t(b.label,b.x+b.w/2,b.y+b.h/2+8,23,C.text,{align:'center',maxWidth:b.w-20});
   target(cv,b.x,b.y,b.w,b.h,b.run,b.key);
  });
 }
}
module.exports={DEFAULT,AREA,CARD,normalize,HudPositionStore,HudPositionEditor};
