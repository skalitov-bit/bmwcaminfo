'use strict';
// A target being shown by cluster-render is not enough: SpeedCAM's own
// images can keep it alive. Require the independent video producer too.
const WAZE=/^layer \d+ video of waze-on-cluster on map, content z -?\d+(?:, [^:]+)?: shown(?:\s|$)/i;
const TARGET=/^target (panel|hud|map): slot (0x[\da-f]+) scene (0x[\da-f]+) (\d+)x(\d+): (\w+)(.*)$/i;
const SLOT=/^slot (0x[\da-f]+) status ([012]):\s*(.*)$/i;
const ENTRY=/^(0x[\da-f]+) class (\d+) map (\d+)$/i;
function parse(text){
 const targets={},slots={};
 let video=false;
 for(const raw of String(text||'').split(/\r?\n/)){
  const line=raw.trim();
  if(WAZE.test(line))video=true;
  const t=TARGET.exec(line);
  if(t){
   const key=t[1].toLowerCase();
   if(targets[key])return null;
   targets[key]={id:+t[2],scene:+t[3],size:t[4]+'x'+t[5],state:t[6].toLowerCase(),foreign:/\((stock|foreign)\)/i.test(t[7])};
  }else if(/^target (map|panel|hud):/i.test(line))return null;
  const s=SLOT.exec(line);
  if(!s){
   if(/^slot 0x[\da-f]+\b/i.test(line))return null;
   continue;
  }
  const id=+s[1];
  if(slots[id])return null;
  const row=slots[id]={enabled:s[2]!=='0',active:[],mapped:[]};
  if(/^(none|empty|-)?$/i.test(s[3]))continue;
  for(const entry of s[3].split(',')){
   const e=ENTRY.exec(entry.trim());
   if(!e)return null;
   if(+e[3])row.mapped.push(+e[1]);
   if(+e[3]===1)row.active.push(+e[1]);
  }
 }
 return {targets,slots,video};
}
function select(mode,text,canvases){
 const snapshot=parse(text);
 if(!snapshot)return {wire:null,reason:'invalid-status'};
 const {targets,slots,video}=snapshot,{panel,map,hud}=targets;
 const active=id=>slots[id]&&slots[id].enabled?slots[id].active:[];
 const guide=active(0x103).concat(active(0x105));
 const carplay=guide.includes(0x01000310);
 const bmw=active(0x100).includes(0x01000300);
 const guidance=active(0x101).includes(0x01000311)||active(0x102).includes(0x01000313);
 const valid=(name,t,id,scene,size)=>t&&t.id===id&&t.scene===scene&&t.size===size&&
  !t.foreign&&slots[id]&&slots[id].enabled&&
  new RegExp('(?:^|[^a-z])'+name+':'+size+'(?![0-9])','i').test(canvases);
 const waze=!!(video&&valid('map',map,0x100,0x010004f0,'1088x480')&&map.state==='shown'&&
  (!hud||hud.scene!==map.scene&&hud.id!==map.id)&&
  active(0x100).length===1&&active(0x100)[0]===map.scene);
 const result=(wire,reason)=>({wire,reason,waze,carplay,bmw,guidance,rightWidget:!!active(0x200).length,
  panelScene:panel?'0x'+panel.scene.toString(16):null});
 // Ignore parked warning scenes. Some cars list them for the whole trip.
 if(guide.some(id=>id!==0x01000310&&id!==0x010004f1)||active(0x111).length)return result(null,'stock-priority');
 if(mode==='auto'&&carplay)return result(null,'carplay-turn');
 if(mode!=='metrics'&&waze)return result('map','waze-video');
 if(mode==='overlay')return result(null,'waiting-for-waze');
 if(mode==='auto'&&(!slots[0x100]||active(0x100).some(scene=>scene!==0x01000300)))return result(null,'unconfirmed-map');
 if(!valid('panel',panel,0x203,0x010004f8,'1920x720')||!hud||hud.scene===panel.scene||hud.id===panel.id)
  return result(null,'panel-binding');
 if(!/^(idle|acquiring|shown|lingering|loading|loaded)$/.test(panel.state)||
    slots[0x203].mapped.some(scene=>scene!==panel.scene)||active(0x201).length||active(0x202).length)
  return result(null,'panel-busy');
 return result('panel',bmw?'bmw-map':guidance?'bmw-guidance':'panel-ready');
}
function layer(wire,index){
 return {klass:'overlay',z:(wire==='map'?20:12)+index,exclusive:false,
  contend:wire==='panel',yield:true,guide_hold:false};
}
module.exports={select,layer};
