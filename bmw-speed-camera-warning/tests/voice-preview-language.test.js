'use strict';
const assert=require('assert'),path=require('path'),fs=require('fs');
const app=path.resolve(process.argv[2]||path.join(__dirname,'../apps/aurelm_speed_camera_warning'));
const root=path.resolve(process.argv[3]||path.join(__dirname,'../native/bmwcaminfo-voice'));
const i18n=require(app+'/i18n');
const {CameraVoiceAlerts}=require(app+'/voice-alert');
const {ChannelDiagnostics}=require(root+'/channel-diagnostics');
const {DEFAULTS}=require(root+'/mixer-settings');
const {AudioDiagnostics}=require(app+'/audio-diagnostics');
const net=require('net'),{EventEmitter}=require('events');
function transport(answer){
 return ()=>{
  const socket=new EventEmitter();
  socket.setEncoding=socket.destroy=()=>{};
  socket.write=line=>Promise.resolve().then(()=>answer(JSON.parse(line))).then(
   response=>socket.emit('data',JSON.stringify(response)+'\n'),
   error=>socket.emit('data',JSON.stringify({ok:false,error:String(error)})+'\n'));
  process.nextTick(()=>socket.emit('connect'));
  return socket;
 };
}
const live=()=>true,noop=async()=>{};
async function check(language,prefix){
 const reads=[],played=[];
 let voice=false,beep=false,clock=10000;
 const service={fileFallback:false,audioBackend:'pulse',audioOverlay:true,init:noop,connectAudio:noop,release:noop,
  mp:{callMethod:async(method,args)=>{assert.equal(method,'playFile');assert(fs.existsSync(args.path),args.path);played.push(path.basename(args.path));return {EntError:'OK'};}}};
 const options={root,read:name=>{reads.push(name);return fs.readFileSync(path.join(root,'pcm',name));},
  now:()=>clock,sleep:async ms=>{clock+=ms;await new Promise(r=>setImmediate(r));},
  pulseRoute:{profile:{sourceID:1048,sinkID:1024},waitAvailable:noop,connectAudio:noop,release:noop},
  makePulseRuntime:()=>({stats:{},check:noop,start:noop,drain:noop,close:noop,
   writePair:async(v,b)=>{voice=voice||v.some(x=>x);beep=beep||b.some(x=>x);}})};
 const d=new ChannelDiagnostics(service,options);
 i18n.setLanguage(language);
 const ui=new AudioDiagnostics(()=>{},{net:{createConnection:transport(request=>{
  assert.equal(request.language,language);
  return d.handle(request,live);
 })}});
 for(const req of [{action:'audio-overlay-test',backend:'pulse',kind:'both'},{action:'audio-mixer-listen',values:DEFAULTS,volume:40}]){
  reads.length=0;voice=beep=false;
  const result=await ui.request(req);
  assert(result.ok,JSON.stringify(result));assert(voice&&beep,language+' '+req.action);
  assert.deepStrictEqual(reads.filter(n=>n.includes('camera-500')),[prefix+'camera-500.pcm']);
 }
 d.candidate=()=>{};
 for(const kind of ['voice','both','beeper']){
  assert((await ui.request({action:'audio-test',backend:'file',sinkID:1024,kind})).ok);
 }
 assert.deepStrictEqual(played,[prefix?prefix+'camera-500.m4a':'voice.m4a',prefix+'both.m4a','beeper.m4a']);
}
(async()=>{
 const sent=[],v=new CameraVoiceAlerts({});
 const connect=net.createConnection;
 net.createConnection=transport(r=>{assert.equal(r.action,'play-v3');sent.push([r.file,r.language]);return {ok:true};});
 try{
 i18n.setLanguage('de');const a=v.test();
 i18n.setLanguage('en');const b=v.test();
 i18n.setLanguage('ru');assert(await a&&await b&&await v.test());
 }finally{net.createConnection=connect;}
 assert.deepStrictEqual(sent,[['de-camera-500.m4a','de'],['en-camera-500.m4a','en'],['camera-500.m4a','ru']]);
 for(const lang of ['de','en','ru'])await check(lang,lang==='ru'?'':lang+'-');
 console.log('PASS DE/EN/RU queued diagnostic voice, PulseAudio + Overlay, mixer, M4A and beeper');
})().catch(e=>{console.error(e);process.exitCode=1;});
