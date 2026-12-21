'use strict';
const backing=require('./kombi-backplate');
const STEPS=[20,50,100,1,5];
const TEST_ID='kombi-position-test';
const {label:name,custom}=require('./kombi-slot');
class PositionEditor{
 constructor(output,settings,parked,change){
  this.output=output;this.settings=settings;this.parked=parked;this.change=change;
  this.busy=false;this.index=0;this.message='';
 }
 open(){
  this.stop();
  if(this.output.previewRoute)this.output.previewRoute(true);
  this.target=this.canvas();
  this.draft=this.output.kombiPositions[this.target];this.message='';
 }
 canvas(){return this.output.positionTarget?this.output.positionTarget():this.output.kombiTarget;}
 layout(){return backing.layout(this.output.cr&&this.output.cr.targets,this.target,this.draft);}
 move(dx,dy){
  const p=this.layout(),step=STEPS[this.index];
  this.draft={x:p.x+dx*step,y:p.y+dy*step};
  const q=this.layout();this.draft={x:q.x,y:q.y};
  this.changed();
 }
 changed(){
  if(this.busy&&!this.parked())this.stop();
  if(this.busy)this.output.setKombiPosition(this.target,this.draft);
  this.message='ИЗМЕНЕНИЯ НЕ СОХРАНЕНЫ';this.change();
 }
 reset(){this.draft=undefined;this.changed();}
 save(){
  this.stop();
  const old=this.settings.get('kombi_positions')||{};
  const next=Object.assign({},old);
  if(this.draft)next[this.target]=this.draft;else delete next[this.target];
  try{
   this.settings.set('kombi_positions',next);
   if(this.settings.file){
    const value=JSON.parse(require('fs').readFileSync(this.settings.file,'utf8')).kombi_positions;
    if(JSON.stringify(value)!==JSON.stringify(next))throw Error();
   }
   this.output.setKombiPosition(this.target,this.draft);
   this.message='ПОЛОЖЕНИЕ СОХРАНЕНО';
  }catch(e){
   this.settings.set('kombi_positions',old);this.message='НЕ УДАЛОСЬ СОХРАНИТЬ ПОЛОЖЕНИЕ';
  }
  this.change();
 }
 test(){
  if(this.busy){this.stop();this.message='';this.change();return;}
  const out=this.output;
  if(!this.parked())this.message=require('./slot105-trial').STOP;
  else if(out.mode!=='both'&&out.mode!=='kombi')this.message='ВКЛЮЧИТЕ ПРИБОРКУ В ДИСПЛЕЯХ';
  else if(custom(this.target)&&!out.slotVerified)this.message=name(this.target)+' НЕ ПОДТВЕРЖДЁН';
  else if(!out.cr||!out.cr.ready||!out.layers.map||out.current||this.canvas()!==this.target)this.message='ПРИБОРКА ЗАНЯТА ИЛИ НЕДОСТУПНА';
  else{
   this.saved=out.kombiPositions[this.target];this.busy=true;this.until=Date.now()+30000;
   out.setKombiPosition(this.target,this.draft);
   out.show({type:'speeding',speedKmh:85,distanceM:300,stripeStartM:1000,camera:{id:TEST_ID,camera_model:'СТРЕЛКА',mapcamTypeCode:1,limit:60}});
   this.message='ТЕСТ БЕЗ ЗВУКА · 30 С';
  }
  this.change();
 }
 tick(active){
  if(!active&&this.output.previewRoute)this.output.previewRoute(false);
  if(active&&!this.busy&&!this.message&&this.canvas()!==this.target){
   this.target=this.canvas();this.draft=this.output.kombiPositions[this.target];this.change();
  }
  if(!this.busy)return;
  const out=this.output;
  if(!active||!this.parked()||Date.now()>=this.until||!out.cr||!out.cr.ready||!out.layers.map||
     this.canvas()!==this.target||!out.current||out.current.camera.id!==TEST_ID){
   this.stop();this.message='ТЕСТ ОСТАНОВЛЕН';if(active)this.change();
  }
 }
 stop(){
  if(!this.busy)return;
  this.busy=false;
  const out=this.output;
  if(out.current&&out.current.camera.id===TEST_ID)out.clear();
  out.setKombiPosition(this.target,this.saved);
 }
 draw(cv,style,hit,foot,label,center,top,back){
  const p=this.layout(),C=style.colors;
  const scale=Math.min(776/p.width,(416-top-49)/p.height);
  const w=Math.round(p.width*scale),h=Math.round(p.height*scale);
  const x=266+Math.round((800-w)/2),y=top+46+Math.round((416-top-46-h)/2);
  label('ПОЛОЖЕНИЕ БАННЕРА',268,top+19,410,25);
  label(name(this.target)+'   /   '+p.width+' × '+p.height,1050,top+19,360,22,C.muted,'right');
  cv.fillRect(x,y,w,h,'#101820');
  const line=(u,v,r,t,color)=>cv.line(u,v,r,t,2,color||'#263747');
  for(let i=1;i<8;i++)line(x+Math.round(w*i/8),y,x+Math.round(w*i/8),y+h);
  for(let i=1;i<4;i++)line(x,y+Math.round(h*i/4),x+w,y+Math.round(h*i/4));
  const rect=(a,b,c,d,ink)=>cv.strokeRoundRect(a,b,c,d,2,2,ink);
  if(this.target!=='map')rect(x+Math.round(w*416/1920),y+Math.round(h/6),Math.round(w*1088/1920),Math.round(h*2/3),'#56738a');
  rect(x,y,w,h,'#8ba4ba');
  const bx=x+Math.round(p.x*scale),by=y+Math.round(p.y*scale),bw=Math.round(p.w*scale),bh=Math.round(p.h*scale);
  const shape=backing.plateBounds(this.output.kombiShape);
  const sx=bw/p.w,sy=bh/p.h,left=bx+shape.left*sx,right=bx+shape.right*sx;
  const high=by+shape.top*sy,low=by+shape.bottom*sy;
  if(shape.radius)cv.roundRect(left,high,right-left,low-high,shape.radius*sx,'#681828');
  else cv.quad([[left,low],[bx+shape.topLeft*sx,high],[bx+shape.topRight*sx,high],[right,low]],'#681828');
  rect(left,high,right-left,low-high,'#ff4855');
  center('300 м',bx+bw/2,by+bh/2,right-left-8,Math.min(23,bh-5));
  center('X  '+p.x+'     Y  '+p.y,1334,top+21,445,27,C.yellow);
  const row=Math.floor((396-top-44)/3);
  const button=(key,i,j,text,action)=>{
   const a=1094+i*160,b=top+49+j*row;
   cv.rampRect(a,b,151,row-8,0,['#222931','#101318']);
   center(text,a+75,b+(row-8)/2,142,21,key==='step'?C.yellow:C.text);
   hit('position-'+key,a,b,151,row-8,action);
  };
  button('up',1,0,'ВВЕРХ',()=>this.move(0,-1));
  button('left',0,1,'ВЛЕВО',()=>this.move(-1,0));
  button('step',1,1,require('./i18n').t('ШАГ')+' '+STEPS[this.index],()=>{this.index=(this.index+1)%STEPS.length;this.change();});
  button('right',2,1,'ВПРАВО',()=>this.move(1,0));
  button('down',1,2,'ВНИЗ',()=>this.move(0,1));
  center(this.message||'СХЕМА УСЛОВНАЯ · ПРОВЕРЬТЕ НА СТОЯНКЕ',922,434,1290,20,C.muted);
  foot('position-back',266,221,'НАЗАД',back);
  foot('position-test',500,346,this.busy?'ОСТАНОВИТЬ ПРОБУ':'ТЕСТ БАННЕРА',()=>this.test());
  foot('position-reset',860,328,'СБРОСИТЬ',()=>this.reset());
  foot('position-save',1202,378,'СОХРАНИТЬ',()=>this.save());
 }
}
module.exports={PositionEditor};

