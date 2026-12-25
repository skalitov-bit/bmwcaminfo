'use strict';
const {distance,bearing,diff,freshFix,pointHit}=require('./mapcam-warnings');
const {warningRange}=require('./notification-rules');
const {compareWarnings,compareLive,choose,eta}=require('./notification-priority');
const {isDummy}=require('./point-kind');
const {allowed,hazardKind,typeOf}=require('./notification-types');
const {alignment,withDensity}=require('./approach-trajectory');
// One announcement ledger per physical approach. No elapsed-time camera lockout.
class NotificationSession {
 constructor(voice,getOptions,now){this.voice=voice;this.getOptions=getOptions;this.now=now||Date.now;
  this.encounters=new Map();this.live={};this.fix=null;this.current=null;this.busy=false;this.serial=0;this.recent=[];
  this.pendingEnd=null;this.lastEndToken=null;this.pendingChoices={};this.choiceReasons={};}
 suspend(){this.live={};this.fix=null;this.current=null;this.visualCurrent=null;this.audioCurrent=null;this.pendingEnd=null;this.pendingChoices={};this.choiceReasons={};if(this.voice.cancel)this.voice.cancel();}
 clear(){this.suspend();this.encounters.clear();}
 forget(id){
  this.encounters.delete(id);delete this.live[id];
  for(const key of ['current','visualCurrent','audioCurrent']){
   if(this[key]&&this[key].camera.id===id)this[key]=null;
  }
  this.pendingChoices={};
  if(this.pendingEnd&&this.pendingEnd.id===id)this.pendingEnd=null;
  if(this.speakingId===id&&this.voice.cancel)this.voice.cancel();
 }
 withDiagnostics(gps){
  if(!gps||gps.schema!==1)return gps;
  const warnings=this.diagnostics();
  const out=Object.assign({},gps,{warningDecisions:warnings,history:(gps.history||[]).slice()});
  const over=()=>Buffer.byteLength(JSON.stringify(out))>24576;
  while(warnings.recent.length&&over())warnings.recent.shift();
  while(out.history.length&&over())out.history.shift();
  return over()?gps:out;
 }
 describe(s,key){
  if(!s||!this.fix)return null;
  const c=s.camera,t=eta(s,this.fix);
  return {timeMs:this.fix.timeMs,id:String(c.id).slice(0,64),type:typeOf(c),phase:s.phase,
   databaseM:Number.isFinite(c.mapcamWarningDistanceM)?c.mapcamWarningDistanceM:null,
   calculatedM:s.calculatedRangeM,thresholdM:s.warningRangeM,distanceM:Math.round(s.distanceM),
   speedKmh:Math.round(this.fix.speedKmh),etaS:Number.isFinite(t)?Math.round(t*10)/10:null,
   reason:this.choiceReasons[key],speeding:!!s.speeding};
 }
 diagnostics(){
  const o=this.getOptions();
  return {schema:1,mode:Number(o.distanceM)>0?'manual':o.dynamicDistance?'auto':'database',
   manualM:Number(o.distanceM)||null,candidates:Object.keys(this.live).length,
   current:this.describe(this.current,'current'),banner:this.describe(this.visualCurrent,'banner'),
   voice:this.describe(this.audioCurrent,'voice'),recent:this.recent.slice()};
 }
 update(states,fix,heading,events){
  // Capture the preceding encounter before pruning it after crossing the end.
  for(const e of events||[]){
   if(!e||e.type!=='end'||e.endReason!=='section-end'||e.averageControl!==true||
      !e.camera||e.camera.mapcamTypeCode!==4||!Array.isArray(e.camera.mapcamPath)||e.camera.mapcamPath.length<2||
      !Number.isFinite(e.endedAt)||e.endedAt!==fix.timeMs)continue;
   const token=e.camera.id+':'+e.endedAt,previous=this.live[e.camera.id],r=this.encounters.get(e.camera.id),o=this.getOptions();
   if(token===this.lastEndToken||!previous||previous.phase!=='section')continue;
   this.lastEndToken=token;
   // In speeding-only mode, close an audible warning, not a silent approach.
   if(!allowed(o,'voice',e.camera)||!freshFix(fix,this.now())||!o.forceAudio&&(o.voice==='off'||o.voice==='speeding'&&
      !(r&&r.stages[1]&&r.stages[1].done)&&!previous.speeding))continue;
   this.pendingEnd={id:e.camera.id,token,createdAt:this.now()};break;
  }
  this.live=states;this.fix=fix;const now=this.now(),o=this.getOptions();
  for(const [id,r] of this.encounters){
   const d=distance(fix,r.camera);
   const passed=d>100&&Number.isFinite(heading)&&diff(heading,bearing(fix,r.camera))>110;
   if(!states[id]&&d>10&&Number.isFinite(heading)&&diff(heading,bearing(fix,r.camera))>110)r.passed=true;
   const turnedBack=states[id]&&r.passed&&d>30&&Number.isFinite(heading)&&diff(heading,r.heading)>100;
   if(turnedBack||!states[id]&&(passed||d>Math.max(r.warningRangeM||0,warningRange(r.camera,o,fix.speedKmh))+250))this.encounters.delete(id);
  }
  const sorted=Object.values(states).filter(s=>s.camera&&Number.isFinite(s.distanceM)).sort((a,b)=>compareLive(a,b,fix));
  const select=(key,old,channel)=>{
   const best=channel?sorted.find(s=>allowed(o,channel,s.camera)):sorted[0];
   const prev=old&&states[old.camera.id];
   return choose(this,key,best||null,prev&&(!channel||allowed(o,channel,prev.camera))?prev:null,fix);
  };
  const lastVisual=this.visualCurrent,lastAudio=this.audioCurrent;
  this.current=select('current',this.current);
  this.visualCurrent=select('banner',lastVisual,'banner');
  this.audioCurrent=select('voice',lastAudio,'voice');
  // Returning from another live warning must not create a second phrase on return.
  if(lastAudio&&this.audioCurrent&&lastAudio.camera.id!==this.audioCurrent.camera.id){
   const rec=this.encounters.get(this.audioCurrent.camera.id);
   if(rec&&rec.stages[1]&&this.audioCurrent.distanceM<=200)rec.returnedClose=true;
  }
  if(this.visualCurrent&&(!lastVisual||lastVisual.camera.id!==this.visualCurrent.camera.id||this.lastReason!==this.choiceReasons.banner)){
   this.recent.push(this.describe(this.visualCurrent,'banner'));
   if(this.recent.length>6)this.recent.shift();
  }
  this.lastReason=this.choiceReasons.banner;
  // A new active warning takes precedence over a message about a finished one.
  if(this.current)this.pendingEnd=null;
  for(const s of sorted){
   const id=s.camera.id;
   if(!this.encounters.has(id))this.encounters.set(id,{id,token:++this.serial,camera:s.camera,heading,stages:{},announcedDistance:null,announcedAt:null});
   const encounter=this.encounters.get(id);encounter.warningRangeM=Math.max(encounter.warningRangeM||0,s.warningRangeM||0);
  }
  this.pump();return this.current;
 }
 eligible(s){const o=this.getOptions();return !!s&&allowed(o,'voice',s.camera)&&s.phase!=='rear'&&freshFix(this.fix,this.now())&&(o.forceAudio===true||!isDummy(s.camera)&&this.fix.speedKmh>15&&o.voice!=='off'&&(o.voice!=='speeding'||s.speeding||!!hazardKind(s.camera)));}
 diagnosticCandidate(){
  // All currently detected approaches get one phrase; no queue of stale points.
  return Object.values(this.live).filter(s=>this.eligible(s)).sort((a,b)=>compareLive(a,b,this.fix)).find(s=>{
   const r=this.encounters.get(s.camera.id),a=r&&r.stages[1];
   return r&&(!a||!a.done&&!a.blocked&&a.tries<2&&this.now()>=a.nextAt);
  });
 }
 pump(){
  if(this.busy)return;
  // Diagnostic mode visits each live approach, normal mode follows visual priority.
  const o=this.getOptions(),forced=o.forceAudio===true;
  const s=forced?this.diagnosticCandidate():this.audioCurrent;if(!this.eligible(s)){this.pumpEnd();return;}
  const r=this.encounters.get(s.camera.id);if(!r)return;
  let stage=1;
  if(r.stages[1]&&r.stages[1].done){
   if(hazardKind(s.camera)==='bump'||r.returnedClose||o.repeat200!==true||s.phase==='section'||s.distanceM>200||s.distanceM<80||
      r.announcedDistance<=250||this.now()-r.announcedAt<5000)return;
   stage=2;
  }
  const attempt=r.stages[stage]||(r.stages[stage]={tries:0,done:false,blocked:false,nextAt:0});
  if(attempt.done||attempt.blocked||attempt.tries>=2||this.now()<attempt.nextAt)return;
  // If stage 1 was delayed until very close, use the generic distance-free phrase, not "200 metres".
  const relevant=()=>this.encounters.get(r.id)===r&&(this.getOptions().forceAudio===true)===forced&&(forced||this.audioCurrent&&this.audioCurrent.camera.id===r.id)&&
    this.live[r.id]&&this.eligible(this.live[r.id])&&(stage!==2||this.getOptions().repeat200===true&&this.live[r.id].phase!=='section'&&this.live[r.id].distanceM>=80&&this.live[r.id].distanceM<=210);
  attempt.tries++;this.busy=true;this.speakingId=r.id;
  const assetStage=stage===2&&s.distanceM<150?1:stage;
  const dispatch=this.voice.cameraResult?this.voice.cameraResult(assetStage,relevant,s.camera,forced):this.voice.camera(assetStage,relevant,s.camera,forced).then(ok=>({ok,retryable:false}));
  Promise.resolve(dispatch).then(result=>{
   if(this.encounters.get(r.id)!==r)return;
   if(result&&result.ok){attempt.done=true;if(stage===1){r.announcedDistance=this.live[r.id]?this.live[r.id].distanceM:s.distanceM;r.announcedAt=this.now();}}
   else if(result&&result.skipped){attempt.tries--;attempt.nextAt=this.now()+1000;}
   else if(result&&result.retryable){attempt.nextAt=this.now()+2000;}
   else attempt.blocked=true; // Unknown playback outcome must not trigger duplicate speech.
  },()=>{attempt.blocked=true;}).then(()=>{this.busy=false;this.speakingId=null;if(this.getOptions().forceAudio===true)this.pump();else this.pumpEnd();});
 }
 pumpEnd(){
  const end=this.pendingEnd;if(!end||this.busy)return;
  const relevant=()=>this.pendingEnd===end&&!this.current&&(this.getOptions().forceAudio===true||this.getOptions().voice!=='off')&&
    freshFix(this.fix,this.now())&&this.now()-end.createdAt<=5000;
  if(!relevant()||!this.voice.sectionEndResult){this.pendingEnd=null;return;}
  this.busy=true;this.speakingId=end.id;
  // One attempt only: a lost acknowledgement must never repeat the end message.
  Promise.resolve().then(()=>this.voice.sectionEndResult(relevant)).catch(()=>{}).then(()=>{
   if(this.pendingEnd===end)this.pendingEnd=null;
   this.busy=false;this.speakingId=null;
  });
 }
}
function selectRadar(current,cameras,fix,heading,roadEngine,trajectory,road){
 if(!freshFix(fix,Date.now()))return null;
 if(current)return {camera:current.camera,distanceM:current.distanceM,state:current,active:true};
 if(!Number.isFinite(heading)||fix.speedKmh<=5)return null;
 trajectory=withDensity(trajectory,cameras);
 let best=null;
 for(const c of cameras){
  if(c.warningEnabled===false)continue;
  if(c.source==='local-user'&&!c.manual&&road&&!road.hit(c,70))continue;
  const hit=c.source==='local-user'&&!c.manual?roadEngine.preview(c,fix,4200):pointHit(c,fix,heading,Number.isFinite(c.mapcamAngleDeg)?c.mapcamAngleDeg:60,4200,4200,trajectory,road);
  if(hit){const candidate={camera:c,distanceM:hit.distanceM,active:false,roadConfirmed:!!hit.roadConfirmed,trajectory:alignment(c,trajectory,hit)};if(!best||compareWarnings(candidate,best)<0)best=candidate;}
 }
 return best;
}
module.exports={NotificationSession,selectRadar};
