'use strict';
const assert=require('assert'),path=require('path');
const app=path.resolve(process.argv[2]||path.join(__dirname,'../apps/aurelm_speed_camera_warning'));
const {AudioDiagnostics}=require(app+'/audio-diagnostics'),i18n=require(app+'/i18n');
async function check(lang,expanded,backend){
 i18n.setLanguage(lang);
 const calls=[],ui=new AudioDiagnostics(()=>{},{getForceAudio:()=>true,setForceAudio(){},back(){}});
 ui.request=async r=>{
  calls.push(r);
  if(r.action==='audio-current')return {saved:{backend,overlay:true}};
  if(r.action==='audio-scan')return {sinks:[{id:1024}]};
  if(r.action==='audio-test')return {ok:true};
  return {backend:r.backend,pulseProtocol:1,overlayProtocol:2,overlaySaveSupported:true,
   overlay:{backend:r.backend,kind:'both',accepted:true,sourceID:1048,sinkID:1024}};
 };
 await ui.loadSaved();
 const targets={},labels=[],selected=[];
 function draw(){
  labels.length=selected.length=0;
  Object.keys(targets).forEach(k=>delete targets[k]);
  ui.draw({fillRect(){},strokeRoundRect(){},line(){}},{expanded,colors:{},heading(){},text(c,t){labels.push(i18n.t(t));},drawSelection(c,x){selected.push(x);}},
   (c,x,y,w,h,run,key)=>{targets[key]={x,y,w,h,run};});
  assert(!labels.some(t=>/alsa|converter|smartx|pcm/i.test(t)),labels.join('|'));
  assert(labels.includes('M4A')&&labels.includes('PULSEAUDIO'));
  assert(!Object.keys(targets).some(k=>/^audio-(alsa|converter|smartx|pcm)/.test(k)));
 }
 draw();
 const a=targets['audio-file'],b=targets['audio-pulse'];
 assert(a.x+a.w<b.x&&a.w===b.w&&a.y===b.y&&a.h===b.h);
 assert.deepStrictEqual(selected,backend==='file'?[a.x]:backend==='pulse'?[b.x]:targets['audio-'+backend]?[targets['audio-'+backend].x]:[]);
 assert.deepStrictEqual(calls,[{action:'audio-current'}]);
 targets['audio-overlay'].run();draw();
 assert.strictEqual(ui.overlay,false);
 ui.tap(a.x+1,a.y+a.h-1);await new Promise(r=>setImmediate(r));draw();
 assert.strictEqual(ui.backend,'file');assert(ui.confirmable&&!ui.overlay);
 ui.tap(b.x+b.w-1,b.y+1);await new Promise(r=>setImmediate(r));draw();
 assert.strictEqual(ui.backend,'pulse');assert(ui.overlay&&ui.confirmable);
 targets['audio-overlay'].run();draw();
 assert.strictEqual(ui.backend,'file');assert(!ui.overlay&&!ui.confirmable&&!targets['audio-save']);
 assert.deepStrictEqual(calls.map(r=>r.action),['audio-current','audio-scan','audio-test','audio-overlay-scan','audio-overlay-test']);
 for(const mode of ['pulse-clean','wav48-file','wav48-live']){
  const t=targets['audio-'+mode];assert(t);
  ui.tap(t.x+t.w/2,t.y+t.h/2);await new Promise(r=>setImmediate(r));draw();
  assert.strictEqual(ui.backend,mode);assert(ui.overlay);assert(ui.confirmable);
  assert(targets['audio-save']);
  await ui.saveMode();assert(!ui.confirming);
 }
 assert(!calls.some(r=>r.action==='audio-save'));
 ui.o.moving=()=>true;
 const before=calls.length;
 for(const id of ['pulse-clean','wav48-file','wav48-live'])await ui.testMode(id);
 assert.strictEqual(calls.length,before);
}
(async()=>{
 for(const lang of ['ru','en','de'])for(const expanded of [true,false])
  for(const old of ['file','pulse','pulse-clean','wav48-file','wav48-live','alsa','converter','converter-period','smartx','pcm'])await check(lang,expanded,old);
 console.log('PASS M4A, Pulse, Clean, two selectable WAV routes, RU/EN/DE, both layouts, touch, overlay, no implicit migration.');
})().catch(err=>{console.error(err);process.exitCode=1;});
