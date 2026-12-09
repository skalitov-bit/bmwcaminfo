'use strict';
const cameraIcon=require('./camera-icon');
const graphite=['#171b20','#0b0d10'];

// One set of hit boxes for recorded targets and direct canvas taps.
class AddCameraPanel {
 constructor(){this.buttons=[];}
 tap(x,y){
  const b=this.buttons.find(t=>x>=t.x&&x<t.x+t.w&&y>=t.y&&y<t.y+t.h);
  if(b)b.run();
 }
 draw(cv,style,target,state,actions){
  this.buttons=[];
  const C=style.colors,txt=style.text,left=266,right=930,w=650;
  const top=style.expanded?14:74,h=style.expanded?142:122,step=h+12;
  const draft=state.draft,manual=!!(draft&&draft.manual);
  const coords=draft?draft.lat.toFixed(manual?8:6)+' / '+draft.lon.toFixed(manual?8:6):'';
  const hit=(key,x,y,width,height,run)=>{
   this.buttons.push({x,y,w:width,h:height,run});
   target(cv,x,y,width,height,run,'add-'+key);
  };
  const line=(x,y,a,b,color=C.text,size=3)=>cv.line(x,y,a,b,size,color);
  const check=(x,y)=>{line(x-10,y,x-3,y+7);line(x-3,y+7,x+11,y-8);};
  const chevron=(x,y)=>{line(x-5,y-10,x+5,y,C.muted);line(x+5,y,x-5,y+10,C.muted);};
  function tile(x,y,key,label,value,drawIcon,run,selected){
   if(selected)style.drawSelection(cv,x,y,w,h);
   else cv.rampRect(x,y,w,h,0,graphite);
   const cy=y+h/2;
   drawIcon(x+54,cy);
   txt(cv,label,x+100,cy-5,28,C.text,{maxWidth:w-162});
   txt(cv,value,x+100,cy+32,22,C.muted,{maxWidth:w-160});
   if(selected)check(x+w-38,cy);else chevron(x+w-38,cy);
   hit(key,x,y,w,h,run);
  }
  tile(left,top,'gps',manual?'ИСПОЛЬЗОВАТЬ GPS':'КООРДИНАТЫ GPS',manual?'ПОЛОЖЕНИЕ АВТОМОБИЛЯ':coords||state.status,(x,y)=>{
   cv.arc(x,y,15,18,0,360,C.text);cv.circle(x,y,5,C.text);
   for(const s of [-1,1]){line(x+s*14,y,x+s*23,y);line(x,y+s*14,x,y+s*23);}
  },actions.gps,!manual);
  tile(right,top,'manual',manual?'ИЗМЕНИТЬ КООРДИНАТЫ':'РУЧНОЙ ВВОД',manual?coords:'ШИРОТА / ДОЛГОТА',(x,y)=>{
   cv.strokeRoundRect(x-23,y-16,46,32,4,3,C.text);
   for(let i=-2;i<=2;i++)for(const dy of [-7,0])cv.circle(x+i*8,y+dy,1.8,C.text);
   line(x-11,y+8,x+11,y+8);
  },actions.manual,manual);
  tile(left,top+step,'type','ТИП КАМЕРЫ',state.type,(x,y)=>cameraIcon.drawCanvas(cv,x-24,y-20,48,40,[245,249,252]),actions.type);
  tile(right,top+step,'direction','НАПРАВЛЕНИЕ',state.direction,(x,y)=>{
   for(const s of [-1,1]){
    const cx=x+s*11,dir=s===1&&state.both?1:-1,end=y+dir*19;
    line(cx,y-dir*19,cx,end);line(cx-8,end-dir*9,cx,end);line(cx,end,cx+8,end-dir*9);
   }
  },actions.direction);
  const y=top+step*2,cy=y+h/2;
  cv.rampRect(left,y,w,h,0,graphite);
  if(state.limit!==null)style.speedSign(cv,state.limit,left+55,cy,37);
  else{cv.circle(left+55,cy,34,C.edge);cv.circle(left+55,cy,31,C.panel);line(left+43,cy,left+67,cy,C.muted);}
  txt(cv,'ОГРАНИЧЕНИЕ',left+110,cy-5,28,C.text,{maxWidth:302});
  txt(cv,state.limit===null?'БЕЗ ЛИМИТА':state.limit+' КМ/Ч',left+110,cy+32,22,C.muted,{maxWidth:302});
  for(const sign of [-1,1]){
   const x=left+(sign<0?438:542),enabled=state.limit!==null&&(sign<0?state.limit>20:state.limit<130);
   const color=enabled?C.text:C.edge;
   cv.fillRect(x,cy-40,88,80,enabled?'#22272d':'#111417');
   line(x+30,cy,x+58,cy,color,4);if(sign>0)line(x+44,cy-14,x+44,cy+14,color,4);
   if(state.limit!==null)hit(sign<0?'minus':'plus',x,cy-40,88,80,sign<0?actions.minus:actions.plus);
  }
  if(draft)style.drawSelection(cv,right,y,w,h);
  else cv.fillRect(right,y,w,h,C.panel);
  const color=draft?C.text:C.edge;
  cv.arc(right+54,cy,19,22,0,360,color);
  if(draft)check(right+54,cy);else line(right+45,cy,right+63,cy,color);
  txt(cv,'СОХРАНИТЬ КАМЕРУ',right+100,cy-5,28,color,{maxWidth:520});
  txt(cv,draft?'МОИ КАМЕРЫ':'НУЖНЫ КООРДИНАТЫ',right+100,cy+32,22,C.muted,{maxWidth:520});
  if(draft)hit('save',right,y,w,h,actions.save);
  line(left,476,1580,476,'#303a46',1);
  const error=state.error;
  txt(cv,error||state.note,left+6,506,19,error?C.yellow:C.muted,{maxWidth:900});
  txt(cv,'ДОБАВЛЯЙТЕ КАМЕРУ НА СТОЯНКЕ',1574,506,18,C.muted,{align:'right',maxWidth:380});
 }
}
module.exports={AddCameraPanel};
