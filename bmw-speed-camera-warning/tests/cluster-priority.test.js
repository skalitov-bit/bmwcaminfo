'use strict';
// Exercise the actual output module and wire client, including reconnect replay.
// This verifies sent protocol messages, not physical BMW display arbitration.
const assert=require('assert'),fs=require('fs'),path=require('path'),vm=require('vm');
const EventEmitter=require('events');
const base=path.resolve(process.argv[2]||path.join(__dirname,'../apps/aurelm_speed_camera_warning'));
const sockets=[],timers=new Map();let nextTimer=1;
function later(fn){const id=nextTimer++;timers.set(id,fn);return id;}
function cancel(id){timers.delete(id);}
class Socket extends EventEmitter{
 constructor(){super();this.messages=[];}
 write(raw){
  assert.strictEqual(raw.readUInt32LE(0),raw.length-4);
  if(raw[4]===0x4a)this.messages.push(JSON.parse(raw.slice(5).toString('utf8')));
  return true;
 }
 destroy(){this.emit('close');}
 hello(targets){
  this.emit('connect');
  const body=Buffer.from(JSON.stringify({ev:'hello',proto:1,backend:'id7',targets:targets||'map:1088x480,panel:1920x720,hud:800x480'}));
  const packet=Buffer.alloc(5+body.length);packet.writeUInt32LE(body.length+1,0);packet[4]=0x4a;body.copy(packet,5);
  this.emit('data',packet);
 }
}
const clientModule={exports:{}};
vm.runInNewContext(fs.readFileSync(path.join(base,'cluster_render_client.js'),'utf8'),{
 Buffer,module:clientModule,require:n=>n==='net'?{connect:()=>{const s=new Socket();sockets.push(s);return s;}}:require(n),
 setImmediate:fn=>fn(), // Synchronous fixture. transfer.test.js checks scheduled delivery.
 setTimeout:later,clearTimeout:cancel
});
const outputModule={exports:{}};
vm.runInNewContext(fs.readFileSync(path.join(base,'cluster-output.js'),'utf8'),{
 Buffer,module:outputModule,require:n=>n==='./cluster_render_client'?clientModule.exports:require(path.join(base,n)),
 setTimeout:later,clearTimeout:cancel,setInterval:later,clearInterval:cancel
});
// This suite checks the pixel fallback and its timers. scene.test.js exercises
// the same targets with the service's effect, asset and animation messages.
const output=new outputModule.exports.CameraClusterOutput({scene:false,kombiTarget:'map',mode:'both',now:()=>0});
sockets[0].hello();
function checkLayers(socket,visible,hudPosition){
 hudPosition=hudPosition||{x:190,y:182};
 const layers=socket.messages.filter(m=>m.op==='layer');assert.strictEqual(layers.length,5);
 assert(!layers.some(m=>m.target==='panel'),'Never claim the whole-cluster popup that hides the OEM right widget');
 for(const target of ['map','hud']){
  const all=layers.filter(m=>m.target===target);assert.strictEqual(all.length,target==='map'?3:2);
  const pair=target==='map'?all.slice(1):all;
  if(target==='map'){
   const backing=all[0];assert.strictEqual(backing.x,311);assert.strictEqual(backing.y,346);
   assert.strictEqual(backing.w,460);assert.strictEqual(backing.h,134);assert.strictEqual(backing.visible,visible?1:0);
   assert.strictEqual(backing.x+backing.w/2,1088/2-3);assert.strictEqual(backing.y+backing.h,480);
   assert.strictEqual(backing.exclusive,0);assert.strictEqual(backing.guide_hold,0);
  }
  const card=pair[0],ring=pair[1];
  assert.strictEqual(card.w,420);assert.strictEqual(card.h,116);assert.strictEqual(ring.w,84);
  for(const layer of pair){
   assert.strictEqual(layer.class,'alert');assert.strictEqual(layer.z,1000);
   assert.strictEqual(layer.contend,target==='hud'?0:1,'Only MAP may reclaim a stock slot');
   assert.strictEqual(layer.yield,target==='hud'?1:0,'Both HUD layers must give way to BMW lists');
   assert.strictEqual(layer.guide_hold,0,'Neither card nor ring may suppress the OEM maneuver box');
   assert(layer.x>=0&&layer.y>=0&&layer.x+layer.w<=(target==='map'?1088:800)&&layer.y+layer.h<=480,'Layer stays inside its target');
  }
  assert.strictEqual(card.exclusive,0,'Priority must not hide unrelated lower layers');assert.strictEqual(ring.exclusive,0);
  assert.strictEqual(card.x,target==='map'?331:hudPosition.x);assert.strictEqual(card.y,target==='map'?355:hudPosition.y);
  if(target==='map'){assert.strictEqual(card.x+card.w/2,541,'Information follows the 3px left offset');assert.strictEqual(card.y+card.h,471,'Bottom padding stays inside map canvas');}
  assert.strictEqual(ring.x+ring.w/2,card.x+(target==='map'?303:269),'Ring remains centred on the fixed sign');assert.strictEqual(ring.y,card.y+(target==='map'?16:23));
  assert.strictEqual(card.visible,visible?1:0);
  assert.strictEqual(ring.visible,0,'Ring starts hidden and cannot suppress its own card');
 }
}
checkLayers(sockets[0],false);
// cluster-render charges two RGBA copies per image, globally across clients.
// Leave room for a modest 2 MiB layer belonging to another application.
const serviceBytes=sockets[0].messages.filter(m=>m.op==='layer').reduce((n,m)=>n+m.iw*m.ih*4*2,0);
assert(serviceBytes+2*1024*1024<=16*1024*1024,'Both displays must fit the shared 16 MiB service budget with another 2 MiB layer; requested '+serviceBytes);
output.show({camera:{id:'camera',limit:60},distanceM:300,speedKmh:60,type:'camera'});
for(const ref of Object.values(output.layers)){
 assert(sockets[0].messages.some(m=>m.op==='set'&&m.ref===ref&&m.visible===1));
}
// Service restart: replay must retain priority, visibility and ring-after-card order.
const layerCount=output.cr.layers.size;
output.setHudPosition({x:-500,y:1000});
assert.strictEqual(output.cr.layers.size,layerCount,'Moving does not allocate new layers');
assert.strictEqual(output.cr.layers.get(output.layers.map).opts.x,331,'HUD movement never moves KOMBI');
assert.strictEqual(output.cr.layers.get(output.layers.hud).opts.x,0);
assert.strictEqual(output.cr.layers.get(output.layers.hud).opts.y,364);
sockets[0].destroy();
const reconnect=output.cr.timer;assert(timers.has(reconnect));timers.get(reconnect)();timers.delete(reconnect);
sockets[1].hello();
// Layout is negotiated before a live card can be published again.
checkLayers(sockets[1],false,{x:0,y:364});
for(const ref of [output.layers.map,output.layers.hud,output.backplate]){
 assert(sockets[1].messages.some(m=>m.op==='set'&&m.ref===ref&&m.visible===1),'Current alert restored after hello');
}
assert.strictEqual(output.cr.layers.size,5,'Reconnect does not allocate duplicate layers');
// The protocol's yield field must also be transmitted and remembered by set().
const ref=output.layers.map;
output.cr.set(ref,{yield:true});
assert.strictEqual(sockets[1].messages.slice(-1)[0].yield,1);
output.cr.set(ref,{yield:false});
assert.strictEqual(sockets[1].messages.slice(-1)[0].yield,0);
assert.strictEqual(output.cr.layers.get(ref).opts.yield,false);
output.clear();
for(const layer of output.cr.layers.values())assert.strictEqual(layer.opts.visible,false,'Clear releases all visible layer requests');
output.setMode('hud');sockets[2].hello();
assert.strictEqual(sockets[2].messages.filter(m=>m.op==='layer').length,2);
output.show({camera:{id:'next',limit:60},distanceM:200,speedKmh:81,type:'speeding'});
output.close();assert.strictEqual(timers.size,0,'Close cancels alert, blink and reconnect timers');
// Standalone KOMBI mode must use the same path, including after a mode change.
const kombi=new outputModule.exports.CameraClusterOutput({scene:false,kombiTarget:'map',mode:'kombi',now:()=>0});
sockets[3].hello();
assert(sockets[3].messages.filter(m=>m.op==='layer').every(m=>m.target==='map'&&m.guide_hold===0&&m.exclusive===0));
kombi.show({camera:{id:'kombi',limit:60},distanceM:200,speedKmh:81,type:'speeding'});
kombi.setMode('off');
assert.strictEqual(timers.size,0);assert.strictEqual(kombi.cr,null);
kombi.setMode('both');sockets[4].hello();checkLayers(sockets[4],false);
kombi.close();assert.strictEqual(timers.size,0);
console.log('PASS: KOMBI explicit map; card/ring non-exclusive, guide_hold=0, alert z=1000, bounds, reconnect replay, both/kombi/hud/off modes and cleanup. No physical MGU assertion.');
// Live MAP/PANEL switches keep the HUD client, refs, scale and blink phase.
for(const banner of ['full','short']){
 let clock=0;
 const opt={scene:false,mode:'both',kombiTarget:'panel',hudPosition:{banner,scale:75},now:()=>clock};
 const test=new outputModule.exports.CameraClusterOutput(opt);
 let socket=sockets[sockets.length-1];socket.hello();
 let hud=test.layers.hud,ring=test.rings.hud;const layer=ref=>test.cr.layers.get(ref).opts;
 const frame={camera:{id:'s',mapcamTypeCode:1,limit:60,camera_model:'СТРЕЛКА'},distanceM:1000,speedKmh:90,type:'speeding'};
 test.show(frame);clock=80;timers.get(test.blinkTimer)();
 const phase=test.blinkTimer;
 const checkPanel=()=>{
  assert.equal(test.cr.layers.size,5);
  for(const ref of [test.backplate,test.layers.map,test.rings.map]){
   const l=layer(ref);assert.equal(l.target,'panel');assert(!l.contend&&!l.exclusive&&l.yield&&l.visible);
  }
  const backing=require(path.join(base,'kombi-backplate')),stripe=require(path.join(base,'hud-stripe'));
  assert(test.cr.layers.get(test.backplate).image.equals(backing.makePixels(stripe.fraction(test.current))),'PANEL preserves approach progress');
  assert.equal(layer(test.backplate).x,740);assert.equal(layer(test.backplate).y,536);
  assert.equal(layer(test.rings.map).x+42,layer(test.layers.map).x+303);
  assert.equal(layer(test.rings.map).y+42,layer(test.layers.map).y+58);
  assert.equal(test.layers.hud,hud);assert.equal(test.rings.hud,ring);
  for(const ref of [hud,ring]){
   assert.strictEqual(layer(ref).yield,true);
   assert.strictEqual(layer(ref).contend,false);
  }
  assert(layer(hud).visible&&layer(ring).visible);assert.equal(test.blinkTimer,phase);
  assert.equal(layer(ring).opacity,layer(test.rings.map).opacity);
 };
 checkPanel();
 assert(!socket.messages.some(m=>m.target==='map'));
 assert(socket.messages.findIndex(m=>m.ref===hud&&m.visible===1)<socket.messages.findIndex(m=>m.ref===test.backplate&&m.visible===1));
 for(const d of [999,99,9,0]){
  test.setKombiTarget('map');assert.equal(layer(test.layers.map).target,'map');assert.equal(test.cr.layers.size,5);
  test.updateDistance(d,false);test.setKombiTarget('panel');checkPanel();assert.equal(test.current.distanceM,d);
 }
 socket.destroy();const retry=test.cr.timer;timers.get(retry)();timers.delete(retry);
 socket=sockets[sockets.length-1];socket.hello();
 assert(!test.cr.layers.has(hud)&&!test.cr.layers.has(ring),'Obsolete geometry and refs retired after reconnect');
 hud=test.layers.hud;ring=test.rings.hud;checkPanel();
 assert(!socket.messages.some(m=>m.target==='map'));
 test.clear();test.setGpsStatus('lost');assert(!layer(test.backplate).visible);assert(layer(hud).visible);
 test.setMode('hud');sockets[sockets.length-1].hello();assert.equal(test.cr.layers.size,2);
 test.setMode('both');socket=sockets[sockets.length-1];socket.hello('map:1088x480,hud:800x480');
 test.show(frame);assert(test.panelUnavailable);assert.equal(test.cr.layers.size,2);assert(layer(test.layers.hud).visible);
 assert(!socket.messages.some(m=>m.target==='map'||m.target==='panel'));
 test.setKombiTarget('map');assert(!test.panelUnavailable);assert.equal(layer(test.layers.map).target,'map');
 test.close();assert.equal(timers.size,0);
}
console.log('PASS PANEL: live switching, HUD first, full/short, pulse, reconnect, GPS, missing target and MAP recovery.');
const {HudPositionEditor}=require(path.join(base,'hud-position'));
let saved={x:200,y:187,stripe:true,banner:'full',scale:100},clock=0;
const shared=new outputModule.exports.CameraClusterOutput({scene:false,kombiTarget:'map',mode:'both',now:()=>clock});sockets[sockets.length-1].hello();
const editor=new HudPositionEditor({store:{load:()=>saved,save:p=>(saved=p)},output:shared,now:()=>clock,moving:()=>false,change:()=>{},apply:p=>shared.setHudPosition(p)});
editor.open();editor.test();assert(editor.busy);assert(!shared.current,'Wait for render service before sending the test');
const testSocket=sockets[sockets.length-1];testSocket.hello();
assert.equal(testSocket.messages.find(m=>m.op==='hello').app,'aurelm_speed_camera_warning','Use the registered stable renderer client');
assert.equal(shared.current.camera.id,'hud-position-test');
const testCard=testSocket.messages.find(m=>m.op==='layer'&&m.target==='hud');assert(testCard);assert.equal(testCard.x,200);
assert(testSocket.messages.some(m=>m.op==='set'&&m.ref===testCard.ref&&m.visible===1),'Actual wire requests visible HUD');
// A single non-yielding layer, even just the overspeed ring, pins the entire HUD.
const testLayers=testSocket.messages.filter(m=>m.op==='layer'&&m.target==='hud');
assert.equal(testLayers.length,2);
for(const m of testLayers){assert.equal(m.yield,1);assert.equal(m.contend,0);}
const beforeList=testSocket.messages.length;
for(const t of [1500,3700]){
 clock=t;
 shared.cr.emit('target','hud','waiting','stock','recent calls',false,false);
 shared.cr.emit('layer',testCard.ref,'waiting','target not shown');
 timers.get(shared.blinkTimer)();editor.tick();
 assert(editor.busy&&shared.current&&shared.blinkOn);
 shared.cr.emit('target','hud','shown','','',false,false);
 assert.strictEqual(shared.layers.hud,testCard.ref);
}
assert(!testSocket.messages.slice(beforeList).some(m=>m.op==='layer'||m.op==='drop'||m.contend===1||m.yield===0),
 'BMW lists must not cause a new HUD request or override yielding');
assert.equal(editor.deadline,45000,'Showing recent calls must not restart the test');
editor.move(5,0);assert(testSocket.messages.some(m=>m.op==='set'&&m.ref===testCard.ref&&m.x===205));
clock=45001;editor.tick();assert.equal(shared.mode,'both');assert.deepStrictEqual(shared.hudPosition,saved);
shared.close();assert.equal(timers.size,0);console.log('PASS HUD editor: production renderer identity, ready handshake, visible layer, live coordinates, timeout and restoration');

// On reconnect, cached layers are sent before hello. Never replay a slot
// 0x105 banner to a new renderer whose PANEL may be back on 0x203.
{
 const c=new outputModule.exports.CameraClusterOutput({scene:false,mode:'both',now:()=>0,controlIntro:false});
 let s=sockets[sockets.length-1];s.hello();
 const routed='target panel: slot 0x105 scene 0x10004f1 1920x720: idle\ntarget hud: slot 0x323 scene 0x1000400 800x480: idle';
 const original=routed.replace('0x105','0x203');
 const event={camera:{id:'probe',limit:60,mapcamTypeCode:1},speedKmh:90,distanceM:420,type:'speeding'};
 c.show(event);
 assert(s.messages.some(m=>m.op==='status'));
 assert(c.layers.hud&&!c.layers.map&&c.panelUnavailable);
 c.cr.emit('status',original);assert(!c.layers.map);
 c.cr.emit('status',routed.replace('10004f1','1000400'));assert(!c.layers.map);
 c.cr.emit('status',routed);
 assert(c.slotVerified&&c.layers.map&&c.backplate&&c.rings.map&&!c.panelUnavailable);
 const pos=ref=>c.cr.layers.get(ref).opts;
 const oldHud=JSON.stringify(pos(c.layers.hud)),clockId=c.blinkTimer;
 c.setKombiPosition('slot105',{x:9000,y:-4});
 assert.strictEqual(pos(c.backplate).x,1460);assert.strictEqual(pos(c.backplate).y,0);
 assert.strictEqual(pos(c.layers.map).x,1480);assert.strictEqual(pos(c.layers.map).y,9);
 assert.strictEqual(pos(c.rings.map).x+42,1480+303);assert.strictEqual(pos(c.rings.map).y+42,9+58);
 c.setKombiPosition('slot105',{x:0,y:586});
 assert.strictEqual(pos(c.backplate).y,586);assert.strictEqual(pos(c.layers.map).x,20);
 assert.strictEqual(JSON.stringify(pos(c.layers.hud)),oldHud);assert.strictEqual(c.blinkTimer,clockId);
 c.setKombiPosition('panel',{x:100,y:100});assert.strictEqual(pos(c.backplate).x,0);
 c.setKombiPosition('slot105',undefined);assert.strictEqual(pos(c.backplate).x,740);
 assert.strictEqual(pos(c.backplate).y,536);
 assert(c.cr.layers.get(c.layers.map).opts.visible&&c.cr.layers.get(c.layers.hud).opts.visible);
 assert.strictEqual(s.messages.filter(m=>m.op==='layer'&&m.target==='panel').length,3);
 assert(!s.messages.some(m=>m.target==='map'||m.contend===1||m.exclusive===1));
 s.destroy();assert(!c.slotVerified&&!c.layers.map&&!c.layers.hud);
 assert.equal(c.cr.layers.size,0,'No cached HUD or slot replay before a new hello');
 const timer=c.cr.timer;timers.get(timer)();timers.delete(timer);
 s=sockets[sockets.length-1];s.hello();c.cr.emit('status',original);
 assert(!s.messages.some(m=>m.target==='map'||m.target==='panel'));
 assert(!c.layers.map&&c.cr.layers.get(c.layers.hud).opts.visible);
 c.cr.emit('status',routed.replace('10004f1','10004f0'));assert(!c.layers.map&&c.layers.hud);
 c.cr.emit('status',routed);assert(c.layers.map);
 for(let i=0;i<3;i++){
  c.clear();assert(!c.cr.layers.get(c.layers.map).opts.visible);
  c.show(event);
  assert(c.cr.layers.get(c.layers.map).opts.visible&&c.cr.layers.get(c.layers.hud).opts.visible);
  assert(!s.messages.some(m=>m.target==='map'||m.contend===1||m.exclusive===1));
 }
 c.cr.emit('status',original);assert(!c.layers.map&&c.layers.hud);
 c.setKombiTarget('map');assert.equal(c.cr.layers.get(c.layers.map).opts.target,'map');
 c.close();assert.equal(timers.size,0);
 console.log('PASS SLOT 0x105: verified mapping only, HUD concurrent, scene conflicts, reconnect and restore.');
}
