'use strict';
const assert=require('assert'),path=require('path'),fs=require('fs'),os=require('os');
const root=path.resolve(process.argv[2]||path.join(__dirname,'../native/bmwcaminfo-voice'));
const {ChannelDiagnostics}=require(root+'/channel-diagnostics');
const {AudioOutput}=require(root+'/audio-output');
const {PulseRuntime}=require(root+'/pulse-runtime');
const {RATE}=require(root+'/pcm-mixer');
const outputDir=process.argv[3];
const noop=async()=>{};
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'speedcam-wav-'));
function fixture(){
 const f={time:0,writes:[],wav:[],alive:true,disconnected:0,closed:0,tracks:[],released:0};
 const routes=[{mainConnectionID:1,sourceID:266,sinkID:1024,connectionState:2}];
 const s=f.service={fileFallback:false,audioBackend:'pulse',audioOverlay:true,init:noop,
  createOverlayPlayer:async()=>({shutdown:noop,callMethod:async(method,args)=>{
   assert.equal(method,'playFile');
   if(args.path!=='test-live.wav')f.file=fs.readFileSync(args.path);
   if(f.reject)return {EntError:'FAILED'};
   if(f.late)return new Promise(resolve=>{f.ready=resolve;});
   return {EntError:'OK'};
  }}),cc:{callMethod:async(method,args)=>{
   if(method==='getListMainSources')return {listMainSources:[{sourceID:266,name:'CarPlayMedia'},{sourceID:1048,name:'OAPGenericOverlay',availability:{availability:1}}]};
   if(method==='getListMainSinks')return {listMainSinks:[{sinkID:1024,name:'MediaSink_Front'}]};
   if(method==='getListMainConnections')return {listConnections:routes.filter(r=>!f.drop||r.sourceID!==266)};
   if(method==='connect'){assert.deepStrictEqual(args,{sourceID:1048,sinkID:1024});routes.push({mainConnectionID:2,sourceID:1048,sinkID:1024,connectionState:2});return {amError:0,mainConnectionID:2};}
   if(method==='disconnect'){assert.equal(args.mainConnectionID,2);routes.pop();f.disconnected++;return {amError:0};}
   throw Error(method);
  }}};
 const o=f.options={root,trialDir:dir,file:path.join(dir,'route.json'),now:()=>f.time,sleep:async ms=>{f.time+=ms;await new Promise(r=>setImmediate(r));},
  makeWavSink:()=>({open:async header=>{f.wav=[header];return 'test-live.wav';},write:async data=>{
   if(f.fail)throw Error('BMW decoder did not consume PCM stream');
   assert.equal(data.length,3840);f.wav.push(data);
   if(f.wav.length===6){if(f.ready)f.ready({EntError:'OK'});if(f.stop)f.alive=false;if(f.lose)f.drop=true;}
  },close:()=>f.closed++}),
  pulseRoute:{profile:{sourceID:1048,sinkID:1024},waitAvailable:noop,connectAudio:noop,release:async()=>{f.released++;}},
  makePulseRuntime:()=>({stats:{streams:1},check:noop,start:noop,drain:noop,close:noop,
   writeMix:async data=>{assert.equal(data.length,960);f.writes.push(data);if(f.bad)throw Error('Disconnected');}}),
  alsa:{checkConverterStream:noop,stop(){}},platform:'linux',arch:'x64',
  pulseExec(bin,args,opts,cb){cb(null,path.basename(bin)+' 5.0','');}
 };
 f.d=new ChannelDiagnostics(s,o);
 f.test=(backend,language)=>f.d.handle({action:'audio-overlay-test',backend,language,kind:'both'},()=>f.alive);
 f.save=backend=>f.d.save({backend,overlay:true,heard:true,sinkID:1024,sourceID:1048});
 return f;
}
function validate(buf){
 assert.equal(buf.toString('ascii',0,4),'RIFF');assert.equal(buf.readUInt32LE(4),buf.length-8);
 assert.equal(buf.toString('ascii',8,12),'WAVE');assert.equal(buf.readUInt16LE(20),1);
 assert.equal(buf.readUInt16LE(22),2);assert.equal(buf.readUInt32LE(24),48000);
 assert.equal(buf.readUInt16LE(34),16);assert.equal(buf.readUInt32LE(40),buf.length-44);
 let peak=0;for(let i=44;i<buf.length;i+=4){assert.equal(buf.readInt16LE(i),buf.readInt16LE(i+2));peak=Math.max(peak,Math.abs(buf.readInt16LE(i)));}
 assert(peak>100&&peak<32767);
}
async function verifySavedWav(id){
 const live=id==='wav48-live',source=fixture(),file=source.options.file;
 assert.throws(()=>source.save(id),/combined/);
 await source.d.handle({action:'audio-overlay-scan',backend:id},()=>true);
 await source.test(id,'ru');
 assert.throws(()=>source.save(live?'wav48-file':'wav48-live'),/combined/);
 const req={backend:id,action:'audio-save',sourceID:1048,sinkID:1024,overlay:true,heard:true};
 assert.throws(()=>source.d.save(Object.assign({},req,{overlay:false})),/Overlay/);
 assert.throws(()=>source.d.save(Object.assign({},req,{heard:false})),/combined/);
 assert.throws(()=>source.d.save(Object.assign({},req,{sinkID:4096})),/combined/);
 const saved=await source.d.handle(req,()=>true);
 assert.equal(saved.saved.continuousBeeper,live);
 const disk=fs.readFileSync(file,'utf8');
 assert.equal(JSON.parse(disk).backend,id);
 const f=fixture(),s=f.service;
 assert(s.audioOverlay&&!s.fileFallback&&s.audioBackend===id);
 const status=await f.d.handle({action:'audio-current'});
 assert.equal(status.active.backend,id);assert.equal(status.saved.backend,id);
 let recording,duck=0;
 f.options.read=n=>{if(!n.startsWith('beeper-'))recording=n;return fs.readFileSync(path.join(root,'pcm',n));};
 s.musicDucker={withVoice:async(permit,run)=>{duck++;return run();}};
 const out=s.mixer=new AudioOutput(s,f.options),route=out.current;
 assert.equal(route.backend,id);
 // Speech without an overspeed condition must have no synthetic beeps.
 const silent=await out.speak('en-camera-500.m4a',40,{live:()=>false});
 assert(silent.skipped);
 if(out.running)await out.running;
 assert(!f.file&&!f.wav.length);
 const result=await out.speak('de-strelka.m4a',40,{live:()=>true});
 assert(result.ok,result.error);
 if(out.running)await out.running;
 assert.equal(recording,'de-strelka.pcm');
 assert(s.wavDiagnostics.signal.voicePeak>0&&!s.wavDiagnostics.signal.beeperPeak);
 if(live){assert(f.wav.length>50);assert.equal(f.wav[0].readUInt32LE(24),48000);}
 else validate(f.file);
 const core=route.core,owner={},beats=[],oldGet=core.getPulse,start=core.clock;
 core.getPulse=()=>{beats.push((core.clock-start)*1000/RATE);return oldGet();};
 const update=intervalMs=>out.set({intervalMs,volume:40,cameraId:'speed-camera'},owner);
 update(600);
 const spoken=out.speak('strelka.m4a',40,{live:()=>true});
 const begin=f.time;
 for(let i=0;i<500&&f.time-begin<2900;i++){
  const t=f.time-begin;
  update(t<600?600:t<1000?400:300);
  await new Promise(r=>setImmediate(r));
 }
 out.clear(owner);
 assert((await spoken).ok);
 if(out.running)await out.running;
 assert.strictEqual(recording,'strelka.pcm');
 assert(duck>=2&&s.wavDiagnostics.signal.beeperPeak>0&&s.wavDiagnostics.signal.voicePeak>0);
 assert(!s.wavDiagnostics.signal.outputSaturatedSamples);
 if(live)assert.deepStrictEqual(beats.slice(0,6),[0,600,1000,1300,1600,1900]);
 else {assert.deepStrictEqual(beats.slice(0,5),[0,600,1200,1800,2400]);assert(beats.includes(2700));}
 assert.equal(f.disconnected,2);assert.equal(f.closed,live?2:0);
 update(300);
 for(let i=0;i<40&&f.time-begin<4200;i++)await new Promise(r=>setImmediate(r));
 out.clear(owner);if(out.running)await out.running;
 assert(s.wavDiagnostics.signal.beeperPeak>0&&!s.wavDiagnostics.signal.voicePeak);
 assert(!out.running);
 if(live)f.fail=true;else f.reject=true;
 const failed=await out.speak('strelka.m4a',40,{live:()=>true});assert(!failed.ok&&failed.error);
 if(out.running)await out.running;
 assert(!s.fileFallback&&s.audioBackend===id);
 assert.equal(f.disconnected,4);assert(!route.service.busy);
 await out.close();
 assert.equal(fs.readFileSync(file,'utf8'),disk);
 fs.unlinkSync(file);assert(!fs.readdirSync(dir).length);
 console.log('PASS '+id+' saved, restored, real speech, beeper only, overlap, disconnect and cleanup.');
}
async function run(){
 const f=fixture();
 for(const lang of ['ru','en','de']){
  for(const id of ['wav48-file','wav48-live']){
   f.late=id==='wav48-live';
   const scan=await f.d.handle({action:'audio-overlay-scan',backend:id},()=>true);
   assert(scan.overlaySaveSupported);
   const result=await f.test(id,lang);assert(result.overlaySaveSupported);
   const stream=result.overlay.stream;
   assert.equal(stream.voice,(lang==='ru'?'':lang+'-')+'camera-500.pcm');
   assert.deepStrictEqual(stream.intervals,[600,400,300]);assert(stream.playerAccepted);
   assert(stream.signal.voicePeak>0&&stream.signal.beeperPeak>0&&!stream.signal.outputSaturatedSamples);
   assert.equal(f.d.last.backend,id);
   assert.equal(f.service.audioBackend,'pulse');assert(!fs.readdirSync(dir).length);
  }
  validate(f.file);assert.equal(f.wav[0].readUInt32LE(40),0x7ffff000);assert(f.file.slice(44).equals(Buffer.concat(f.wav).slice(44)),'WAV FILE and LIVE must contain identical audio');
  if(outputDir)fs.writeFileSync(path.join(outputDir,lang+'-wav48.wav'),f.file);
 }
 assert.equal(f.closed,3);assert.equal(f.disconnected,6);
 for(const fault of ['fail','reject','stop','lose']){
  const g=fixture();g[fault]=true;
  let error;try{await g.test('wav48-live','ru');}catch(e){error=e;}
  assert(error,fault);assert.equal(g.closed,1);assert.equal(g.disconnected,1);assert(!g.d.busy&&!g.d.last);
 }
 const rejected=fixture();rejected.reject=true;
 let failed=false;try{await rejected.test('wav48-file','ru');}catch(e){failed=true;}
 assert(failed&&!fs.readdirSync(dir).length);
 await verifySavedWav('wav48-file');await verifySavedWav('wav48-live');
 const g=fixture(),id='pulse-clean';
 const scan=await g.d.handle({action:'audio-overlay-scan',backend:id},()=>true);
 assert.equal(scan.pulse.streams,1);assert(scan.overlaySaveSupported);
 const clean=await g.test(id,'de');
 const stream=clean.overlay.stream;
 assert.equal(stream.backend,id);assert.deepStrictEqual(stream.intervals,[600,400,300]);
 assert(stream.mixSignal.voicePeak>0&&stream.mixSignal.beeperPeak>0&&!stream.mixSignal.outputSaturatedSamples);
 assert(g.writes.length>100&&g.released===1);
 assert.throws(()=>g.save('pulse'),/combined/);assert.equal(g.service.audioBackend,'pulse');
 assert(g.save(id).saved.continuousBeeper);
 const reboot=fixture();assert.equal(reboot.service.audioBackend,id);assert(reboot.service.audioOverlay);
 const out=new AudioOutput(reboot.service,reboot.options),owner={};
 const beats=[];
 const core=out.current.voice,get=core.getPulse;
 core.getPulse=()=>{beats.push(core.clock*1000/RATE);return get();};
 out.set({cameraId:'x',intervalMs:600,volume:40},owner);
 const spoken=out.speak('strelka.m4a',40,{live:()=>true});
 for(let i=0;i<200&&core.clock<RATE*2;i++){
  const t=core.clock*1000/RATE;
  out.set({cameraId:'x',intervalMs:t<600?600:t<1000?400:300,volume:40},owner);
  await new Promise(r=>setImmediate(r));
 }
 out.clear(owner);assert((await spoken).ok);await out.releaseIdle();await out.close();
 assert.deepStrictEqual(beats.slice(0,6),[0,600,1000,1300,1600,1900]);
 const error=fixture();error.bad=true;
 let saw=false;try{await error.test(id,'en');}catch(e){saw=true;}assert(saw&&error.released===1&&!error.d.last);
 const one=new PulseRuntime({clean:true}),two=new PulseRuntime({});
 assert.equal(one.stats.streams,1);assert.equal(two.stats.streams,2);
 console.log('PASS WAV48 FILE/LIVE (RU EN DE) sample equality, rejection, cancellation, CarPlay and cleanup; Pulse Clean single stream, explicit save/restart, live beep timestamps '+beats.join(','));
}
run().catch(e=>{console.error(e);process.exitCode=1;}).then(()=>{
 const file=path.join(dir,'route.json');if(fs.existsSync(file))fs.unlinkSync(file);fs.rmdirSync(dir);
});
