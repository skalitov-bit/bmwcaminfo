'use strict';
const {isDummy}=require('./point-kind');
// Function codes describe the control; model names and a stored speed limit do not.
function controlsSpeed(camera){
 const c=camera||{};
 if(isDummy(c))return false;
 if(c.typeNamespace==='estrelka')return [15,192,199,227].includes(Number(c.typeCode));
 const code=c.mapcamTypeCode!=null?Number(c.mapcamTypeCode):c.typeNamespace==='mapcam'?Number(c.typeCode):null;
 if(code!==null)return [1,2,4,5,6].includes(code);
 if(c.source==='local-user')return c.type==='Камера скорости'||c.type==='Скорость + светофор';
 return false;
}
function compareWarnings(a,b){
 // A passed rear-facing control must not hide an upcoming point.
 const phase=Number(a.phase==='rear')-Number(b.phase==='rear');
 return phase||Number(isDummy(a.camera))-Number(isDummy(b.camera))||Number(controlsSpeed(b.camera))-Number(controlsSpeed(a.camera))||
  (a.trajectory&&b.trajectory&&a.trajectory.trusted&&b.trajectory.trusted?a.trajectory.tier-b.trajectory.tier:0)||
  a.distanceM-b.distanceM||String(a.camera.id).localeCompare(String(b.camera.id));
}
// Only rank acquired warnings here. Radar preview still scans the full route.
function eta(s,fix){
 const v=Number.isFinite(s.closingSpeedKmh)&&s.phase!=='section'?s.closingSpeedKmh:fix.speedKmh;
 return v>0?s.distanceM*3.6/v:Infinity;
}
function rank(s,fix,held){
 if(s.phase==='rear')return 5;
 if(isDummy(s.camera))return 4;
 // A trusted trajectory can disqualify an apparent excess on a parallel road.
 const offAxis=s.trajectory&&s.trajectory.trusted&&s.trajectory.tier>0;
 const speed=controlsSpeed(s.camera);
 if(s.speeding&&speed&&!offAxis)return 0;
 if(!offAxis&&s.phase!=='section'&&(s.distanceM<=35||eta(s,fix)<=(held?8.5:7)))return 1;
 return speed?2:3;
}
const reasons=['active_excess','imminent','speed_control','point','dummy','rear'];
function compareLive(a,b,fix){
 const ar=rank(a,fix,false),br=rank(b,fix,false);
 if(ar!==br)return ar-br;
 if(ar===1)return eta(a,fix)-eta(b,fix)||a.distanceM-b.distanceM||compareWarnings(a,b);
 return compareWarnings(a,b);
}
function choose(session,key,best,previous,fix){
 const pending=session.pendingChoices;
 const id=best&&best.camera.id;
 let reason=best?reasons[rank(best,fix,false)]:'none';
 if(previous&&best&&id!==previous.camera.id){
  const prevRank=rank(previous,fix,true),nextRank=rank(best,fix,false);
  const a=previous.trajectory,b=best.trajectory;
  const trajectory=a&&b&&a.trusted&&b.trusted&&a.tier!==b.tier;
  if(trajectory&&previous.phase===best.phase&&controlsSpeed(previous.camera)===controlsSpeed(best.camera)&&
      isDummy(previous.camera)===isDummy(best.camera)&&b.tier<a.tier){
   const waiting=pending[key];
   if(!waiting||waiting.id!==id||waiting.time===fix.timeMs){
    pending[key]={id,time:fix.timeMs};session.choiceReasons[key]='confirm_trajectory';return previous;
   }
   reason='trajectory';
  }else if(prevRank<nextRank||prevRank===nextRank&&!trajectory&&previous.phase===best.phase&&
           previous.distanceM-best.distanceM<12&&previous.distanceM>=0){
   best=previous;reason='hold_margin';
  }
 }
 pending[key]=null;
 session.choiceReasons[key]=reason;
 return best;
}
module.exports={controlsSpeed,compareWarnings,compareLive,choose,eta};
