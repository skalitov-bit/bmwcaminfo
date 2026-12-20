'use strict';
const assert=require('assert'),path=require('path'),fs=require('fs'),os=require('os'),vm=require('vm');
const root=path.join(__dirname,'../native/bmwcaminfo-voice');
const {AudioOutput}=require(root+'/audio-output');
const {MusicDucker}=require(root+'/music-ducker');
const {MixerSettings}=require(root+'/mixer-settings');
const {MixerPanel,musicStatus}=require('../apps/aurelm_speed_camera_warning/mixer-panel');
const {collect}=require(root+'/audio-report');
const history=require(root+'/overlay-history');
const ctx={require:n=>n==='fs'?{existsSync:()=>true}:n.startsWith('./')?require(path.join(root,n)):require(n),
 console:{log(){}},setTimeout:f=>f()};
const source=fs.readFileSync(path.join(root,'voice.js'),'utf8');
vm.runInNewContext(source.slice(0,source.indexOf('var voice = new VoiceService();')),ctx);
const noop=async()=>{},live=()=>true,file='camera-500.m4a',beat={volume:40,intervalMs:600,cameraId:'hidden'};
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'overlay-mute-'));
function rig(backend,voice,beeper,musicDuck){
 let time=1000,offset=2,route=null;
 const x={writes:[],connects:0,disconnects:0,players:0,nonzero:false};
 const s=x.s=new ctx.VoiceService();
 const send=async(...buffers)=>{if(x.failAudio)throw Error('audio fault');if(buffers.some(b=>b.some(v=>v)))x.nonzero=true;};
 const o=x.o={musicDuckJournal:path.join(dir,'duck.json'),legacyDuckJournal:path.join(dir,'legacy.json'),
  mixerFile:path.join(dir,'mix.json'),now:()=>time,sleep:async ms=>{
   // Let the simulated stream feed before jumping over a UI preview delay.
   if(ms>=600)await new Promise(resolve=>setImmediate(resolve));
   time+=ms;
  },
  read:()=>Buffer.alloc(4800,12),alsa:{checkConverterStream:noop},
  makePulseRuntime:()=>({stats:{},check:noop,start:noop,drain:noop,close:noop,boot:noop,attach:noop,detach:noop,writeMix:send,writePair:send})};
 Object.assign(s,{audioBackend:backend,fileFallback:backend==='file',audioOverlay:true,init:noop,
  createOverlayPlayer:async()=>({callMethod:async name=>{assert.equal(name,'playFile');x.players++;return {EntError:'OK'};},shutdown:noop}),
  createCarplayDuckingControl:async()=>({candidates:[{type:1,name:'MSP_VOLUME_OFFSET_DB',units:1}],
   read:async()=>[{type:1,value:offset}],write:async(id,p,v)=>{assert.equal(id,50);x.writes.push(v);offset=v;},close:noop}),
  cc:{callMethod:async(k,a)=>{
   if(k==='getListMainSources')return [{sourceID:50,name:'CarPlayMedia'},{sourceID:1048,name:'OAPGenericOverlay',availability:{availability:1}}];
   if(k==='getListMainSinks')return [{sinkID:1024,name:'MediaSink_Front'}];
   if(k==='getListMainConnections')return [{mainConnectionID:8,sourceID:50,sinkID:1024,connectionState:2}].concat(route?[route]:[]);
   if(k==='connect'){
    assert(!route);x.connects++;
    if(x.reject)return {amError:1};
    if(x.timeout)throw Error('timeout');
    route={mainConnectionID:9,sourceID:a.sourceID,sinkID:a.sinkID,connectionState:x.notReady?1:2};
    return {amError:0,mainConnectionID:9};
   }
   if(k==='disconnect'){assert.equal(a.mainConnectionID,9);x.disconnects++;if(!x.stuck)route=null;return {amError:0};}
   throw Error(k);
  }}});
 s.musicDucker=new MusicDucker(s,o);
 s.mixer=new AudioOutput(s,o);
 x.d={s,alsa:o.alsa};x.d.mix=new MixerSettings(x.d,o);
 s.audioMix=x.d.mix.values={voice,beeper,duck:100,musicDuck};
 x.close=async()=>{await s.mixer.close();await s.musicDucker.close();assert.equal(offset,2);};
 return x;
}
async function trial(backend,voice,beeper,enabled,request){
 const x=rig(backend,voice,beeper,enabled),s=x.s;
 try{
  if(!voice&&!beeper)assert.strictEqual(s.mixer.prewarm(),false);
  if(request==='voice')assert((await s.play(file,40,{live})).ok,s.lastError);
  else assert(s.mixer.set(beat,{}).ok);
  await s.mixer.running;assert(!s.lastError,s.lastError);
  const audible=!!(request==='voice'?voice:beeper);
  const log=history.snapshot(s);
  assert.deepStrictEqual([x.connects,x.disconnects,log.requests,log.opened,log.released,log.errors],[+audible,+audible,+audible,+audible,+audible,0]);
  assert.strictEqual(x.nonzero||x.players>0,audible);
  assert.deepStrictEqual(x.writes,enabled&&request==='voice'&&audible?[-4,2]:[]);
  if(audible){
   const h=log.history[0];
   assert.deepStrictEqual([h.reason,h.musicDuckEnabled,h.state,h.sourceID,h.sinkID,h.connectionID],[request,enabled,'released',1048,1024,9]);
   assert(h.openedAt&&h.releaseRequestedAt&&h.releasedAt&&h.openMs>=0&&h.durationMs>=0&&h.releaseMs>=0);
   assert.equal(h.backend,backend);
  }else assert.equal(log.muted[request],1);
 }finally{await x.close();}
}
async function panelTest(){
 const x=rig('pulse-clean',100,40,true),s=x.s,d=x.d;
 const p={o:{getVolume:()=>40},generation:0,change(){},moving:()=>false,request:async r=>{
  if(r.action==='audio-mixer-listen')return d.mix.listen(r,live);
  return r.action==='audio-mixer-save'?d.mix.save(r.values):d.mix.snapshot();
 }};
 const panel=new MixerPanel(p);
 try{
  await panel.open();panel.toggleMusic();assert(s.audioMix.musicDuck);assert(!panel.values.musicDuck);
  await panel.action('audio-mixer-save');
  assert.equal(new MixerSettings({s:{}},x.o).values.musicDuck,false);
  assert((await s.play(file,40,{live})).ok);await s.mixer.running;assert.deepStrictEqual(x.writes,[]);
  panel.toggleMusic();await panel.action('audio-mixer-save');
  assert.equal(new MixerSettings({s:{}},x.o).values.musicDuck,true);
  assert((await s.play(file,40,{live})).ok);await s.mixer.running;assert.deepStrictEqual(x.writes,[-4,2]);
  const preview=values=>d.mix.listen({volume:40,values:Object.assign({},s.audioMix,values)},live);
  const silent=await preview({voice:0,beeper:0});
  assert(silent.muted&&/пропущена/.test(musicStatus(silent)));assert.equal(x.connects,2);
  const beep=await preview({voice:0});assert(/Только бипер/.test(musicStatus(beep)));assert.equal(x.connects,3);
  assert.deepStrictEqual(x.writes,[-4,2]);
  const report=await collect(d,{}, {exec:(bin,args,opts,cb)=>cb(null,'{}','')});
  assert.equal(report.overlayHistory.history[2].reason,'beeper');assert(report.overlayHistory.history[2].diagnostic);
  assert.equal(report.overlayHistory.released,3);assert.equal(x.connects,3);
  const view=require('../apps/aurelm_speed_camera_warning/diagnostic-report-view').audioReport(report);
  assert.equal(view['OVERLAY: ПОДКЛЮЧЕНИЕ И ОСВОБОЖДЕНИЕ'].history[0].reason,'beeper');
  assert(!JSON.stringify(report.overlayHistory).includes(beat.cameraId));
  assert.equal(s.audioMix.voice,100);
 }finally{await x.close();}
}
async function shared(){
 const x=rig('pulse-pro',100,40,false),s=x.s;
 let resume,started;
 const first=new Promise(resolve=>{started=resolve;});
 const hold=new Promise(resolve=>{resume=resolve;});
 try{
  const runtime=x.o.makePulseRuntime();
  runtime.writeMix=async()=>{started();await hold;};
  x.o.makePulseRuntime=()=>runtime;
  assert(s.mixer.set(beat,{}).ok);
  await first;
  const before=history.snapshot(s);
  assert.equal(before.history[0].state,'open');
  const voice=s.play(file,40,{live});
  // Wait for the asynchronous check of the crash recovery journal.
  for(let i=0;i<200&&!s.mixer.current.voice.jobs.length;i++)await new Promise(resolve=>setTimeout(resolve,2));
  assert(s.mixer.current.voice.jobs.length);
  resume();
  assert((await voice).ok);await s.mixer.running;
  assert.deepStrictEqual(x.writes,[]);
  assert.equal(before.history[0].state,'open');
  assert.equal(x.connects,1);assert.equal(x.disconnects,1);
  assert(history.snapshot(s).history[0].combined);
 }finally{resume();await x.close();}
}
async function failures(){
 for(const fault of ['reject','timeout','stuck','notReady','failAudio']){
  const x=rig('pulse-clean',100,40,true);x[fault]=true;
  try{
   await x.s.play(file,40,{live});await x.s.mixer.running;
   assert.deepStrictEqual(x.writes,[-4,2]);
   const log=history.snapshot(x.s),h=log.history[0];
   assert.equal(h.state,({reject:'failed',timeout:'unconfirmed',stuck:'unconfirmed',notReady:'released',failAudio:'released'})[fault],fault);
   if(fault==='stuck'){assert(h.cleanupError);assert.equal(log.released,0);}
   if(fault==='notReady'){assert(h.error);assert(!h.openedAt);}
   if(fault==='failAudio')assert(/audio fault/.test(x.s.lastError));
   if(['reject','timeout'].includes(fault))assert.equal(x.disconnects,0);
  }finally{await x.close();}
 }
}
(async()=>{
 try{
  for(const backend of ['pulse','pulse-clean','pulse-pro','file']){
   for(const flag of [false,true])for(const gain of [0,100]){
    await trial(backend,gain,40,flag,'voice');
    if(backend!=='file')await trial(backend,0,gain,flag,'beeper');
   }
  }
  await panelTest();await shared();await failures();
  const s={};
  for(let i=0;i<30;i++)history.begin(s,'test','voice',{}).finish(Error('test'));
  assert.equal(history.snapshot(s).history.length,24);
  console.log('Overlay: 28 playback combinations, mixer save/reload and preview, report, 5 failures, history cap OK');
 }finally{
  fs.readdirSync(dir).forEach(f=>fs.unlinkSync(path.join(dir,f)));fs.rmdirSync(dir);
 }
})().then(()=>{finished=true;}).catch(e=>{console.error(e);process.exitCode=1;});
let finished=false;
process.on('beforeExit',()=>{if(!finished)process.exitCode=1;});
