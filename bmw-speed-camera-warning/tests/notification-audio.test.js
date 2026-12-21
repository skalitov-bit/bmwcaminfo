'use strict';
const assert=require('assert'),vm=require('vm'),fs=require('fs'),os=require('os'),path=require('path');
const js=path.resolve(process.argv[2]);
const {muteReason,playsAudio}=require(js+'/notification-audio');
const {AudioDiagnostics}=require(js+'/audio-diagnostics');
const {NotificationSession}=require(js+'/notification-session');
const {SettingsPanel}=require(js+'/settings-panel');
const i18n=require(js+'/i18n');
const spec=require(js+'/kit/app-spec.json'),key='notification_sound';
const source=n=>fs.readFileSync(path.join(js,n+'.js'),'utf8');
const main=source('speedcam-main');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'speedcam-sound-'));
const Settings=vm.runInNewContext(source('kit/mgu').match(/class Settings \{[\s\S]*?\n\}/)[0]+'; Settings',{fs,path,DATA_DIR:dir});
const rows=vm.runInNewContext(main.match(/const warningRows=\[[\s\S]*?\n \];/)[0]+'warningRows',{VOLUME_LEVELS:['20','40','60','80','100']});
const noop=()=>{},cv=new (require(js+'/kit/record').Recorder)(1600,520);
async function run(){
 const settings=new Settings(spec.settings);
 const get=k=>settings.get(k),reason=()=>muteReason(get);
 assert.equal(get(key),'on');
 settings.set('mapcam_voice','always');settings.set('notification_beeper','always');
 settings.set('audio_force_notifications','on');settings.set('notification_volume','80');
 const before=JSON.stringify(settings.values);
 for(const lang of ['ru','en','de'])for(const expanded of [true,false]){
  i18n.setLanguage(lang);
  for(const page of ['home','sound']){
   const panel=new SettingsPanel(),targets={},texts=[];panel.page=page;
   const draw=()=>panel.draw(cv,{expanded,colors:{},text:(c,t)=>texts.push(i18n.t(t)),heading:noop,drawSelection:noop},
    (c,x,y,w,h,run,id)=>{targets[id]={x,y,w,h,run};},
    {index:r=>Math.max(0,r.values.indexOf(get(r.key))),get,rows,display:'both',health:['',''],muteReason:reason()},
    {active:p=>p===page,set:(k,i)=>settings.set(k,rows.find(r=>r.key===k).values[i])});
   draw();
   assert(texts.includes({ru:'Звуковые уведомления',en:'Sound alerts',de:'Akustische Warnungen'}[lang]));
   const id='warning-setting-'+key,b=targets[id];
   panel.tap(b.x+b.w/2,b.y+b.h/2);
   assert.equal(new Settings(spec.settings).get(key),'off');assert(reason());
   draw();targets[id].run();assert.equal(JSON.stringify(settings.values),before);
  }
 }
 const policy=vm.runInNewContext(main.slice(main.indexOf(' const forceAudioEnabled='),main.indexOf(' const mapcamWarnings='))+'mapcamOptions',
   {settings,muteReason:reason,bannerEnabled:()=>true,voiceEnabled:()=>true});
 let calls=0;
 const session=new NotificationSession({cameraResult:()=>{calls++;return Promise.resolve({ok:true});}},policy,()=>1000);
 const camera={id:'a',lat:55.001,lon:37,limit:60,mapcamTypeCode:1};
 const state={camera,distanceM:120,phase:'point',speeding:true};
 const update=()=>session.update({a:state},{lat:55,lon:37,speedKmh:90,timeMs:1000,accuracyM:5},0,[]);
 settings.set(key,'off');update();assert.equal(session.visualCurrent,state);assert.equal(calls,0);
 assert(!policy().forceAudio);
 const diag=new AudioDiagnostics(noop,{muteReason:reason,net:{createConnection(){throw Error('unexpected service request');}}});
 for(const action of ['audio-test','audio-overlay-test','audio-overlay-converter-test','audio-carplay-duck-test','audio-file-probe','audio-mixer-listen','beeper-sounds-listen']){
  let blocked=false;
  try{await diag.request({action});}catch(e){blocked=e.message===reason();}
  assert(blocked,action);
 }
 for(const action of ['audio-mixer-save','audio-mixer-get','audio-report-share-start','audio-stop','audio-carplay-duck-recover'])assert(!playsAudio(action));
 settings.set('mapcam_voice','off');settings.set('notification_beeper','off');settings.set(key,'on');
 update();assert(reason());assert(!policy().forceAudio);assert.equal(calls,0);assert.equal(session.visualCurrent,state);
 settings.set('audio_force_notifications','off');settings.set('notification_beeper','auto');
 assert(!reason());update();assert.equal(calls,0);
 assert(muteReason(get,{voice:0,beeper:0}));assert(!muteReason(get,{voice:0,beeper:20}));
 settings.set('notification_beeper','off');settings.set('mapcam_voice','always');
 assert(!reason());update();assert.equal(calls,1);
 console.log('PASS sound switch in both menus, persistence, languages, forced and automatic mute, diagnostics and visual-only warnings');
}
run().catch(e=>{console.error(e);process.exitCode=1;}).then(()=>{
 const file=path.join(dir,'settings.json');if(fs.existsSync(file))fs.unlinkSync(file);fs.rmdirSync(dir);
});
