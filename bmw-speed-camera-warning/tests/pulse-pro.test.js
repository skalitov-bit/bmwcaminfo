'use strict';
const assert=require('assert'),path=require('path'),fs=require('fs'),os=require('os'),EventEmitter=require('events');
const root=path.join(__dirname,'../native/bmwcaminfo-voice');
const {AudioOutput}=require(root+'/audio-output'),{ChannelDiagnostics}=require(root+'/channel-diagnostics');
const {PcmMixer}=require(root+'/pcm-mixer'),{PulseRuntime,config}=require(root+'/pulse-runtime');
const {AudioHealth}=require('../apps/aurelm_speed_camera_warning/audio-health');
const flush=()=>new Promise(r=>setImmediate(r));
function overload(){
 const buf=Buffer.alloc(960);
 for(let i=0;i<480;i++)buf.writeInt16LE(i%2?-30000:30000,i*2);
 const mix=new PcmMixer(buf,{clean:true,pro:true,diagnostics:true});
 mix.enqueue(buf,100);mix.set({cameraId:'hot',volume:100,intervalMs:300},{});
 const out=mix.render(480);
 for(let i=0;i<480;i++)assert.equal(Math.abs(out.readInt16LE(i*2)),31456);
 const d=mix.signalStats();
 assert.equal(d.toneLimitedSamples,480);assert.equal(d.voiceCeilingSamples,0);
 assert.equal(d.limitedSamples,0);assert.equal(d.outputSaturatedSamples,0);
 mix.render(2600);assert.equal(mix.toneLimit,1);
 console.log('PASS 480 simultaneous peaks, voice preserved, no saturation, smooth recovery');
}
function fixture(pro,failure){
 let now=0,opened=false,fail=failure;
 const c={starts:0,closes:0,connects:0,releases:0,writes:0,drains:0,loads:0,unloads:0};
 const s={audioBackend:pro?'pulse-pro':'pulse-clean',audioOverlay:true};
 const opts={root,now:()=>now,sleep:async ms=>{now+=ms;},
  pulseRoute:{
   waitAvailable:async()=>{},
   connectAudio:async type=>{assert.equal(type,'converter');assert(!opened);opened=true;c.connects++;},
   release:async()=>{assert(opened);opened=false;c.releases++;}
  },
  makePulseRuntime(){
   // Stub only external processes. Exercise real attach/detach and the playback loop.
   const rt=new PulseRuntime({clean:true});let loaded=false,closed=false;
   rt.check=async()=>{};
   rt.boot=async(live,detached)=>{
    assert(live());assert.strictEqual(opened,!detached);c.starts++;
    if(fail==='boot'){fail=null;throw Error('boot failure');}
    rt.stats.stage=detached?'daemon-ready':'sink-ready';loaded=!detached;
   };
   rt.command=async(bin,args)=>{
    assert(opened&&!closed);assert.equal(bin,'pactl');
    if(args[1]==='load-module'){
     assert(!loaded);assert.equal(args[2],'module-alsa-sink');assert(args.includes('rate=24000'));
     if(fail==='load'){fail=null;throw Error('no module');}
     loaded=true;c.loads++;return '9\n';
    }
    if(args[1]==='unload-module'){
     assert(loaded&&rt.stats.drained);assert.equal(args[2],'9');
     if(fail==='unload'){fail=null;throw Error('detach failed');}
     loaded=false;c.unloads++;return '';
    }
    assert.equal(args[1],'list');
    return loaded?'0\tspeedcam_overlay\tmodule-alsa-sink.c\ts16le 1ch 24000Hz\tIDLE\n':'';
   };
   rt.child=(bin,args)=>{assert.equal(bin,'pacat');assert(loaded&&opened);assert(args.includes('--latency-msec=200'));return {};};
   rt.writeMix=async b=>{
    assert(loaded&&opened&&!closed);assert.equal(b.length,960);assert.equal(rt.streams.length,1);c.writes++;
    if(fail==='write'&&c.writes===4)throw Error('broken pipe');
   };
   rt.drain=async()=>{assert(loaded&&opened);rt.stats.drained=true;c.drains++;};
   rt.close=async()=>{if(!closed)c.closes++;closed=true;};
   return rt;
  }};
 const audio=s.mixer=new AudioOutput(s,opts);
 return {s,c,audio,async play(){
  const job=audio.speak('camera-500.m4a',40);
  await audio.running;const result=await job;
  assert(!opened);now+=2500;return result.ok;
 }};
}
async function separated(pro){
 const {c,audio,s,play}=fixture(pro);
 assert.equal(audio.prewarm(),pro);
 if(pro){
  assert(audio.prewarm());await audio.current.warmTask;
  assert.equal(c.starts,1);assert.equal(c.connects,0);assert.equal(c.loads,0);
 }
 for(let i=0;i<10;i++){
  assert(await play());assert.equal(c.drains,i+1);assert.equal(c.releases,i+1);
  assert.equal(s.pulseDiagnostics.backend,s.audioBackend);
  assert(s.pulseDiagnostics.accepted&&s.pulseDiagnostics.mixSignal.outputSaturatedSamples===0);
 }
 assert.equal(c.starts,pro?1:10);assert.equal(c.connects,10);assert.equal(c.releases,10);
 if(pro){
  const out=audio.current;
  assert.equal(out.warmStats.hits,10);assert.equal(out.warmStats.reuses,9);
  assert.equal(c.unloads,10);assert.equal(c.closes,0);
  assert.equal(out.idleTimer._idleTimeout,30000);
  out.idleTimer._onTimeout();await out.cool();
  assert.equal(out.warmStats.expired,1);assert.equal(c.closes,1);
 }
 await audio.close();assert.equal(c.starts,c.closes);
 console.log('PASS',s.audioBackend,'10 separated phrases',JSON.stringify(c));
}
async function failures(){
 for(const fail of ['boot','load','unload','write']){
  const {c,audio,s,play}=fixture(true,fail);
  assert.equal(await play(),fail!=='write');
  assert.equal(c.releases,1);assert.equal(c.connects,1);
  if(fail==='write'){assert.equal(c.writes,4);assert.equal(c.starts,1);assert(/broken pipe/.test(s.lastError));}
  else if(fail==='unload')assert(s.pulseDiagnostics.detachError);
  else{assert(s.pulseDiagnostics.fallback);assert.equal(c.starts,2);assert.equal(c.drains,1);}
  await audio.close();assert.equal(c.starts,c.closes);
 }
 const {audio,c}=fixture(true);audio.prewarm();await audio.close();
 assert.equal(c.starts,0);assert.equal(c.closes,1);assert.equal(c.connects,0);
 console.log('PASS fallback on startup and attach, detach fault, no replay after broken pipe, shutdown while preparing');
}
async function persist(){
 const {audio,s,c}=fixture(true),dir=fs.mkdtempSync(path.join(os.tmpdir(),'pro-')),file=path.join(dir,'route.json');
 try{
  const d=new ChannelDiagnostics(s,{file});
  const route={sourceID:1048,sinkID:1024,overlay:true,backend:'pulse-pro'};
  assert.throws(()=>d.save(route),/confirm/);
  d.last=Object.assign({at:Date.now(),generation:d.generation,kind:'both'},route);
  d.save(Object.assign({heard:true},route));
  const service={};new ChannelDiagnostics(service,{file});
  assert.equal(service.audioBackend,'pulse-pro');assert(service.audioOverlay);
  audio.prewarm();await audio.current.warmTask;
  const clean=Object.assign({},route,{backend:'pulse-clean'});
  d.last=Object.assign({at:Date.now(),generation:d.generation,kind:'both'},clean);
  await d.dispatch(Object.assign({action:'audio-save',heard:true},clean));
  assert.equal(s.audioBackend,'pulse-clean');assert.equal(c.closes,1);assert(!audio.prewarm());
 }finally{await audio.close();if(fs.existsSync(file))fs.unlinkSync(file);fs.rmdirSync(dir);}
 console.log('PASS service confirmation, persistence, release on switching to Clean');
}
function roadPrediction(){
 const {forecastLine}=require('../apps/aurelm_speed_camera_warning/road-line');
 const fix={timeMs:1,speedKmh:72},opts={distanceM:500,voiceEnabled:c=>c.voice,bannerEnabled:c=>c.banner};
 const cam={id:'quiet-screen',voice:true,banner:false,source:'local-user'};
 const visual={id:'visual',voice:false,banner:true,source:'local-user',limit:90};
 const preview={checkAudio:true},road={segments:[],hit:c=>({distanceM:c===cam?cam.d:450})};
 const simulate=()=>forecastLine(fix,road,null,[cam,visual],opts,{}, {preview:()=>true},preview);
 cam.d=701;assert.equal(simulate().target,'visual');assert(!preview.audio);
 cam.d=410;assert.equal(simulate().target,'visual');assert(preview.audio);assert.equal(preview.camera,visual);
 cam.voice=false;simulate();assert(!preview.audio);
 cam.voice=true;simulate();assert(preview.audio);simulate();assert.equal(preview.camera.id,visual.id);
 console.log('PASS warm horizon and voice-only forecasts without changing road or HUD targets');
}
function fullVolume(){
 for(const pro of [false,true]){
  let max=0,limited=0,saturated=0;
  for(const lang of ['','de-','en-'])for(let tone=1;tone<=8;tone++){
   const read=name=>fs.readFileSync(path.join(root,'pcm',name+'.pcm'));
   const m=new PcmMixer(read('beeper-choice-'+tone),{clean:true,pro,diagnostics:true,now:()=>0});
   m.set({cameraId:'max',volume:100,intervalMs:300},{});
   for(const name of ['camera-500','strelka'])m.enqueue(read(lang+name),100);
   for(let i=0;i<250;i++)m.render(480);
   const d=m.signalStats();
   assert.equal(d.outputSaturatedSamples,0);assert(d.outputPeak<=.96002);
   max=Math.max(max,d.outputPeak);limited+=d.toneLimitedSamples||0;saturated+=d.outputSaturatedSamples;
  }
  console.log('PASS',pro?'pro':'clean','100% volume, 8 tones x 3 languages, max',max,'saturated',saturated,'tone limited',limited);
 }
}
async function prediction(){
 let now=0,sent=0;
 const a=new AudioHealth({now:()=>now,net:{createConnection(){
  const socket=new EventEmitter();socket.destroy=()=>{};socket.write=data=>{
   assert.equal(JSON.parse(data).action,'pulse-pro-warm');sent++;socket.emit('data','{}');
  };setImmediate(()=>socket.emit('connect'));return socket;
 }}});
 a.state={ok:true,audioOverlay:true,audioBackend:'pulse-pro'};
 assert(!a.prewarm());a.state.pulseProProtocol=1;assert(a.prewarm());await flush();
 assert(!a.prewarm());now+=10000;assert(a.prewarm());await flush();assert.equal(sent,2);
 now+=30000;assert(!a.prewarm());a.close();
 const cfg=config('/run/test/native','/run/test/cookie',true);
 assert(!/alsa|set-default-sink/.test(cfg));assert(/auth-anonymous=0/.test(cfg));
 console.log('PASS private server without ALSA, prediction throttle, stale status and old service');
}
(async()=>{
 overload();fullVolume();roadPrediction();await prediction();await separated(false);await separated(true);await failures();await persist();
})().catch(e=>{console.error(e);process.exitCode=1;});
