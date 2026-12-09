'use strict';
const fields=['ШИРОТА','ДОЛГОТА','КУРС АВТОМОБИЛЯ'];
const errors=['ШИРОТА ОТ -90 ДО 90','ДОЛГОТА ОТ -180 ДО 180','КУРС ОТ 0 ДО 359'];
function parse(values){
 const result=[];
 for(let i=0;i<3;i++){
  const s=values[i];
  if(i===2&&s==='')return {lat:result[0],lon:result[1],headingDeg:null};
  const valid=i===2?/^\d{1,3}$/:/^-?\d{1,3}(?:\.\d{1,8})?$/;
  if(!valid.test(s)||Math.abs(Number(s))>[90,180,359][i])return {error:errors[i],field:i};
  result.push(Number(s));
 }
 return {lat:result[0],lon:result[1],headingDeg:result[2]};
}
class CoordinateEditor{
 constructor(change,finish){this.change=change;this.finish=finish;}
 open(draft,field){
  this.values=draft&&draft.manual?[String(draft.lat.toFixed(8)).replace(/\.?0+$/,''),String(draft.lon.toFixed(8)).replace(/\.?0+$/,''),draft.headingDeg==null?'':String(draft.headingDeg)]:['','',''];
  this.field=field||0;this.error='';this.buttons=[];
 }
 input(key){
  const i=this.field,v=this.values[i];
  this.error='';
  if(key==='cancel')return this.finish(null);
  if(key==='apply'){
   const point=parse(this.values);
   if(!point.error)return this.finish(point);
   this.error=point.error;this.field=point.field;
  }else if(key.startsWith('field-'))this.field=Number(key.slice(-1));
  else if(key==='clear')this.values[i]='';
  else if(key==='erase')this.values[i]=v.slice(0,-1);
  else if(key==='sign'&&i!==2)this.values[i]=v[0]==='-'?v.slice(1):'-'+v;
  else if(key==='dot'&&i!==2&&!v.includes('.'))this.values[i]=v+(v===''||v==='-'?'0.':'.');
  else if(/^\d$/.test(key)){
   const next=v+key;
   if(/^-?\d{1,3}(?:\.\d{0,8})?$/.test(next))this.values[i]=next;
   else this.error='ДОСТИГНУТ ЛИМИТ ЦИФР';
  }
  this.change();
 }
 tap(x,y){
  const b=this.buttons.find(b=>x>=b.x&&x<b.x+b.w&&y>=b.y&&y<b.y+b.h);
  if(b)this.input(b.key);
 }
 draw(cv,style,target){
  const C=style.colors,txt=style.text;this.buttons=[];
  style.heading(cv,'РУЧНОЙ ВВОД КООРДИНАТ','');
  const button=(key,x,y,w,h,label,active)=>{
   this.buttons.push({key,x,y,w,h});
   cv.fillRect(x,y,w,h,C.panel);
   if(active)style.drawSelection(cv,x,y,w,h);
   if(label)txt(cv,label,x+w/2,y+h/2+10,label.length===1?32:22,C.text,{align:'center',maxWidth:w-16});
   target(cv,x,y,w,h,()=>this.input(key),'coord-'+key);
  };
  fields.forEach((name,i)=>{
   const y=style.expanded?14+i*114:74+i*94;
   button('field-'+i,266,y,640,style.expanded?104:84,'',i===this.field);
   txt(cv,name,288,y+28,18,C.muted);
   txt(cv,this.values[i]||(i===2?'ОБА НАПРАВЛЕНИЯ':'-'),288,y+(style.expanded?81:66),31,C.text,{maxWidth:588});
  });
  txt(cv,this.error||'КООРДИНАТЫ В ДЕСЯТИЧНЫХ ГРАДУСАХ',266,380,20,this.error?C.yellow:C.muted,{maxWidth:640});
  txt(cv,'КУРС НЕОБЯЗАТЕЛЕН. 0 — СЕВЕР, 90 — ВОСТОК',266,410,18,C.muted,{maxWidth:640,preserveCommas:true});
  ['1','2','3','4','5','6','7','8','9','sign','0','dot'].forEach((key,i)=>{
   if(this.field===2&&(key==='dot'||key==='sign'))return;
   button(key,930+i%3*220,(style.expanded?14:74)+Math.floor(i/3)*(style.expanded?101:86),210,style.expanded?91:76,key==='sign'?'+/-':key==='dot'?'.':key);
  });
  button('cancel',266,436,310,72,'ОТМЕНА');
  button('apply',588,436,318,72,'ПРИМЕНИТЬ',true);
  button('clear',930,436,320,72,'ОЧИСТИТЬ');
  button('erase',1260,436,320,72,'СТЕРЕТЬ');
 }
}
module.exports={CoordinateEditor,parse};
