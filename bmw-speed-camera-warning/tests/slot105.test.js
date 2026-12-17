'use strict';
const path=require('path'),assert=require('assert'),Events=require('events');
const dir=path.resolve(process.argv[2]||path.join(__dirname,'../apps/aurelm_speed_camera_warning'));
const {Slot105Trial,parked,release,available,UNBOUND}=require(path.join(dir,'slot105-trial'));
const {binding}=require(path.join(dir,'kombi-slot'));
const {DisplayOutputProbe}=require(path.join(dir,'display-output-probe'));
const stock='target panel: slot 0x203 scene 0x1000400 1920x720: idle\ntarget hud: slot 0x323 scene 0x1000400 800x480: idle\nslot 0x105 status 1: 0x1000310 class 0 map 0';
const mapped=stock.replace('0x203 scene 0x1000400','0x105 scene 0x10004f1');
const lab='stock';
const spec=require('../apps/aurelm_speed_camera_warning/app.json');
assert.equal(spec.settings.find(x=>x.key==='kombi_target').default,'slot105');
assert(parked({valid:true,speedKmh:0},null));
assert(!parked({valid:false,speedKmh:0},null));
assert(!parked({valid:true,speedKmh:0},{speedKmh:5}));
assert.equal(available(binding(stock),lab),UNBOUND);
for(const s of [stock.replace('map 0','map 1'),stock.replace('map 0','map 3'),stock.replace('status 1','status 0'),stock.split('\n')[0],stock.replace('idle','shown')]){
 assert(available(binding(s),lab)&&available(binding(s),lab)!==UNBOUND);
}
assert.equal(available(binding(mapped),'kept'),'');
assert(available(binding(mapped),'trial'));
assert(available(binding(stock),'kept')!==UNBOUND);
async function test(kind){
 let mode=kind==='bound'?'kept':'stock',closed=false;
 let active=true,frames=0,commands=[],text=kind==='bound'?mapped:stock;
 const cr=new Events();cr.ready=true;cr.targets='map:1088x480,hud:800x480,panel:1920x720';
 const output={mode:'kombi',kombiTarget:'map',cr,layers:{hud:'h'},setMode(m){this.mode=m;},setGpsStatus(){},setKombiTarget(t){this.kombiTarget=t;},
  clear(){this.current=null;},show(e){this.current=e;frames++;assert.equal(this.mode,'both');assert.equal(this.kombiTarget,'slot105');assert(this.slotVerified);}};
 cr.status=()=>{output.slotRoute=binding(text);output.slotVerified=output.slotRoute.verified;output.layers.map=output.slotVerified?'p':null;cr.emit('status',text);};
 const service={
  async send(line){
   if(line==='status'){if(kind==='missing')throw Error('offline');return mode;}
   if(kind==='busy')throw Error('busy');
   commands.push(line);
   if(line==='try'){
    mode='trial';if(kind!=='unverified')text=mapped;
    if(kind==='cancel')probe.stop();
    if(kind==='motion')active=false;
    if(kind==='other')text=mapped.replace('10004f1','1000400');
   }else if(line==='keep')mode='kept';
   else{assert(['stock','revert'].includes(line));mode='stock';text=stock;}
   cr.status();return mode;
  },
  close(){closed=true;}
 };
 const probe=new DisplayOutputProbe(output,{sleep:async()=>{}});
 if(kind==='refused'){const show=output.show.bind(output);output.show=e=>{show(e);cr.emit('refused','layer','p','busy');};}
 const save=kind!=='ok';
 const r=await probe.run(new Slot105Trial(()=>active,save,service));
 assert(closed);assert.equal(output.mode,'kombi');assert.equal(output.kombiTarget,'map');assert(!output.current&&!probe.busy);
 if(['bound','ok','save'].includes(kind)){
  assert.equal(r.phase,'completed',r.error||r.cleanupError);assert.equal(r.snapshots.length,2);assert.equal(frames,1);
 }else{assert.notEqual(r.phase,'completed');if(kind!=='refused')assert.equal(frames,0);}
 if(kind==='save'||kind==='bound'){
  assert.deepStrictEqual(commands,kind==='save'?['try','keep']:[]);assert(r.slot105.saved);assert.equal(mode,'kept');
  await release(output,()=>true,service);assert.equal(mode,'stock');assert.equal(commands.pop(),'stock');
 }else if(kind==='missing'||kind==='busy'){assert.equal(commands.length,0);}
 else{assert.deepStrictEqual(commands,['try','revert']);assert.equal(mode,'stock');assert(r.slot105.restored);}
}
(async()=>{for(const kind of ['ok','save','bound','busy','missing','cancel','motion','unverified','other','refused'])await test(kind);
 console.log('PASS 0x105: temporary, persistent, unverified, collision, restore, cancellation, movement and refusal.');
})().catch(e=>{console.error(e);process.exitCode=1;});
