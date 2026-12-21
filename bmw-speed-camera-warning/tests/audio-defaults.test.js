'use strict';
const assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path'),vm=require('vm');
const native=path.resolve(__dirname,'../native/bmwcaminfo-voice');
const {ChannelDiagnostics}=require(native+'/channel-diagnostics');
const {AudioOutput}=require(native+'/audio-output');
const app=require('../apps/aurelm_speed_camera_warning/app.json');
const source=fs.readFileSync(native+'/voice.js','utf8');
function startup(){
 const ctx={require:n=>n.startsWith('./')?require(path.join(native,n)):require(n),console};
 vm.createContext(ctx);vm.runInContext(source.slice(0,source.indexOf('var beeper =')),ctx);return ctx.voice;
}
async function run(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'speedcam-defaults-')),file=path.join(dir,'route.json');
 try{
  const opts={file,mixerFile:path.join(dir,'mix.json'),beeperFile:path.join(dir,'tone.json'),root:native};
  const fresh=startup(),d=new ChannelDiagnostics(fresh,opts);
  assert.equal(fresh.beeperSound,'4');assert.equal(fresh.audioMix.duck,100);assert.equal(fresh.audioMix.musicDuck,false);
  const current=await d.handle({action:'audio-current'});
  assert.equal(current.active.backend,'pulse-clean');assert.equal(current.active.overlay,true);assert(!current.saved);assert(!fresh.fileFallback);
  const mixer=new AudioOutput(fresh,{root:native});assert.strictEqual(mixer.current,mixer.pulseClean);
  assert.strictEqual(mixer.current.beep,mixer.current.voice);
  const core=mixer.current.beep;
  core.set({cameraId:'test',intervalMs:600,volume:100},{});
  core.enqueue(Buffer.alloc(48000),100,{live:()=>true});core.render(4800);
  assert(core.speech&&core.tails.length);assert.equal(core.gain,1);
  assert(core.tails[0].pulse.equals(fs.readFileSync(native+'/pcm/beeper-choice-4.pcm')));
  await mixer.close();
  d.beeperSounds.save('1');d.mix.save({voice:80,beeper:60,duck:25,musicDuck:false});
  for(const route of [{backend:'pulse',overlay:true},{backend:'file',overlay:true},{backend:'alsa',overlay:false},{backend:'converter',overlay:true}]){
   const saved=Object.assign({sinkID:2049,sourceID:2048},route);fs.writeFileSync(file,JSON.stringify(saved));
   const s=startup(),restored=new ChannelDiagnostics(s,opts);assert.equal(s.beeperSound,'1');assert.equal(s.audioMix.duck,25);assert.equal(s.audioMix.musicDuck,false);const r=await restored.handle({action:'audio-current'});
   assert.equal(r.active.backend,route.backend);assert.equal(r.active.overlay,route.overlay);assert.equal(s.fileFallback,route.backend==='file');
   assert.equal(fs.readFileSync(file,'utf8'),JSON.stringify(saved),'Default never overwrites a saved route');
  }
  // The actual packaged settings loader: defaults first, saved choices second.
  const kit=fs.readFileSync(path.resolve(process.argv[2]),'utf8');
  const definition=kit.match(/class Settings[\s\S]*?\n}\n/)[0];
  const Settings=new Function('fs','path','DATA_DIR','log',definition+'\nreturn Settings;')(fs,path,dir,{warn(){}});
  let settings=new Settings(app.settings);assert.equal(settings.get('kombi_target'),'slot105');assert.equal(settings.get('mapcam_repeat200'),'off');assert.equal(settings.get('audio_force_notifications'),'off');assert.equal(settings.get('notification_volume'),'40');
  fs.writeFileSync(path.join(dir,'settings.json'),JSON.stringify({audio_force_notifications:'on',notification_volume:'80',kombi_target:'slot103',mapcam_repeat200:'on',kombi_positions:{slot105:{x:12,y:34}}}));
  settings=new Settings(app.settings);assert.equal(settings.get('kombi_target'),'slot103');assert.equal(settings.get('mapcam_repeat200'),'on');assert.deepStrictEqual(settings.get('kombi_positions').slot105,{x:12,y:34});assert.equal(settings.get('audio_force_notifications'),'on','Explicit engineering preference is retained');assert.equal(settings.get('notification_volume'),'80','Saved volume is retained');
  console.log('PASS actual startup defaults: Pulse Clean + Overlay, tone 4, no beeper ducking, 105, no repeat, saved routes retained, force-audio default off, volume level 2, saved preferences retained');
 }finally{for(const name of fs.readdirSync(dir))fs.unlinkSync(path.join(dir,name));fs.rmdirSync(dir);}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
