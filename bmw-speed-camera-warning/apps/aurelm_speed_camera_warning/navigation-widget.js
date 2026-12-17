'use strict';
// ID7 LT_Table_MapWidget. The small variant has no Map_Visible switch.
// Use its native text and 210 px icon independently of the large map surface.
const {Canvas}=require('./kit/canvas');
const {speedSign}=require('./screen-style');
const stripe=require('./hud-stripe');
const controls=require('./control-intro'),icons=require('./control-canvas');

function smallIcon(limit,step,color){
 const cv=new Canvas(210,210);
 if(limit>0)speedSign(cv,limit,105,105,85);
 else{
  const g=controls.layouts.widget,k=2.35;
  icons.housing(cv,'widget',105-g.cx*k,105-g.cy*k,k);
 }
 if(step)cv.arc(105,105,94,101,0,step*18,color);
 return cv;
}
class NavigationWidget{
 constructor(widget,probe){
  this.widget=widget;this.probe=probe;this.slots=new Map();this.stats={};
  if(!widget)return;
  widget.pushWidgetAsset=(id,cv,handle)=>this.push(id,cv,handle);
  widget.widgetImageError=(id,cv,e)=>{
   const s=this.slots.get(id);
   if(s&&s.big===(cv.w!==210)){
    this.failure('PNG',e);this.use(s,'text');
   }
  };
 }
 reset(){
  // Map is shared by the two layouts. When a large tile shrinks, clear
  // its last map before displaying text over the small tile.
  for(const i of this.widget.instances()){
   const old=this.slots.get(i.spawnId);
   if(old&&old.big&&!i.big&&!this.testing(i.spawnId)){
    this.widget.set(i.spawnId,'Map','sc-empty.png','ResourceId');
   }
  }
  this.slots.clear();
 }
 report(){return {layout:'LT_Table_MapWidget',assets:Object.assign({},this.stats)};}
 failure(cell,e){
  this.stats.errors=(this.stats.errors||0)+1;
  this.stats.lastError=cell+': '+String(e&&e.message||e).slice(0,100);
 }
 testing(id){
  const trial=this.probe&&this.probe.active;
  return trial&&trial.ready&&trial.slots.has(id)?trial.r.mode:'';
 }
 current(s){
  return this.slots.get(s.id)===s&&this.widget.instances().some(i=>i.spawnId===s.id&&!!i.big===s.big)
   &&(s.big||!this.testing(s.id));
 }
 set(s,name,value){
  if(s.cells[name]===value)return;
  s.cells[name]=value;
  this.widget.set(s.id,name,value,typeof value==='boolean'?'Bool':'Text');
 }
 apply(s){
  const text=!s.big||s.channel==='text';
  this.set(s,'TextTitle',text?s.title:'');
  this.set(s,'TextInfo',text?s.info:'');
  this.set(s,'GraphicReplacementVisible',!s.big&&s.channel==='GraphicReplacement'&&s.show);
  if(s.big){
   this.set(s,'Map_Visible',s.channel==='Map');
   this.set(s,'MapReplacement_Visible',s.channel==='MapReplacement_Graphic');
  }
 }
 use(s,channel){
  if(!this.current(s))return;
  s.channel=channel;
  this.stats[s.big?'large':'small']=channel;
  this.apply(s);
 }
 async push(id,cv,handle){
  const s=this.slots.get(id);
  // A queued PNG can finish after a resize or after a probe has started.
  if(!s||s.big!==(cv.w!==210)||!this.current(s))return;
  const cells=s.big?(s.preferReplacement?['MapReplacement_Graphic','Map']:['Map','MapReplacement_Graphic']):['GraphicReplacement'];
  for(const name of cells){
   if(!this.current(s))return;
   try{
    if(handle==null)throw Error('missing asset');
    const ok=await this.widget.comp.setValue(id,name,handle,'Asset');
    if(ok===false)throw Error('rejected');
    s.preferReplacement=name==='MapReplacement_Graphic';
    this.use(s,name);
    return;
   }catch(e){this.failure(name,e);}
  }
  this.use(s,'text');
 }
 update(slots,event,status,speed,now){
  const limit=event&&event.camera.limit;
  const title=event?Math.max(0,Math.round(event.distanceM||0))+' m':
   status?(status==='off'?'OFF':'GPS: '+status.toUpperCase()):Number.isFinite(speed)?Math.round(speed)+' km/h':'';
  const info=event?(limit>0?limit+' km/h':'Radar')+(event.type==='speeding'?'  !':''):status?'':'Radar';
  for(const i of slots){
   const id=i.spawnId,big=!!i.big,mode=big?'':this.testing(id);
   let s=this.slots.get(id);
   if(!s||s.big!==big||s.mode!==mode){
    s={id,big,mode,channel:big?'Map':'GraphicReplacement',refresh:0};
    this.slots.set(id,s);
    if(this.widget._forget)this.widget._forget(id);
   }
   if(now>=s.refresh){s.cells={};s.refresh=now+5000;s.icon=null;}
   s.title=mode?(mode==='banner'?'':'TEST'):title;
   s.info=mode?'':info;
   s.show=mode?mode!=='banner':!!event||!status;
   this.apply(s);
   if(big||mode||!s.show)continue;
   // Quantize only the progress arc. Distance remains live in TextTitle.
   const step=event?Math.round(stripe.fraction(event)*20):0;
   const color=event&&stripe.color(event),key=[limit,step,color].join('|');
   if(s.icon!==key){
    s.icon=key;
    this.widget.image(id,smallIcon(limit,step,color));
   }
  }
 }
}
module.exports={NavigationWidget};
