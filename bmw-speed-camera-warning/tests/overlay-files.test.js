'use strict';
const assert=require('assert'),path=require('path'),fs=require('fs'),os=require('os'),http=require('http');
const root=path.resolve(process.argv[2]||path.join(__dirname,'../native/bmwcaminfo-voice'));
const app=path.resolve(process.argv[3]||path.join(__dirname,'../apps/aurelm_speed_camera_warning'));
const {ChannelDiagnostics}=require(root+'/channel-diagnostics');
const {ReportShare}=require(root+'/report-share');
const {AudioDiagnostics}=require(app+'/audio-diagnostics');
const i18n=require(app+'/i18n');
const cases=['m4a-installed','m4a-temp','wav24-installed','wav48-installed','wav48-temp'];
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'overlay-files-'));
const file=path.join(dir,'route.json'),original=JSON.stringify({backend:'pulse',overlay:true,sinkID:1024,sourceID:1048});
const routes=[],played=[];
let reject=false,cancel=false,moving=false,live=true,shutdown=0,disconnect=0;
const service={init:async()=>{},createOverlayPlayer:async()=>({
 shutdown:async()=>{shutdown++;},
 callMethod:async(method,args)=>{
  assert.strictEqual(method,'playFile');
  const data=fs.readFileSync(args.path);played.push({path:args.path,data});
  return {EntError:reject?'FAILED':'OK'};
 }
}),cc:{callMethod:async(method,args)=>{
 if(method==='getListMainSources')return {listMainSources:[{name:'OAPGenericOverlay',sourceID:1048,availability:{availability:1}}]};
 if(method==='getListMainSinks')return {listMainSinks:[{name:'MediaSink_Front',sinkID:1024}]};
 if(method==='getListMainConnections')return {listConnections:routes.slice()};
 if(method==='connect'){
  assert.deepStrictEqual(args,{sourceID:1048,sinkID:1024});
  routes.push({sourceID:1048,sinkID:1024,connectionState:2,mainConnectionID:31});
  return {amError:0,mainConnectionID:31};
 }
 if(method==='disconnect'){assert.equal(args.mainConnectionID,31);routes.pop();disconnect++;return {amError:0};}
 throw Error(method);
}}};
const o={root,file,trialDir:dir,sleep:async()=>{if(cancel)live=false;},exec:(cmd,args,opts,cb)=>cb(null,'{}','')};
const get=url=>new Promise((resolve,reject)=>{
 http.get(url,r=>{const chunks=[];r.on('data',c=>chunks.push(c));r.on('end',()=>resolve(JSON.parse(Buffer.concat(chunks).toString())));}).on('error',reject);
});
async function fails(fn){let failed=false;try{await fn();}catch(e){failed=true;}assert(failed);}
async function run(){
 const samples=require('../tools/build_overlay_samples').samples(root);
 for(const name of Object.keys(samples))assert(fs.readFileSync(path.join(root,'audio/volume-40',name)).equals(samples[name]),name);
 fs.writeFileSync(file,original);
 let d=new ChannelDiagnostics(service,o);
 const ui=new AudioDiagnostics(()=>{},{moving:()=>moving});
 ui.request=r=>d.handle(Object.assign({language:i18n.language()},r),()=>live);
 const panel=ui.filePanel;
 // WAV probes are still supported by the shared service for older clients.
 // Exercise them directly, verifying that this app cannot start them via the UI.
 async function probe(id){
  if(id.startsWith('m4a-'))return panel.run(id);
  const old=played.length;
  await panel.run(id);assert.equal(played.length,old);assert(!panel.latest[id]);
  const result=await ui.request({action:'audio-file-probe',test:id});
  return result.record;
 }
 await panel.open();moving=true;await panel.run(cases[0]);assert.equal(played.length,0);moving=false;
 for(const lang of ['ru','de','en']){
  i18n.setLanguage(lang);
  const start=played.length;
  for(let i=0;i<5;i++){
   const id=cases[i],r=await probe(id)||panel.question;
   assert(r&&r.completed&&r.playerAccepted&&!r.error,panel.note);
   assert.equal(r.test,id);assert.equal(r.language,lang);
   assert(r.file.startsWith((lang==='ru'?'':lang+'-')+'camera-500'));
   const temp=i===1||i===4;
   if(temp){assert(r.copyVerified&&r.tempRemoved);assert(!fs.existsSync(played[start+i].path));}
   else assert.equal(played[start+i].path,path.join(root,'audio/volume-40',r.file));
   if(i>=2){assert.equal(r.rate,i===2?24000:48000);assert.equal(r.channels,i===2?1:2);}
   if(i<2){
    await panel.answer('heard');assert(!panel.question);assert.equal(panel.latest[id].hearing,'heard');
   }else{
    const hearing=i===4?'silent':'heard';
    const feedback=await ui.request({action:'audio-file-feedback',id:r.id,hearing});
    assert.equal(feedback.record.hearing,hearing);
   }
   assert(!routes.length&&!d.last&&!service.diagnosticBusy);
  }
  assert(played[start].data.equals(played[start+1].data));
  assert(played[start+3].data.equals(played[start+4].data));
 }
 assert.throws(()=>d.save({backend:'file',overlay:true,sinkID:1024,sourceID:1048,heard:true}),/combined/);
 assert.equal(fs.readFileSync(file,'utf8'),original);
 assert.equal(service.audioBackend,'pulse');assert(service.audioOverlay);
 await fails(()=>panel.ui.request({action:'audio-file-probe',test:'../file.wav'}));
 await fails(()=>panel.ui.request({action:'audio-file-feedback',id:'bad',hearing:'silent'}));
 reject=true;const bad=await probe(cases[4]);reject=false;
 assert(!panel.question&&bad.tempRemoved&&!bad.completed&&bad.stage==='playFile'&&bad.playerStatus==='FAILED');
 cancel=true;await panel.run(cases[1]);cancel=false;live=true;
 const stopped=panel.latest[cases[1]];assert(stopped.tempRemoved&&stopped.playerAccepted&&!stopped.completed&&/cancelled/.test(stopped.error));
 assert.equal(disconnect,17);assert.equal(shutdown,17);
 routes.push({mainConnectionID:88,sourceID:1048,sinkID:1024,connectionState:2});
 await panel.open();assert.equal((await probe(cases[2])).stage,'inventory');assert.equal(routes.pop().mainConnectionID,88);
 assert.equal(disconnect,17);
 d=new ChannelDiagnostics(service,o);
 d.overlay.last={backend:'pulse-clean',accepted:true};
 const share=new ReportShare(d.reportShare.collect,{simulated:true,addresses:()=>['127.0.0.1'],ttlMs:5000});
 try{
  const snapshot=await share.start({language:'de'}),report=await get(snapshot.urls[0]+'report.json');
  const list=report.overlayFileProbes.history;
  assert.equal(list.length,18);assert.equal(report.lastOverlayProbe.backend,'pulse-clean');
  assert.equal(list[4].hearing,'silent');assert.equal(list[4].sha256,list[3].sha256);
  assert.equal(list[0].hearing,'heard');assert.equal(list[0].sha256,list[1].sha256);
  assert.equal(list[9].language,'de');assert.equal(list[15].hearing,'unknown');assert.equal(list[15].playerStatus,'FAILED');
  assert.equal(list[16].stage,'monitor');assert.equal(list[17].stage,'inventory');
 }finally{await share.stop();}
 service.speechPending=1;
 for(let i=0;i<14;i++)await panel.run(cases[0]);
 assert.equal(d.fileProbes.history.length,30);
 assert.equal(d.fileProbes.history[29].stage,'preflight');
 assert.equal(played.length,17);
 console.log('PASS five file probes x RU/EN/DE, exact temp copies, feedback, refusal, cancellation, busy route, restart, 30-entry cap, HTTP JSON and unchanged active mode. BMW interfaces simulated.');
}
run().catch(e=>{console.error(e);process.exitCode=1;}).then(()=>{
 for(const name of fs.readdirSync(dir))fs.unlinkSync(path.join(dir,name));fs.rmdirSync(dir);
});
