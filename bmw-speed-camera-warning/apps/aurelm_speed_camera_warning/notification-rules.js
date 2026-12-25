'use strict';
const {policeKind}=require('./point-kind');
const {gpsMessage}=require('./gps-message');
const {typeOf}=require('./notification-types');
// Keep the long look-ahead for geometry/preloading. Only point entry is capped.
const MAX_WARNING_RANGE_M=4000,APPROACH_SECONDS=30;
// minimum, maximum, seconds to approach, fixed fallback if the DB has no distance
const fixed=[300,1500,30,500],mobile=[300,900,20,500],stop=[100,400,12,150],post=[300,1000,25,500];
const profiles={
 speed:fixed,integrated:fixed,average:[400,1500,30,500],
 mobile,mobile_speed:mobile,overtaking:mobile,red_light:[150,500,15,200],
 stop,stop_line:stop,crosswalk:[150,400,15,150],school:[100,350,12,150],
 bump:[60,200,7,100],dummy:[150,500,15,300],police:post,police_stationary:post,
 bus_lane:[150,500,15,200],parking:[100,300,10,150],traffic:[200,700,20,300],
 weight:post,platon:post,toll:post,other:[200,700,20,300]
};
function dbDistance(c){
 const n=c.mapcamWarningDistanceM;
 return Number.isFinite(n)&&n>0&&n<=2047?Math.min(n,2000):0;
}
function baseWarningRange(camera,options,speed){
 const override=Number(options&&options.distanceM);
 if(Number.isFinite(override)&&override>0)return Math.min(2000,override);
 return dbDistance(camera)||profiles[typeOf(camera)][3];
}
function warningRange(camera,options,speed){
 if(!options||options.dynamicDistance!==true||Number(options.distanceM)>0)return baseWarningRange(camera,options,speed);
 const rule=profiles[typeOf(camera)];
 const closing=Number.isFinite(speed)?Math.max(0,Math.min(350,speed)):0;
 return Math.min(rule[1],Math.max(rule[0],dbDistance(camera),Math.round(closing*rule[2]/3.6)));
}
function isSpeeding(camera,speed,options,previous,useAverage){
 if(require('./notification-types').hazardKind(camera)||policeKind(camera)||camera.camera_family==='dummy'||camera.averageControl&&!useAverage||
    !Number.isFinite(camera.limit)||camera.limit<=0||!Number.isFinite(speed))return false;
 const threshold=camera.limit+Math.max(0,Number(options&&options.excessKmh)||0);
 // Entry is strictly above the chosen threshold; leave 2 km/h below it.
 return previous?speed>camera.limit&&speed>threshold-2:speed>threshold;
}
function gpsHealth(fix,now){
 if(!fix||!Number.isFinite(fix.timeMs)||now-fix.timeMs>3000||fix.timeMs>now+500)return gpsMessage('lost');
 if(require('./gps-quality').trustedPosition(fix)&&require('./gps-quality').usable(fix,now))return fix.positionSource==='nav'?'GPS: НАВИГАЦИЯ BMW':'GPS: ДАННЫЕ BMW';
 if(fix.warningAccuracyState==='degraded'&&require('./gps-quality').current(fix,now)&&fix.accuracyM<=35)return gpsMessage('degraded');
 if(!Number.isFinite(fix.accuracyM)||fix.accuracyM<=0||fix.accuracyM>=15)return gpsMessage('unreliable');
 if(![fix.lat,fix.lon,fix.speedKmh].every(Number.isFinite)||Math.abs(fix.lat)>90||Math.abs(fix.lon)>180||fix.speedKmh<0||fix.speedKmh>350)return gpsMessage('unreliable');
 return 'GPS: СИГНАЛ ПОЛУЧЕН';
}
module.exports={warningRange,baseWarningRange,isSpeeding,gpsHealth,MAX_WARNING_RANGE_M,APPROACH_SECONDS};
