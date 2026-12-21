'use strict';
// App-specific navigation for the pinned kit/display runtime. Rotation already
// follows page target order; vertical tilts must follow the same sequence too.
const ORDER=['nav-MAP','nav-RADAR','nav-ADD','nav-MY','nav-SETTINGS',
 'action-BTN_CAM_PREV','action-BTN_CAM_NEXT','action-BTN_ZOOM',
 'action-BTN_REFRESH','action-BTN_VOICE_TEST','action-BTN_CAMERA_MENU',
 'settings-alerts','settings-sound','settings-displays','settings-city-maps','settings-language','settings-support','warning-setting-notification_sound','warning-setting-auto_monitor','settings-close','display-kombi','display-hud','display-both','display-off','kombi-transparency-minus','kombi-transparency-plus','settings-kombi-shape','settings-cluster-layer','settings-kombi-position','settings-hud-position','hud-left','hud-right','hud-up','hud-down','hud-test','hud-stripe','hud-full','hud-short','hud-smaller','hud-larger','hud-save','hud-reset','hud-back',
 'motion-diagnostics','engineering-system','engineering-audio','engineering-displays','engineering-kombi-target','engineering-phone','engineering-back','engineering-test','kombi-map','kombi-panel','kombi-slot105','kombi-slot103','kombi-metrics','kombi-overlay','kombi-auto','kombi-back','kombi-trial','kombi-trial103','audio-scan','audio-prev','audio-next','audio-voice','audio-beeper','audio-both','audio-heard','audio-independent','audio-mode','audio-save','audio-reset','audio-back'];
// Knob rotation follows draw order. Tilts follow the two visible columns.
const ADD_NEIGHBOURS={
 'add-gps':{W:'nav-ADD',E:'add-manual',S:'add-type'},
 'add-manual':{W:'add-gps',S:'add-direction'},
 'add-type':{W:'nav-ADD',E:'add-direction',N:'add-gps',S:'add-minus'},
 'add-direction':{W:'add-type',N:'add-manual',S:'add-save'},
 'add-minus':{W:'nav-ADD',E:'add-plus',N:'add-type'},
 'add-plus':{W:'add-minus',E:'add-save',N:'add-type'},
 'add-save':{W:'add-plus',N:'add-direction'}
};
function install(display){
 if(!display||typeof display._toward!=='function'||typeof display._ring!=='function'||display.cameraNavigationInstalled)return false;
 installMapControls(display);
 const original=display._toward;
 display._toward=function(direction,here){
  const targets=this.sheet?[]:this.pageTargets||[],map=targets.find(t=>t.key==='map-control');
  if(targets.some(t=>t.key==='add-gps')){
   const hereKey=(this.focusKey||'').slice(4),links=ADD_NEIGHBOURS[hereKey];
   if(links||direction==='E'){
    const key=links?links[direction]:'add-gps';
    const next=targets.find(t=>t.key===key)||
     (key==='add-minus'&&targets.find(t=>t.key==='add-save'))||
     (key==='add-plus'&&targets.find(t=>t.key==='add-type'))||
     (key==='add-save'&&hereKey==='add-direction'&&targets.find(t=>t.key==='add-plus'))||
     targets.find(t=>t.key===hereKey)||targets.find(t=>t.key==='add-gps');
    return {k:'tgt:'+next.key,tgt:next};
   }
  }
  if(map){
   const target=key=>({k:'tgt:'+key,tgt:targets.find(t=>t.key===key)});
   if(this.focusKey==='tgt:map-control'){
    if(direction==='W')return target(this.mapReturnTab||'nav-MAP');
    if(direction==='E')return target(targets.some(t=>t.key==='point-exclude')?'point-exclude':'map-refresh');
    if(direction==='N'||direction==='S')map.run({step:direction==='N'?-1:1});
    return target('map-control');
   }
   if(this.focusKey==='tgt:point-exclude')return target(direction==='W'?'map-control':direction==='E'?'map-refresh':'point-exclude');
   if(this.focusKey==='tgt:map-refresh')return target(direction==='W'?(targets.some(t=>t.key==='point-exclude')?'point-exclude':'map-control'):'map-refresh');
   if(direction==='E')return target('map-control');
  }
  if(direction==='N'||direction==='S'){
   const ring=this._ring();
   const sequence=ORDER.map(key=>ring.find(p=>p.k==='tgt:'+key)).filter(Boolean);
   for(const p of ring)if(p.k.indexOf('tgt:')===0&&!sequence.some(s=>s.k===p.k))sequence.push(p);
   const index=sequence.findIndex(p=>p.k===this.focusKey);
   if(index>=0)return sequence[Math.max(0,Math.min(sequence.length-1,index+(direction==='S'?1:-1)))];
  }
  return original.call(this,direction,here);
 };
 // Gray focus uses the selected tile design; the active page stays red.
 // Keep the original chrome for system tabs, sheets and native controls.
 const drawChrome=display._drawChrome;
 if(typeof drawChrome==='function')display._drawChrome=function(recorder){
  const focusKey=this.focusKey,pressed=this.pressed;
  const targets=this.sheet?[]:(this.pageTargets||[]);
  const focused=targets.find(p=>'tgt:'+p.key===focusKey);
  const pressedTarget=Date.now()-this.pressedT<300&&targets.find(p=>'tgt:'+p.key===pressed);
  try{
   if(focused)this.focusKey=null;
   if(pressedTarget)this.pressed=null;
   drawChrome.call(this,recorder);
  }finally{this.focusKey=focusKey;this.pressed=pressed;}
  const style=require('./screen-style');
  const paint=p=>{if(p.key.indexOf('nav-')===0)style.drawNavFocus(recorder,p.key.slice(4),this.cameraNavState);
   else style.drawFocus(recorder,p.x,p.y,p.w,p.h);};
  if(pressedTarget&&pressedTarget!==focused)paint(pressedTarget);
  if(focused)paint(focused);
 };
 display.cameraNavigationInstalled=true;return true;
}
function installMapControls(display){
 const focus=display._focus,ccu=display._ccu,ring=display._ring;
 if(typeof focus!=='function'||typeof ccu!=='function')return;
 // Only a right tilt enters the map. Scrolling past Settings must not grab the knob.
 display._ring=function(){
  const items=ring.call(this);
  if(this.sheet||this.focusKey==='tgt:map-control'||this.focusKey==='tgt:map-refresh')return items;
  return items.filter(p=>p.k!=='tgt:map-control'&&p.k!=='tgt:map-refresh');
 };
 display._focus=function(p){
  const previous=this.focusKey;
  focus.call(this,p);
  if(this.sheet||previous===this.focusKey)return;
  const map=(this.pageTargets||[]).find(t=>t.key==='map-control');
  if(!map)return;
  if(this.focusKey==='tgt:map-control'){
   if(previous!=='tgt:map-refresh')this.mapReturnTab=/^tgt:nav-/.test(previous)?previous.slice(4):'nav-MAP';
   map.run({hint:true});
  }else if(previous==='tgt:map-control')map.run({hint:false});
 };
 display._ccu=function(v){
  const last=this.ccuLast;
  if(!this.sheet&&last&&this.focusKey==='tgt:map-control'){
   const k=Number(v.frontRotaryEncoderOperation),pb=Number(v.frontRotaryEncoderPushButton),df=Number(v.frontRotaryEncoderDeflection);
   const delta=((k-last.k+32768)&65535)-32768;
   const map=(this.pageTargets||[]).find(t=>t.key==='map-control');
   if(map&&delta&&Math.abs(delta)<=64&&df===0&&pb===0){
    this.ccuLast={k,pb,df};map.run({zoom:delta});return;
   }
  }
  return ccu.call(this,v);
 };
}
function focusTab(display,tab){
 if(!display||!['MAP','RADAR','ADD','MY','SETTINGS'].includes(tab))return false;
 const key='tgt:nav-'+tab;
 if(typeof display._focus==='function')display._focus({k:key});
 else{display.focusKey=key;display.focusTab=null;display.focused=null;}
 if(display.pressed!==key){display.pressed=null;display.pressedT=0;}
 return true;
}
module.exports={install,focusTab};
