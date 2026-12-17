'use strict';
const fs=require('fs'),assert=require('assert'),path=require('path'),Events=require('events');
const dir=path.resolve(process.argv[2]||path.join(__dirname,'../apps/aurelm_speed_camera_warning'));
const {PositionEditor}=require(path.join(dir,'kombi-position'));
const {target,binding}=require(path.join(dir,'kombi-slot'));
const {ensureDefault}=require(path.join(dir,'slot105-trial'));
const backing=require(path.join(dir,'kombi-backplate'));
const spec=require(path.join(dir,fs.existsSync(path.join(dir,'kit/app-spec.json'))?'kit/app-spec.json':'app.json'));
assert.equal(spec.settings.find(x=>x.key==='kombi_target').default,'slot105');
assert.equal(target(undefined),'slot105');assert.equal(target('panel'),'panel');assert.equal(target('map'),'map');
const layout=backing.layout('map:1088x480','map',{x:1555,y:555});
assert.equal(layout.x,628);assert.equal(layout.y,346);
const client=new Events();client.ready=true;client.targets='map:1088x480,panel:1920x720,hud:800x480';
const output={mode:'both',kombiTarget:'slot105',cr:client,layers:{map:'bg'},slotVerified:true,kombiPositions:{},
 setKombiPosition(k,p){this.kombiPositions[k]=p;},show(e){this.current=e;},clear(){this.current=null;}};
const settings={get(k){return this[k];},set(k,v){this[k]=JSON.parse(JSON.stringify(v));}};
let parked=true;
const editor=new PositionEditor(output,settings,()=>parked,()=>{});
editor.open();assert.equal(editor.layout().x,740);assert.equal(editor.layout().y,536);editor.move(-1,1);editor.save();
assert.deepStrictEqual(settings.kombi_positions.slot105,{x:720,y:556});
editor.move(-1,1);editor.test();assert(editor.busy&&output.current);
editor.move(1,1);assert.deepStrictEqual(output.kombiPositions.slot105,{x:720,y:586});
parked=false;editor.tick(true);assert(!editor.busy&&!output.current);
assert.deepStrictEqual(output.kombiPositions.slot105,{x:720,y:556});
editor.test();assert(!editor.busy);parked=true;
editor.open();editor.test();editor.until=Date.now()-1;editor.tick(true);assert(!editor.busy);
editor.test();editor.tick(false);assert(!editor.busy);
output.slotVerified=false;editor.test();assert(!editor.busy);
output.kombiTarget='map';editor.open();editor.move(1,-1);editor.save();
assert.deepStrictEqual(settings.kombi_positions.map,{x:331,y:326});
output.kombiTarget='panel';editor.open();editor.move(-1,0);editor.save();
assert.deepStrictEqual(settings.kombi_positions.panel,{x:720,y:536});
assert.deepStrictEqual(settings.kombi_positions.slot105,{x:720,y:556});
output.kombiTarget='slot105';editor.open();editor.reset();editor.save();
assert(!settings.kombi_positions.slot105&&settings.kombi_positions.map&&settings.kombi_positions.panel);
assert.equal(editor.layout().x,740);assert.equal(editor.layout().y,536);
const stock='target panel: slot 0x203 scene 0x10004f8 1920x720: idle\ntarget hud: slot 0x323 scene 0x1000400 800x480: idle\nslot 0x105 status 1: none';
const assigned=stock.replace('0x203 scene 0x10004f8','0x105 scene 0x10004f1');
async function boot(kind){
 let mode=kind==='kept'?'kept':'stock',active=true,closed=false;
 const commands=[];
 client.status=()=>{
  let t=mode==='stock'?stock:assigned;
  if(kind==='busy')t=t.replace('none','0x1000310 class 0 map 1');
  if(kind==='conflict')t=t.replace('0x10004f1','0x1000400');
  if(kind==='timeout')t=stock;
  output.slotVerified=binding(t).verified;
  client.emit('status',t);
 };
 const service={close(){closed=true;},async send(c){
  if(kind==='offline')throw Error('offline');
  commands.push(c);
  if(c==='try'){mode='trial';if(kind==='moving')active=false;client.status();}
  if(c==='keep')mode='kept';
  if(c==='revert')mode='stock';
  return mode;
 }};
 let error;
 try{await ensureDefault(output,()=>active,service,async()=>{});}catch(e){error=e;}
 assert(closed);assert(!output.current);
 if(kind==='ok'||kind==='kept'){
  assert(!error);assert.equal(mode,'kept');
  assert.deepStrictEqual(commands,kind==='ok'?['status','try','keep']:['status']);
 }else{
  assert(error);assert.equal(mode,'stock');
  if(kind==='busy'||kind==='offline')assert(!commands.includes('try'));
  else assert.deepStrictEqual(commands,['status','try','revert']);
 }
}
(async()=>{for(const kind of ['ok','kept','offline','busy','timeout','conflict','moving'])await boot(kind);
console.log('PASS positions, limits, reset, interrupted silent test and automatic slot105 routing');
})().catch(e=>{console.error(e);process.exitCode=1;});

