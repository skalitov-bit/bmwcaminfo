'use strict';
const fs=require('fs'),path=require('path');
const {atomicJson}=require('./city-map-storage');
const {hudLabels}=require('./camera-label');

// IDs include the data source. Never mute a neighbour by proximity, even
// when both directions are represented by points at identical coordinates.
class PointExclusions {
 constructor(dir,warn){
  this.file=path.join(dir,'excluded-points.json');
  this.points=new Map();
  try{
   const rows=JSON.parse(fs.readFileSync(this.file,'utf8'));
   if(!Array.isArray(rows)||rows.some(p=>!p||typeof p.id!=='string'||!p.id||
     !Number.isFinite(p.lat)||!Number.isFinite(p.lon)||typeof p.label!=='string'))throw Error('Invalid point list');
   for(const p of rows)this.points.set(p.id,p);
  }catch(e){
   if(e.code!=='ENOENT'){this.readError=e;warn('EXCLUSIONS_LOAD_FAILED '+e);}
  }
 }
 has(c){return this.points.has(c.id);}
 set(point,excluded){
  if(this.readError)throw this.readError;
  const next=new Map(this.points);
  if(excluded)next.set(point.id,point);
  else next.delete(point.id);
  atomicJson(this.file,Array.from(next.values()));
  this.points=next;
 }
}
function snapshot(c){
 const labels=hudLabels(c);
 return {id:c.id,lat:c.lat,lon:c.lon,label:[labels.control,labels.model,c.limit>0?c.limit+' КМ/Ч':''].filter(Boolean).join(' / ')};
}

class ExclusionPanel {
 constructor(store,change,commit){
  this.store=store;this.change=change;this.commit=commit;
  this.dialog=null;this.clearTargets();
 }
 clearTargets(){this.targets=[];}
 reset(){this.dialog=null;this.clearTargets();}
 tap(x,y){
  const hit=this.targets.find(b=>x>=b.x&&x<b.x+b.w&&y>=b.y&&y<b.y+b.h);
  if(hit)hit.run();
  return !!hit;
 }
 button(cv,style,target,key,rect,label,action,accent){
  const {x,y,w,h}=rect,C=style.colors;
  cv.roundRect(x,y,w,h,4,accent?'#45141d':'#111820');
  cv.strokeRoundRect(x,y,w,h,4,2,accent?'#f05761':C.muted);
  const size=Math.min(28,Math.round(h*.46));
  if(key==='exclusion-prev'||key==='exclusion-next'){
   const cx=x+w/2,cy=y+h/2,dir=key==='exclusion-prev'?-1:1;
   cv.line(cx-7*dir,cy-14,cx+7*dir,cy,4,C.text);
   cv.line(cx+7*dir,cy,cx-7*dir,cy+14,4,C.text);
  }else style.text(cv,label,x+w/2,y+h/2+size*.35,size,C.text,{align:'center',maxWidth:w-22});
  const run=()=>{if(this.targets.some(b=>b.run===run))action();};
  this.targets.push({x,y,w,h,run});
  target(cv,x,y,w,h,run,key);
 }
 entry(cv,style,target,rect,camera){
  const restore=!camera;
  if(restore&&!this.store.points.size)return;
  this.button(cv,style,target,restore?'point-list':'point-exclude',rect,
   restore?'ИСКЛЮЧЕНИЯ ('+this.store.points.size+')':'ИСКЛЮЧИТЬ',()=>{
    const rows=restore?Array.from(this.store.points.values()).reverse():[snapshot(camera)];
    this.dialog={rows,index:0,restore};
    this.clearTargets();this.change();
   });
 }
 draw(cv,style,target){
  const d=this.dialog,p=d.rows[d.index],C=style.colors;
  const center=(s,y,size,color)=>style.text(cv,s,800,y,size,color||C.text,{align:'center',maxWidth:1140,preserveCommas:true});
  cv.roundRect(160,42,1280,436,8,C.panel);
  cv.strokeRoundRect(160,42,1280,436,8,2,C.edge);
  center(d.restore?'ВЕРНУТЬ УВЕДОМЛЕНИЯ ДЛЯ ТОЧКИ?':'ИСКЛЮЧИТЬ ТОЧКУ ИЗ УВЕДОМЛЕНИЙ?',116,39);
  center(p.label,193,33);
  center(p.lat.toFixed(6)+' / '+p.lon.toFixed(6),239,26,C.muted);
  if(d.failed)center('НЕ УДАЛОСЬ СОХРАНИТЬ ИЗМЕНЕНИЯ',422,25,C.yellow);
  else if(d.restore)center((d.index+1)+' / '+d.rows.length,422,26,C.muted);
  else center('ТОЧКА ОСТАНЕТСЯ НА КАРТЕ. БАННЕРЫ, ГОЛОС И БИПЕР БУДУТ ОТКЛЮЧЕНЫ.',422,24,C.muted);
  // A second tap at either entry position must never confirm the action.
  const button=(key,x,w,label,action,accent)=>this.button(cv,style,target,'exclusion-'+key,{x,y:272,w,h:78},label,action,accent);
  button('cancel',414,364,'ОТМЕНА',()=>this.commit(null));
  button('confirm',822,364,d.restore?'ВЕРНУТЬ':'ИСКЛЮЧИТЬ',()=>this.commit(p),true);
  if(d.restore&&d.rows.length>1){
   const step=delta=>{d.index=(d.index+delta+d.rows.length)%d.rows.length;d.failed=false;this.clearTargets();this.change();};
   button('prev',230,134,'<',()=>step(-1));
   button('next',1236,134,'>',()=>step(1));
  }
 }
}
module.exports={PointExclusions,ExclusionPanel,snapshot};
