'use strict';
// F90 scenario: the renderer offers 103 only. Run the actual service against a private config.
const assert=require('assert'),path=require('path'),fs=require('fs'),os=require('os'),Events=require('events');
const dir=path.resolve(process.argv[2]||path.join(__dirname,'../apps/aurelm_speed_camera_warning'));
const {target,binding}=require(path.join(dir,'kombi-slot'));
const {SlotTrial,ensureDefault,release}=require(path.join(dir,'slot105-trial'));
const {DisplayOutputProbe}=require(path.join(dir,'display-output-probe'));
const {PositionEditor}=require(path.join(dir,'kombi-position'));
const {create,parse}=require('../native/speedcam-cluster/cluster');
assert.equal(target('slot103'),'slot103');
assert.equal(target('slot104'),'slot105');
const choice=require('../apps/aurelm_speed_camera_warning/app.json').settings.find(s=>s.key==='kombi_target');
assert.equal(choice.default,'slot105');
assert(choice.options.some(v=>v[0]==='slot103'));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'sc103-'));
const dirs=['var','var/opt','var/opt/cluster-render','var/opt/cluster-render/current'].map(s=>path.join(root,s));
dirs.forEach(d=>fs.mkdirSync(d));
const file=path.join(dirs[2],'cluster-render.local.conf');
const original='hud_slot = 0x323\n';
fs.writeFileSync(file,original);
const cfg=()=>parse(fs.readFileSync(file,'utf8'));
const cr=new Events();cr.ready=true;cr.targets='map:1088x480,hud:800x480,panel:1920x720';
let saved='map',active=true,entry='slot 0x103 status 1: none',fault='',starts=0;
const output={cr,layers:{hud:'hud'},mode:'both',kombiTarget:'map',kombiPositions:{slot105:{x:1,y:2}},
 setKombiTarget(t){this.kombiTarget=t;cr.status();},setMode(m){this.mode=m;},setGpsStatus(){},
 setKombiPosition(t,p){this.kombiPositions[t]=p;},show(e){assert(this.slotVerified&&this.layers.hud&&this.layers.map);this.current=e;},clear(){this.current=null;}};
cr.status=()=>{
 const slot=cfg().slot;
 const text='target panel: slot '+(slot?'0x'+slot+' scene 0x10004f1':'0x203 scene 0x1000400')+' 1920x720: idle\ntarget hud: slot 0x323 scene 0x1000400 800x480: idle\n'+entry;
 output.slotVerified=binding(text,output.kombiTarget).verified;
 if(fault==='hud'&&cfg().mode==='trial')output.layers.hud=null;
 output.layers.map=output.slotVerified?'panel':null;cr.emit('status',text);
};
const restart=()=>{
 starts++;
 if(fault==='late-denial'&&cfg().slot==='105')entry=entry.replace('0x105 status 1','0x105 status 0');
 cr.status();
};
let router=create(root,restart);
function service(){
 const client={};
 return {close(){router.disconnect(client);},async send(c){
  if(c==='keep'&&fault==='keep')throw Error('rejected');
  const r=router.command(client,c);if(fault==='motion'&&r==='trial')active=false;return r;
 }};
}
const sleep=async()=>{};
async function select(save){
 const probe=new DisplayOutputProbe(output,{sleep});
 return probe.run(new SlotTrial(()=>active,save,service(),'slot103',value=>{
  if(fault==='disk')throw Error('write failed');
  const old=saved;saved=value;return ()=>{saved=old;};
 }));
}
async function automatic(){
 const alt=entry,primary='slot 0x105 status 1: none\n',disabled='slot 0x105 status 0: none\n';
 for(const [cause,rows,expected,restarts] of [
  ['both',primary+alt,'105',1],['missing',alt,'103',1],['disabled',disabled+alt,'103',1],
  ['occupied','slot 0x105 status 1: 0x400 class 0 map 1\n'+alt,'103',1],
  ['late-denial',primary+alt,'103',3],['late-ready',alt,'105',1],
  ['bad','slot 0x105 status 1: unknown\n'+alt,null,0],['duplicate',disabled+disabled+alt,null,0],
  ['busy103',alt.replace('none','0x400 class 0 map 1'),null,0],['missing103','',null,0],
  ['manual',alt,null,0],['motion',alt,null,2],['hud',alt,null,2],
  ['disk',alt,null,2],['keep',alt,null,2],['offline',alt,null,0]
 ]){
  const before=starts;
  fault=cause;entry=rows;active=true;saved='slot105';output.layers.hud='hud';output.setKombiTarget(saved);
  const persist=value=>{
   assert.equal(value,'slot103');assert(output.slotVerified&&output.layers.map&&output.layers.hud);
   if(fault==='disk')throw Error('disk');
   saved=value;return ()=>{saved='slot105';};
  };
  const wait=async ms=>{
   if(ms===400&&cause==='late-ready')entry=primary+alt;
   if(ms===400&&cause==='offline')cr.ready=false;
  };
  let error;
  try{await ensureDefault(output,()=>active,service(),wait,cause==='manual'?null:persist);}catch(e){error=e;}
  cr.ready=true;
  assert.equal(!!error,!expected,cause+' '+error);
  assert.equal(starts-before,restarts,cause);assert.equal(saved,'slot'+(expected||'105'),cause);
  assert.equal(output.kombiTarget,saved,cause);assert(!output.current);
  if(expected){
   assert.equal(cfg().slot,expected);assert.equal(cfg().mode,'kept');
   const n=starts;
   router=create(root,restart);router.recover();
   await ensureDefault(output,()=>true,service(),sleep);assert.equal(starts,n,'no repeated binding');
   await release(output,()=>true,service());
  }
  assert.equal(fs.readFileSync(file,'utf8'),original,cause);
 }
 // Simulate a stale 105 binding, failure of a swap, and a successful retry.
 active=true;fault='';entry=primary+alt;saved='slot105';output.setKombiTarget(saved);
 await ensureDefault(output,()=>active,service(),sleep);
 const original105=fs.readFileSync(file,'utf8');
 entry=alt;cr.status();assert(!output.slotVerified);
 const persist=value=>{saved=value;return ()=>{saved='slot105';};};
 fault='keep';let rejected=false;
 try{await ensureDefault(output,()=>active,service(),sleep,persist);}catch(e){rejected=true;}
 assert(rejected);assert.equal(saved,'slot105');assert.equal(output.kombiTarget,saved);
 assert.equal(fs.readFileSync(file,'utf8'),original105);
 fault='';
 await ensureDefault(output,()=>active,service(),sleep,persist);
 assert.equal(saved,'slot103');assert.equal(cfg().slot,'103');assert(output.slotVerified);
 // If preferences were reset separately, reuse a verified 103 without a restart.
 const n=starts;saved='slot105';output.setKombiTarget(saved);
 await ensureDefault(output,()=>active,service(),sleep,persist);
 assert.equal(starts,n);assert.equal(saved,'slot103');assert(output.slotVerified);
 await release(output,()=>true,service());
 assert.equal(fs.readFileSync(file,'utf8'),original);
 active=true;fault='';entry=alt;starts=0;saved='map';output.setKombiTarget(saved);
 console.log('PASS default 105 then 103: priority, availability, delayed status, HUD, rollback, manual selection and restart');
}
(async()=>{
 await automatic();
 for(const bad of ['', 'slot 0x103 status 0: none','slot 0x103 status 1: 0x400 class 0 map 1',
 'slot 0x103 status 1: unknown','slot 0x105 status 1: none',entry+'\n'+entry]){
  const old=entry;entry=bad;assert.equal((await select(true)).phase,'failed');entry=old;
  assert.equal(starts,0);assert.equal(saved,'map');
 }
 for(const cause of ['motion','disk','keep','']){
  fault=cause;const report=await select(!!cause);active=true;
  assert.equal(report.phase,cause?'failed':'completed',cause);
  assert(report.slot103.restored);assert.equal(saved,'map');assert.equal(cfg().mode,'stock');
 }
 const report=await select(true);
 assert(report.slot103.saved);assert.equal(saved,'slot103');assert.equal(output.kombiTarget,saved);
 assert.equal(cfg().slot,'103');assert.equal(cfg().mode,'kept');
 const before=starts;
 router=create(root,restart);router.recover();
 await ensureDefault(output,()=>true,service(),sleep);assert.equal(starts,before);
 const settings={get(){return output.kombiPositions;},set(k,v){assert.equal(k,'kombi_positions');this.v=v;}};
 const editor=new PositionEditor(output,settings,()=>true,()=>{});
 editor.open();editor.move(1,0);editor.save();
 assert.deepStrictEqual(settings.v.slot103,{x:760,y:536});assert.equal(settings.v.slot105.x,1);
 await release(output,()=>true,service());assert.equal(fs.readFileSync(file,'utf8'),original);
 await ensureDefault(output,()=>true,service(),sleep);assert.equal(cfg().slot,'103');assert.equal(cfg().mode,'kept');
 await release(output,()=>true,service());assert.equal(fs.readFileSync(file,'utf8'),original);
 console.log('PASS 103 only, HUD, startup, position, missing/busy/malformed, temporary, motion, write/keep failure and restore');
})().catch(e=>{console.error(e);process.exitCode=1;}).then(()=>{fs.unlinkSync(file);dirs.reverse().forEach(d=>fs.rmdirSync(d));fs.rmdirSync(root);});
