'use strict';
const {fork}=require('child_process');
const {monotonicMs}=require('./ring-pulse');

// Node 8 IPC is JSON. Never enqueue frames in the OS pipe: one request in
// flight, one replaceable snapshot per surface, FIFO across surfaces.
class GraphicsProcess {
 constructor(warn,options){
  this.warn=warn||(()=>{});this.options=options||{};
  this.pending=new Map();this.seq=0;this.failures=0;
  this.stats={starts:0,timeouts:0,errors:0,merged:0,map:0,png:0,maxMs:0};
 }
 report(){
  const job=this.job;
  return Object.assign({},this.stats,{state:this.closed?'closed':this.retry?'backoff':this.stopping?'stopping':job?job.kind:this.child?'idle':'off',
   busyMs:job?Math.round(monotonicMs()-job.start):0,queued:this.pending.size});
 }
 submit(kind,data,done){
  const task={kind,data,done};
  if(this.closed||this.retry||this.stopping)return this.finish(task,null);
  const old=this.pending.get(kind);
  this.pending.set(kind,task);
  if(old){this.stats.merged++;this.finish(old,null);}
  this.pump();
 }
 finish(task,result){
  if(task&&task.done)try{task.done(result);}catch(e){this.error(e);}
 }
 error(e){
  this.stats.errors++;
  this.stats.lastError=String(e&&e.message||e).slice(0,84);
  this.warn('GRAPHICS_WORKER '+this.stats.lastError);
 }
 start(){
  const entry=this.options.entry||require.resolve('./graphics-child');
  const ch=this.child=fork(entry,[],{execArgv:[],stdio:['ignore','ignore','ignore','ipc']});
  this.stats.starts++;
  this.rows=null;
  ch.on('error',e=>this.fault(ch,e));
  ch.on('message',m=>{
   if(this.child!==ch||this.stopping||!this.job||!m||m.id!==this.job.id)return;
   if(m.error)return this.fault(ch,m.error);
   const job=this.job;
   clearTimeout(this.timer);this.job=null;this.failures=0;
   const ms=Math.round(monotonicMs()-job.start);
   this.stats.maxMs=Math.max(ms,this.stats.maxMs);
   this.stats[job.kind]++;this.stats[job.kind+'Ms']=ms;
   if(m.rss)this.stats.rssMiB=m.rss;
   this.finish(job,m.result);this.pump();
  });
  ch.once('close',(code,signal)=>{
   if(this.child!==ch)return;
   this.child=null;
   if(!this.stopping&&!this.closed)this.error('exit '+code+' '+signal);
   this.stopping=false;this.backoff();
  });
 }
 pump(){
  if(this.closed||this.retry||this.stopping||this.job||!this.pending.size)return;
  try{
   if(!this.child)this.start();
   const ch=this.child,job=this.job=this.pending.values().next().value;
   this.pending.delete(job.kind);job.id=++this.seq;job.start=monotonicMs();
   this.timer=setTimeout(()=>{
    if(this.job!==job)return;
    this.stats.timeouts++;this.fault(ch,'timeout '+job.kind);
   },this.options.timeout||3000);
   // Only compare against a snapshot actually sent on this connection.
   // Replaced requests must not advance the child's camera cache.
   const data=job.data,state=data.state;
   let payload=data;
   if(job.kind==='map'&&state&&state.selection){
    const rows=state.selection.rows,prev=this.rows;
    if(rows&&prev&&prev.length===rows.length&&rows.every((p,i)=>{
     const q=prev[i];return p.id===q.id&&p.lat===q.lat&&p.lon===q.lon&&p.limit===q.limit;
    })){
     const selection=Object.assign({},state.selection,{rows:null});
     payload=Object.assign({},data,{state:Object.assign({},state,{selection})});
    }else this.rows=rows;
   }
   ch.send({kind:job.kind,id:job.id,data:payload},e=>{if(e&&this.job===job)this.fault(ch,e);});
  }catch(e){this.fault(this.child,e);}
 }
 clear(){
  clearTimeout(this.timer);
  const tasks=[this.job].concat(Array.from(this.pending.values()));
  this.job=null;this.pending.clear();
  tasks.forEach(t=>this.finish(t,null));
 }
 fault(ch,e){
  if(this.child!==ch||this.stopping||this.closed)return;
  this.error(e);
  if(!ch)return this.backoff();
  this.stopping=true;this.clear();
  // Wait for close before creating a replacement, even on a timeout.
  try{ch.kill('SIGKILL');}catch(err){this.error(err);}
 }
 backoff(){
  if(!this.closed)this.retry=setTimeout(()=>{this.retry=null;},this.options.retry||Math.min(30000,500*Math.pow(2,Math.min(6,this.failures++))));
  this.clear();
 }
 close(){
  this.closed=true;clearTimeout(this.retry);this.clear();
  if(this.child)try{this.child.kill('SIGKILL');}catch(e){this.error(e);}
 }
}
module.exports={GraphicsProcess};
