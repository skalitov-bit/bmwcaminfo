'use strict';
const metres=require('./metre-track');
const options=[['legacy','0.9.139'],['native','Native Clock'],['forced','Forced 30 FPS'],['direct','Direct 30 FPS']];
function normalize(m){
 const valid=x=>options.some(pair=>pair[0]===x)?x:'direct';
 return {hud:valid(m&&m.hud),kombi:valid(m&&m.kombi)};
}
function modeFor(m,kind){
 return kind==='ring'?'legacy':kind==='hud'?m.hud:m.kombi;
}
function layer(mode){
 if(mode==='native')return {time:true};
 if(mode==='forced')return {time_fps:metres.HZ};
 return {};
}
function stamp(item,now){
 return Math.round((item.mode==='native'?now%3600000:now-item.created)*1000)/1000000;
}
// A single deadline-based timer drives both displays, even with separate
// plate uniforms. Never replay skipped frames or queue work behind a drain.
class Direct{
 constructor(scene){this.scene=scene;this.items=new Set();this.timer=null;}
 remove(item){
  item.resumeDirect=false;
  this.items.delete(item);
  if(!this.items.size&&this.timer!==null){clearTimeout(this.timer);this.timer=null;}
 }
 update(item,now,urgent){
  const first=!this.items.size;
  if(first)this.origin=now;
  if(!this.items.has(item)||urgent)this.send(item,now);
  this.items.add(item);
  if(first)this.schedule();
 }
 // A cold atlas upload can cover every timer tick. Use the first drain
 // before the next strip, substituting the current value for all missed ticks.
 resume(){
  const cr=this.scene.cr;
  if(!this.items.size||!cr.ready||cr.blocked||cr.pressure&&cr.pressure()>=2)return;
  const now=cr.now();
  for(const item of this.items){
   if(cr.blocked)break;
   if(!item.resumeDirect)continue;
   item.resumeDirect=false;
   if(item.track&&now<item.track.at+item.track.ms)this.send(item,now);
  }
 }
 send(item,now){
  item.resumeDirect=false;
  const t=item.track,m=metres.sample(t,now,false);
  const live=[Math.round(m),Math.round((1-.8*Math.min(1,m/t.start))*100000)/100000,item.live[2],0];
  if(this.scene.value(item,'u_live',live))this.scene.cadence.command(item,now);
 }
 schedule(){
  const s=this.scene,cr=s.cr;
  if(!this.items.size)return;
  const now=cr.now(),step=1000/metres.HZ;
  const due=this.origin+(Math.floor((now-this.origin)/step+1e-6)+1)*step;
  this.timer=setTimeout(()=>{
   this.timer=null;
   try{
    const at=cr.now();
    if(at+0.001<due){this.schedule();return;}
    for(const item of this.items){
     if(!item.track||!cr.ready){this.remove(item);continue;}
     const expired=at>=item.track.at+item.track.ms;
     if(!cr.blocked&&(!cr.pressure||cr.pressure()<2))this.send(item,at);
     else {
      item.resumeDirect=!!cr.blocked;
      s.cadence.skipped(item);
      if(cr.timing&&cr.timing.trip)cr.timing.trip.skipped(item.kind,cr.blocked);
     }
     if(expired)s.stopSlide(item);
    }
    this.schedule();
   }catch(e){s.fail(e.message);}
  },Math.max(1,Math.ceil(due-now-1e-6)));
 }
}
module.exports={options,normalize,modeFor,layer,stamp,Direct};
