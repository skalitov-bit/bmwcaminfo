'use strict';
const assert=require('assert');
const {AudioDiagnostics}=require('../apps/aurelm_speed_camera_warning/audio-diagnostics');
async function run(){
 let moving=true;
 const ui=new AudioDiagnostics(()=>{},{moving:()=>moving,back(){}});
 ui.overlay=true;
 const calls=[];
 const reply=({backend})=>({backend,overlayProtocol:2,pulseProtocol:1,carplayConnected:true,overlaySaveSupported:true,
  overlay:{backend,kind:'both',sourceID:1048,sinkID:1024,accepted:true}});
 ui.request=async r=>{calls.push(r);return reply(r);};
 for(const backend of ['pulse','file']){
  moving=true;await ui.testMode(backend);assert.equal(calls.length,0);
  moving=false;await ui.testMode(backend);
  assert.deepStrictEqual(calls.splice(0),[{action:'audio-overlay-scan',backend},{action:'audio-overlay-test',backend,kind:'both'}]);
  assert(ui.confirmable&&ui.result.overlay&&ui.result.backend===backend);
  const targets=[];
  ui.draw({fillRect(){},strokeRoundRect(){},line(){}},{colors:{},text(){},heading(){},drawSelection(){}},
   (c,x,y,w,h,fn,key)=>targets.push(key));
  for(const key of ['audio-overlay','audio-pulse','audio-file','audio-save','audio-back'])assert(targets.includes(key),key);
  ui.askSave();assert(ui.confirming);assert(!calls.length,'No persistence before confirmation');
  ui.stop();
 }
 let resolve;
 ui.request=r=>r.action==='audio-overlay-scan'?new Promise(done=>{resolve=done;}):Promise.reject(Error('Unexpected playback'));
 const pending=ui.testMode('pulse');ui.stop();resolve(reply({backend:'pulse'}));await pending;
 assert(!ui.result&&!ui.confirmable,'Late scan after exit must be ignored');
 ui.request=async()=>({overlayProtocol:2});
 await ui.testMode('pulse');assert(!ui.confirmable&&!ui.result&&ui.message.includes('PulseAudio'));
 console.log('PASS Overlay UI: parked tests, Pulse and M4A, controls, explicit confirmation, cancellation and old component');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
