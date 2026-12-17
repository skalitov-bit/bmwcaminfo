'use strict';
// node tests/voice-driving-language.test.js [app JS directory] [voice service files] [optional output PCM]
const assert=require('assert'),path=require('path'),fs=require('fs'),vm=require('vm');
const {EventEmitter}=require('events');
const app=path.resolve(process.argv[2]||path.join(__dirname,'../apps/aurelm_speed_camera_warning'));
const root=path.resolve(process.argv[3]||path.join(__dirname,'../native/bmwcaminfo-voice'));
const i18n=require(app+'/i18n'),{LanguagePanel}=require(app+'/language-panel');
const {NotificationSession}=require(app+'/notification-session');
const {AudioOutput}=require(root+'/audio-output');
const noop=async()=>{},tick=()=>new Promise(resolve=>setImmediate(resolve));

async function run(clean){
 const requests=[],played=[],frames=[],owner={};
 let accept,clock=10000,connections=0,keepAlive=true,beep=false,signal=0;
 const options={root,now:()=>clock,
  sleep:async ms=>{clock+=ms;if(keepAlive)pulse.beep.set(beat,owner);await tick();},
  pulseRoute:{profile:{sourceID:1048,sinkID:1024},waitAvailable:noop,connectAudio:noop,release:noop},
  makePulseRuntime:()=>({stats:{},check:noop,start:async()=>{connections++;},drain:noop,close:noop,
   writeMix:async data=>{
    assert(clean);
    const stats=pulse.voice.signalStats();
    if(stats.voicePeak>0&&data.some(x=>x))signal++;
    if(stats.beeperPeak>0)beep=true;
   },
   writePair:async(v,b)=>{assert(!clean);if(v.some(x=>x))signal++;if(b.some(x=>x))beep=true;
    if(process.argv[4])frames.push(Buffer.from(v));}})};
 // Exercise the packaged request dispatcher and VoiceService.play. Do not start
 // recovery, access the car's IPC socket or connect to its audio devices.
 const server=new EventEmitter();server.listen=()=>{};
 const ctx={require:n=>{
  if(n==='net')return {createServer:fn=>{accept=fn;return server;}};
  if(n==='fs')return {existsSync:()=>false,unlinkSync(){}};
  if(n==='./audio-output')return {AudioOutput:class extends AudioOutput{constructor(s){super(s,options);}}};
  if(n==='./channel-diagnostics')return {ChannelDiagnostics:class{constructor(){this.duck={};this.reportShare={initialize:noop};}}};
  if(n==='./music-ducker')return {MusicDucker:class{startRecovery(){}withVoice(p,play){return play();}}};
  return require(n.startsWith('.')?path.resolve(root,n):n);
 },console,Buffer,process:{on(){}},setTimeout,clearTimeout};
 vm.runInNewContext(fs.readFileSync(root+'/voice.js','utf8'),ctx);
 // Exercise both fresh installation and the original saved dual-stream route.
 assert.equal(ctx.voice.audioBackend,'pulse-clean');
 if(!clean)ctx.voice.audioBackend='pulse';
 const pulse=ctx.voice.mixer.current,enqueue=pulse.voice.enqueue.bind(pulse.voice);
 pulse.voice.enqueue=(pcm,v,p)=>{played.push(pcm);return enqueue(pcm,v,p);};
 function createConnection(){
  const client=new EventEmitter(),peer=new EventEmitter();
  peer.setEncoding=client.setEncoding=()=>{};
  client.write=s=>{requests.push(JSON.parse(s));peer.emit('data',s);};
  peer.write=s=>client.emit('data',s);
  client.destroy=()=>peer.emit('close');
  accept(peer);process.nextTick(()=>client.emit('connect'));return client;
 }
 const mod={exports:{}};
 vm.runInNewContext(fs.readFileSync(app+'/voice-alert.js','utf8'),{module:mod,setTimeout,clearTimeout,
  require:n=>n==='net'?{createConnection}:require(path.resolve(app,n))});
 const voice=new mod.exports.CameraVoiceAlerts({getVolume:()=>40});
 const panel=new LanguagePanel(lang=>{i18n.setLanguage(lang);voice.cancel();});
 let now=Date.now(),count=0;
 const session=new NotificationSession(voice,()=>({voice:'speeding',repeat200:true,distanceM:0}),()=>now);
 const beat={cameraId:'trip',intervalMs:600,volume:40};
 async function update(camera,d){
  now+=1000;
  const fix={lat:camera.lat-d/111320,lon:37,speedKmh:81,headingDeg:0,accuracyM:5,timeMs:now};
  session.update(d>0?{[camera.id]:{camera,distanceM:d,phase:'point',speeding:true,speedKmh:81}}:{},fix,0);
  await voice.queue;await tick();assert(!voice.lastError,voice.lastError);
 }
 function verify(lang,name,prior){
  const file=(lang==='ru'?'':lang+'-')+name;
  assert.equal(requests.length,++count,file);
  const r=requests[count-1];
  assert.equal(r.action,'play-v3');assert.equal(r.file,file+'.m4a');assert.equal(r.language,lang);
  assert.equal(played.length,count);assert(played[count-1].equals(fs.readFileSync(root+'/pcm/'+file+'.pcm')),file);
  assert(signal>prior,'silent '+file);
 }
 try{
  panel.tap(420,265,false);
  ctx.voice.mixer.set(beat,owner);
  const route=[['ru','Стрелка','strelka'],['de','','camera-500'],['de','Стрелка','strelka'],
   ['de','Автодория','avtodoria'],['en','Стрелка','strelka'],['ru','Стрелка','strelka']];
  for(let i=0;i<route.length;i++){
   const [lang,model,asset]=route[i];
   if(i===4)panel.tap(800,265,false);
   if(i===5)panel.tap(420,265,false);
   const camera={id:'trip-'+i,lat:55+i*.01,lon:37,limit:60,source:'MapCam.info',mapcamDirectionType:0,
    mapcamWarningDistanceM:500,mapcamAngleDeg:60,camera_model:model};
   let prior=signal;
   await update(camera,500);verify(lang,asset,prior);
   if(i===0)panel.tap(1150,265,false);
   for(let d=480;d>200;d-=20)await update(camera,d);
   prior=signal;await update(camera,200);verify(i===0?'de':lang,asset.replace(/-500$/,'')+'-200',prior);
   await update(camera,-150);
  }
  assert(beep);assert.equal(connections,1);assert(!ctx.voice.fileFallback);
  if(!clean&&process.argv[4])fs.writeFileSync(process.argv[4],Buffer.concat(frames));
  console.log('PASS '+ctx.voice.audioBackend+' + Overlay session, beeper active, simulated IPC and audio devices:',requests.map(r=>r.file).join(', '));
 }finally{
  keepAlive=false;ctx.voice.mixer.clear(owner);await ctx.voice.mixer.close();
 }
}
run(false).then(()=>run(true)).catch(e=>{console.error(e);process.exitCode=1;});
