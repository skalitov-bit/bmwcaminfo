'use strict';
function custom(value){return value==='slot103'||value==='slot105';}
const modes=require('./kombi-modes.json').options;
function adaptive(value){return modes.some(pair=>pair[0]===value);}
function target(value){return value==='panel'||value==='map'||custom(value)||adaptive(value)?value:'slot105';}
function label(value){
 const option=modes.find(pair=>pair[0]===value);
 return option?option[1]:custom(value)?'0x'+value.slice(4):value.toUpperCase();
}
function binding(text,value='slot105'){
 const id=value==='slot103'?0x103:0x105,routes={},rows=[];
 let duplicate=false,lists103=false;
 String(text||'').split(/\r?\n/).forEach(line=>{
  const s=line.trim(),m=/^target (panel|hud): slot (0x[\da-f]+) scene (0x[\da-f]+) (\d+)x(\d+): (.*)$/i.exec(s);
  if(m){
   const key=m[1].toLowerCase();
   if(routes[key])duplicate=true;
   routes[key]={slot:Number(m[2]),scene:Number(m[3]),state:m[6]};
  }
  const r=/^slot (0x[\da-f]+)\b/i.exec(s);
  if(r&&Number(r[1])===0x103)lists103=true;
  if(r&&Number(r[1])===id)rows.push(s);
 });
 const panel=routes.panel,hud=routes.hud;
 const slot=rows.length===1&&/^slot 0x[\da-f]+ status ([12]):\s*(.*)$/i.exec(rows[0]);
 const entries=slot&&!/^(none|empty|-)?$/i.test(slot[2])?slot[2].split(',').map(s=>/^(0x[\da-f]+) class (\d+) map (\d+)$/i.exec(s.trim())):[];
 const free=!!slot&&entries.every(e=>e&&Number(e[3])===0);
 const ours=!!slot&&entries.every(e=>e&&(!Number(e[3])||(+e[1]===0x010004f1&&+e[2]===0)));
 // A malformed or ambiguous status is not evidence that a different slot is needed.
 const disabled=rows.length===1&&/^slot 0x[\da-f]+ status 0:\s*(none|empty|-)?$/i.test(rows[0]);
 const unavailable=!duplicate&&(!rows.length||disabled||!!slot&&entries.every(Boolean)&&!free);
 const conflict=duplicate||!!(panel&&hud&&panel.scene===hud.scene);
 // Legacy renderers can report just the target. A 103-only list must not
 // validate a stale PANEL assignment to an absent 105.
 const verified=!!(panel&&panel.slot===id&&panel.scene===0x010004f1&&hud&&!conflict&&
  (ours||(id===0x105&&!rows.length&&!lists103)));
 return {id,reported:!!slot,unavailable,panel,hud,free,conflict,verified};
}
module.exports={target,binding,custom,label,adaptive};
