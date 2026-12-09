'use strict';
const assert=require('assert');
const {drawTrail}=require('../apps/aurelm_speed_camera_warning/road-line');
const p=(x,y)=>({lon:x/111320,lat:y/111320});
const project=q=>[Math.round(q.lon*111320),Math.round(q.lat*111320)];
const track=[p(3,30),p(3,23),p(3,23),p(10,16),p(20,16)];
function lines(points,center,clip=(a,b)=>[a,b]){
 const result=[];
 drawTrail(points,center,project,clip,(a,b,w,c)=>result.push([a,b,w,c]));
 return result;
}
const path=lines(track,p(24,16));
assert.deepStrictEqual(path.map(s=>s.slice(0,2)),[
 [[3,30],[3,23]],[[3,23],[10,16]],[[10,16],[20,16]],[[20,16],[24,16]]
]);
assert(path.every(s=>s[2]===5&&s[3]===path[0][3]));
assert.equal(lines(track,p(20,16)).length,3);
assert.equal(lines(track,p(500,16)).length,3);
assert.equal(lines(track,p(24,16),()=>null).length,0);
assert.equal(lines([track[0]],p(3,30)).length,0);
console.log('PASS continuous measured trail, turn, duplicate fixes, cursor, clipping and GPS jump');
