'use strict';
const assert=require('assert'),root='../apps/aurelm_speed_camera_warning/';
const {AudioDiagnostics}=require(root+'audio-diagnostics'),i18n=require(root+'i18n');
const modes=['file','pulse','pulse-clean','pulse-pro'];
const removed=['wav48-file','wav48-live'];
async function check(lang,expanded,backend){
 i18n.setLanguage(lang);
 const ui=new AudioDiagnostics(()=>{},{back(){},setForceAudio(){}}),calls=[];
 ui.request=async r=>{
  calls.push(r.action);
  switch(r.action){
   case 'audio-current':return {saved:{backend,overlay:true}};
   case 'audio-mixer-get':return {backend,mixerProtocol:1,values:{voice:40,beeper:40,duck:100}};
   case 'audio-file-history':return {fileProbeProtocol:1,probes:{history:[{test:'wav48-temp',hearing:'silent'}]}};
   case 'audio-file-probe':return {fileProbeProtocol:1,record:{test:r.test,playerAccepted:true,id:'test'}};
   case 'audio-overlay-scan':return {backend:r.backend,overlayProtocol:2,pulseProtocol:1,pulseProProtocol:1,overlaySaveSupported:true,carplayConnected:true};
   case 'audio-overlay-test':return {overlayProtocol:2,overlaySaveSupported:true,overlay:{backend:r.backend,accepted:true,kind:'both',sourceID:1048,sinkID:1024}};
   case 'audio-save':return {saved:r};
   default:throw Error(r.action);
  }
 };
 function draw(){
  const keys={},labels=[],selected=[];
  ui.draw({fillRect(){},strokeRoundRect(){},line(){}},{expanded,colors:{},heading(c,t){labels.push(t);},
   text(c,t){labels.push(i18n.t(t));},drawSelection(c,x){selected.push(x);}},
   (cv,x,y,w,h,run,key)=>{
    assert(x>=0&&y>=0&&x+w<=1600&&y+h<=520,key);
    for(const k in keys){
     const a=keys[k];assert(x>=a.x+a.w||x+w<=a.x||y>=a.y+a.h||y+h<=a.y,key+' overlaps '+k);
    }
    keys[key]={x,y,w,h,run};
   });
  assert(!/wav/i.test(labels.concat(Object.keys(keys)).join(' ')));
  return {keys,selected};
 }
 await ui.loadSaved();
 const menu=draw();
 assert.deepStrictEqual(menu.selected,modes.includes(backend)?[menu.keys['audio-'+backend].x]:[]);
 for(const id of removed)await ui.testMode(id);
 assert(!ui.confirmable);assert.deepStrictEqual(calls,['audio-current']);
 for(const id of modes){
  const b=menu.keys['audio-'+id];assert(b&&b.h>=150);
  ui.tap(b.x+b.w/2,b.y+b.h/2);await new Promise(r=>setImmediate(r));
  assert.strictEqual(ui.backend,id);assert(ui.confirmable&&ui.overlay);draw();
 }
 assert(!calls.includes('audio-save'));
 ui.askSave();await ui.saveMode();assert.equal(calls[calls.length-1],'audio-save');
 await ui.filePanel.open();
 assert(!ui.filePanel.latest['wav48-temp']);
 const files=draw().keys;
 assert.deepStrictEqual(Object.keys(files),['file-m4a-installed','file-m4a-temp','file-report','file-back']);
 for(const id of ['wav24-installed','wav48-installed','wav48-temp'])await ui.filePanel.run(id);
 assert(!calls.includes('audio-file-probe'));
 for(const id of ['m4a-installed','m4a-temp']){
  await files['file-'+id].run();assert.equal(ui.filePanel.question.test,id);
  draw().keys['file-skip'].run();
 }
 await ui.mixerPanel.open();
 assert.equal(!!draw().keys['mixer-listen'],!removed.includes(backend));
}
(async()=>{
 const old=new AudioDiagnostics(()=>{},{});
 old.request=async()=>{throw Error('Invalid Overlay backend');};
 await old.testMode('pulse-pro');
 assert(!old.confirmable&&/0\.1\.61/.test(old.message),old.message);
 for(const lang of ['ru','en','de'])for(const expanded of [false,true])
  for(const id of modes.concat(removed))await check(lang,expanded,id);
 console.log('PASS SpeedCAM audio menu: RU/EN/DE, both layouts, four channels, two M4A probes, retired routes and explicit save');
})().catch(e=>{console.error(e);process.exitCode=1;});
