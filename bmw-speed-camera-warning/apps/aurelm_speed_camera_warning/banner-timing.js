'use strict';
// Cluster Render signals changes of layer state, not presentation of each
// frame. Keep dispatch and the first subsequent "shown" transition separate.
function counters(){
 return {bytes:0,packets:0,blocks:0,maxDrainMs:0,maxWaitMs:0,maxPacket:0};
}
function target(){
 return {prepared:0,hits:0,late:0,redHits:0,discarded:0,requests:0,sent:0,shown:0,continuous:0,maxSendMs:0,maxShownMs:null};
}
class BannerTiming{
 constructor(now){
  this.now=now;this.trip=new (require('./trip-metres'))(now);
  this.transfer={startup:counters(),prediction:counters(),alert:counters(),idle:counters()};
  this.targets={hud:target(),kombi:target()};
  this.pending={};this.states=new Map();this.recent=[];this.sequence=0;this.quietUntil=0;this.level=0;
  this.routes={};this.observed={};this.session={connections:0};
 }
 connected(cr){
  this.routes={};
  this.observed={};
  this.session={connections:this.session.connections+1,preload:!!cr.preload,values:!!cr.values};
  this.level=0;this.quietUntil=0;this.drainUntil=0;this.drainingAt=null;
 }
 watch(name,ref,wire,requested){
  const route=this.routes[name];
  if(route&&route.ref===ref)return;
  this.routes[name]={wire,ref,at:requested?this.now():null};
  this.session[name]={target:wire,requested:!!requested,state:'idle',loads:0,warmAlerts:0};
  // PANEL can already be resident (e.g. Logo Lab) before slot verification.
  if(this.observed[wire]){
   this.routes[name].at=null;
   this.targetState(wire,...this.observed[wire]);
  }
 }
 targetState(wire,state,holder,reason,rendering,retry){
  if(!['map','panel','hud'].includes(wire))return;
  this.observed[wire]=[state,holder,reason,rendering,retry];
  for(const name of Object.keys(this.routes)){
   const r=this.routes[name],t=this.session[name];
   if(r.wire!==wire)continue;
   if(state==='loading'&&t.state!=='loading'&&r.at==null)r.at=this.now();
   if(state==='loaded'&&t.state!==state){
    t.loads++;
    if(r.at!=null)t.loadMs=Math.max(0,Math.round(this.now()-r.at));
   }
   if(state==='loaded'||state==='shown')r.at=null;
   t.state=String(state).slice(0,18);
   t.rendering=rendering?String(rendering).slice(0,16):undefined;
   t.holder=holder?String(holder).slice(0,16):undefined;
   t.retryMs=retry>0?retry:undefined;
   t.reason=reason?String(reason).slice(0,60):undefined;
  }
 }
 budget(cap,max,reason,floor){
  const old=this.session.budget;
  if(cap>0&&max>0){
   const ratio=cap/max;
   const level=cap<=Math.max(2000,floor||0)||ratio<=0.5?2:ratio<0.85?1:0;
   if(level<this.level)this.quietUntil=Math.max(this.quietUntil,this.now()+1500);
   this.level=level;this.session.pressure=this.pressure();
  }
  this.session.budget={cap,max,floor,min:old?Math.min(old.min,cap):cap,changes:old?old.changes+1:0,
   reason:String(reason||'').slice(0,72)};
 }
 pressure(){
  const now=this.now();
  const delay=this.drainingAt==null?0:now-this.drainingAt;
  return Math.max(this.level,delay>=250||now<this.drainUntil?2:delay>=100||now<this.quietUntil?1:0);
 }
 drain(ms){
  if(this.trip.live)this.trip.data.maxDrainMs=Math.max(this.trip.data.maxDrainMs,Math.round(ms));
  this.drainingAt=null;
  if(ms>=100)this.quietUntil=this.now()+2200;
  if(ms>=250)this.drainUntil=this.now()+800;
  if(this.row&&ms>0)this.row.drain=Math.max(this.row.drain||0,ms);
 }
 note(key,ms){
  if(!this.row)return;
  this.row[key]=Math.max(this.row[key]||0,Math.round(ms));
 }
 begin(mode,at){
  this.end();
  const now=this.now();
  this.row={id:++this.sequence,at:Math.round(now),dispatch:Math.max(0,Math.round(now-(at==null?now:at))),
   level:this.pressure(),cap:this.session.budget&&this.session.budget.cap,lag:this.loopLag};
  for(const name of ['hud','kombi']){
   const state=this.session[name];
   if(state)this.row[name+'State']=state.state;
  }
  for(const name of ['hud','kombi']){
   if(mode!=='both'&&mode!==name)continue;
   const s=this.targets[name];
   s.requests++;
   const t=this.session[name];
   if(t&&t.requested&&t.state==='loaded'){
    t.warmAlerts++;
    if(this.test)this.test[name].warmAlerts=(this.test[name].warmAlerts||0)+1;
   }
   s.lastSendMs=s.lastShownMs=null;
   s.last='queued';
   this.pending[name]={at:at==null?this.now():at};
  }
 }
 sent(name,ref,kept){
  const p=this.pending[name],s=this.targets[name];
  if(!p||p.ref!=null)return;
  p.ref=ref;
  s.sent++;
  s.lastSendMs=Math.max(0,Math.round(this.now()-p.at));
  this.trip.latency(name,'maxSendMs',s.lastSendMs);
  s.maxSendMs=Math.max(s.maxSendMs,s.lastSendMs);
  if(this.row)this.row[name+'Send']=s.lastSendMs;
  if(s.requests===1)s.firstSendMs=s.lastSendMs;
  else s.maxNextSendMs=Math.max(s.maxNextSendMs||0,s.lastSendMs);
  if(this.test){
   const t=this.test[name];t.sent++;t.maxSendMs=Math.max(t.maxSendMs,s.lastSendMs);
   if(t.sent===1)t.firstSendMs=s.lastSendMs;
   else t.maxNextMs=Math.max(t.maxNextMs||0,s.lastSendMs);
  }
  // A new warning can replace another on the same visible layer.
  // Never reuse an earlier shown event as a receipt for this one.
  if(kept&&this.states.get(ref)==='shown'){
   if(this.row)this.row[name+'Shown']='continuous';
   this.trip.latency(name,'continuous');
   s.continuous++;s.last='continuous';delete this.pending[name];
  }else s.last='sent';
 }
 state(name,ref,state){
  if(!name)return;
  this.states.set(ref,state);
  const p=this.pending[name],s=this.targets[name];
  if(!p||p.ref!==ref)return;
  s.last=state;
  if(state!=='shown')return;
  s.shown++;s.lastShownMs=Math.max(0,Math.round(this.now()-p.at));
  if(this.row)this.row[name+'Shown']=s.lastShownMs;
  if(this.test){
   const t=this.test[name];t.shown++;if(t.sent===1)t.firstShownMs=s.lastShownMs;t.maxShownMs=Math.max(t.maxShownMs||0,s.lastShownMs);
  }
  this.trip.latency(name,'maxShownMs',s.lastShownMs);
  s.maxShownMs=Math.max(s.maxShownMs||0,s.lastShownMs);
  if(s.requests===1)s.firstShownMs=s.lastShownMs;
  else s.maxNextShownMs=Math.max(s.maxNextShownMs||0,s.lastShownMs);
  delete this.pending[name];
 }
 drop(ref){
  this.states.delete(ref);
  for(const name of Object.keys(this.routes))if(this.routes[name].ref===ref){
   delete this.routes[name];this.session[name].state='released';
  }
  for(const name of Object.keys(this.pending)){
   const p=this.pending[name];
   if(p.ref===ref){delete p.ref;this.targets[name].last='rerouting';}
  }
 }
 reset(){
  if(this.row)this.row.breaks=(this.row.breaks||0)+1;
  this.states.clear();
  for(const name of Object.keys(this.routes))this.session[name].state='disconnected';
  this.routes={};
  for(const name of Object.keys(this.pending))delete this.pending[name].ref;
 }
 end(){
  this.trip.end();
  if(this.row){
   for(const name of Object.keys(this.pending))this.row[name+'Shown']='unconfirmed';
   const r=this.row;
   if(r.breaks||Math.max(r.drain||0,r.lag||0,r.dispatch,...['hud','kombi'].map(k=>Math.max(r[k+'Send']||0,Number(r[k+'Shown'])||0)))>=100){
    this.recent.push(r);if(this.recent.length>3)this.recent.shift();
   }
   this.row=null;
  }
  for(const name of Object.keys(this.pending))this.targets[name].last='unconfirmed';
  this.pending={};
 }
 startTest(){
  const init=()=>({hits:0,late:0,sent:0,shown:0,maxSendMs:0,maxShownMs:null});
  return this.test={hud:init(),kombi:init()};
 }
 report(){
  const r={service:JSON.parse(JSON.stringify(this.session))};
  r.service.pressure=this.pressure();
  if(this.recent.length||this.row)r.events=this.recent.concat(this.row||[]).map(x=>Object.assign({},x));
  for(const name of Object.keys(this.transfer))r[name]=Object.assign({},this.transfer[name]);
  for(const name of Object.keys(this.targets)){
   const p=this.pending[name];
   r[name]=Object.assign({},this.targets[name]);
   if(p)r[name].pendingMs=Math.max(0,Math.round(this.now()-p.at));
  }
  return r;
 }
}
module.exports=BannerTiming;
