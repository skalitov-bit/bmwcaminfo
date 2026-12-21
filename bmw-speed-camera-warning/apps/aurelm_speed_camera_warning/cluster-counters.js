'use strict';
// Cluster Render 0.10 writes one aggregate for all clients. Read lazily,
// with no polling timer of our own and no synchronous filesystem calls.
const fs=require('fs');
class ClusterCounters{
 constructor(read){this.read=read||fs.readFile;this.next=0;}
 sample(now,session){
  if(this.busy||now<this.next)return;
  this.busy=true;this.next=now+1000;
  this.read('/run/cluster-render/counters.txt','utf8',(err,text)=>{
   this.busy=false;
   const m=!err&&/^upload: bytes=(\d+) frames=(\d+) holds=(\d+)\s*$/.exec(text);
   if(!m){
    this.previous=null;this.next=now+15000;
    session.sharedUpload={status:err?err.code:'format'};return;
   }
   const v=m.slice(1).map(Number),prev=this.previous;
   this.previous={v,now,session};
   if(!prev||prev.session!==session||v.some((x,i)=>x<prev.v[i])){
    session.sharedUpload={status:'baseline'};return;
   }
   const diff=v.map((x,i)=>x-prev.v[i]);
   session.sharedUpload={ms:Math.round(now-prev.now),bytes:diff[0],frames:diff[1],holds:diff[2],
    maxHolds:Math.max(diff[2],session.sharedUpload&&session.sharedUpload.maxHolds||0)};
  });
 }
}
module.exports=ClusterCounters;
