'use strict';
// A target name in "hello" only describes a canvas. Check the binding on
// every connection before creating any layers for a slot-specific choice.
function target(value){return value==='panel'||value==='slot105'?value:'map';}
function binding(text){
 const routes={};
 String(text||'').split(/\r?\n/).forEach(line=>{
  const m=/^target (panel|hud): slot (0x[\da-f]+) scene (0x[\da-f]+) (\d+)x(\d+): (.*)$/i.exec(line.trim());
  if(m)routes[m[1].toLowerCase()]={slot:Number(m[2]),scene:Number(m[3]),state:m[6]};
 });
 const panel=routes.panel,hud=routes.hud;
 const slot=/^\s*slot 0x0*105 status (\d+):[ \t]*(.*)$/im.exec(String(text||''));
 const enabled=slot&&[1,2].indexOf(Number(slot[1]))>=0;
 const free=!!enabled&&!/\bmap\s+[1-9]/i.test(slot[2])&&(!slot[2]||/^(?:none|empty|-)$/i.test(slot[2])||/\bmap 0\b/.test(slot[2]));
 const conflict=!!(panel&&hud&&panel.scene===hud.scene);
 return {panel,hud,free,conflict,verified:!!(panel&&panel.slot===0x105&&panel.scene===0x010004f1&&hud&&!conflict&&(!slot||enabled))};
}
module.exports={target,binding};
