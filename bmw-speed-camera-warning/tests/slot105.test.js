'use strict';
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert'),Events=require('events');
const dir=path.resolve(process.argv[2]||path.join(__dirname,'../apps/aurelm_speed_camera_warning'));
const {Slot105Trial,parked,state,available,UNBOUND}=require(path.join(dir,'slot105-trial'));
const {binding}=require(path.join(dir,'kombi-slot'));
const {DisplayOutputProbe}=require(path.join(dir,'display-output-probe'));
const stock='target panel: slot 0x203 scene 0x1000400 1920x720: idle\ntarget hud: slot 0x323 scene 0x1000400 800x480: idle\nslot 0x105 status 1: 0x1000310 class 0 map 0';
const mapped=stock.replace('0x203 scene 0x1000400','0x105 scene 0x10004f1');
const lab={mode:'stock'};
assert(parked({valid:true,speedKmh:0},null));
assert(!parked({valid:false,speedKmh:0},null));
assert(!parked({valid:true,speedKmh:0},{speedKmh:5}));
assert.equal(available(binding(stock),lab),UNBOUND);
for(const s of [stock.replace('map 0','map 1'),stock.replace('map 0','map 3'),stock.replace('status 1','status 0'),stock.split('\n')[0],stock.replace('idle','shown')]){
 assert(available(binding(s),lab)&&available(binding(s),lab)!==UNBOUND);
}
assert.equal(available(binding(mapped),null),'');
assert(available(binding(mapped),{mode:'trial'}));
assert(available(binding(stock),{mode:'kept'})!==UNBOUND);
async function test(kind){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'sc105-')),input=path.join(root,'in'),req=path.join(input,'request'),file=path.join(root,'state');
 fs.mkdirSync(input);
 const write=s=>fs.writeFileSync(file,'mode='+s+'\nslot=0x105\nscene=0x010004f1\nclass=0\nleft=29\n');
 if(kind!=='missing')write('stock');
 if(kind==='busy')fs.writeFileSync(req,'scan\n');
 let active=true,frames=0,commands=[],text=kind==='bound'?mapped:stock;
 const cr=new Events();cr.ready=true;cr.targets='map:1088x480,hud:800x480,panel:1920x720';
 const output={mode:'kombi',kombiTarget:'map',cr,layers:{hud:'h'},setMode(m){this.mode=m;},setGpsStatus(){},setKombiTarget(t){this.kombiTarget=t;},
  clear(){this.current=null;},show(e){this.current=e;frames++;assert.equal(this.mode,'both');assert.equal(this.kombiTarget,'slot105');assert(this.slotVerified);}};
 cr.status=()=>{output.slotRoute=binding(text);output.slotVerified=output.slotRoute.verified;output.layers.map=output.slotVerified?'p':null;cr.emit('status',text);};
 const probe=new DisplayOutputProbe(output,{sleep:async()=>{
  if(!fs.existsSync(req))return;
  const line=fs.readFileSync(req,'utf8').trim();commands.push(line);fs.unlinkSync(req);
  if(line==='revert'){write('stock');text=stock;}
  else {
   assert.equal(line,'try 0x105 0x010004f1 0 30');
   write('trial');if(kind!=='unverified')text=mapped;
   if(kind==='cancel')probe.stop();
   if(kind==='motion')active=false;
   if(kind==='other')fs.writeFileSync(file,'mode=trial\nslot=0x108\n');
  }
  cr.status();
 }});
 try{
  const r=await probe.run(new Slot105Trial(()=>active,root));
  assert.equal(output.mode,'kombi');assert.equal(output.kombiTarget,'map');assert(!output.current&&!probe.busy);
  if(kind==='bound'||kind==='ok'){assert.equal(r.phase,'completed',r.error);assert.equal(r.snapshots.length,2);assert.equal(frames,1);}
  else{assert.notEqual(r.phase,'completed');assert.equal(frames,0);}
  if(kind==='bound'||kind==='missing'||kind==='busy'){assert.equal(commands.length,0);if(kind==='busy')assert.equal(fs.readFileSync(req,'utf8'),'scan\n');}
  else if(kind==='other')assert.equal(commands.length,1);
  else{assert.equal(commands[1],'revert');assert.equal(state(root).mode,'stock');assert(r.slot105.restored);}
 }finally{
  [file,req].forEach(f=>{if(fs.existsSync(f))fs.unlinkSync(f);});fs.rmdirSync(input);fs.rmdirSync(root);
 }
}
(async()=>{for(const kind of ['ok','bound','busy','missing','cancel','motion','unverified','other'])await test(kind);
 console.log('PASS 0x105: availability, protected request, temporary restore, cancellation, movement, no writes on pre-bound or missing helper.');
})().catch(e=>{console.error(e);process.exitCode=1;});
