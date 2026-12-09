'use strict';
const assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path');
const base='../apps/aurelm_speed_camera_warning/';
const {CoordinateEditor,parse}=require(base+'coordinate-editor');
const {LocalCameraStore,validateCamera}=require(base+'local-camera-store');
const {MapcamWarnings}=require(base+'mapcam-warnings');
const {selectRadar}=require(base+'notification-session');
const {forecastLine}=require(base+'road-line');
assert.deepStrictEqual(parse(['-90','180','359']),{lat:-90,lon:180,headingDeg:359});
for(const row of [['','37',''],['-90.00000001','37',''],['2','-181',''],['1','2','360'],['1','2','-1'],['1.123456789','0','']])assert(parse(row).error);
let result;
const e=new CoordinateEditor(()=>{},v=>{result=v;});
e.open(null);e.input('apply');assert(e.error&&e.field===0);
for(const k of ['sign','dot','2','erase','5','field-1','1','8','0','apply'])e.input(k);
assert.deepStrictEqual(result,{lat:-0.5,lon:180,headingDeg:null});
e.open({manual:true,lat:0,lon:100,headingDeg:0});assert.deepStrictEqual(e.values,['0','100','0']);
e.input('clear');e.input('cancel');assert.strictEqual(result,null);
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'speedcam-coords-'));
try{
 const c={manual:true,id:'local-test1',type:'Камера скорости',limit:60,lat:55,lon:37,direction:'forward',headingDeg:0};
 const store=new LocalCameraStore(tmp);
 assert.throws(()=>validateCamera(Object.assign({},c,{headingDeg:360})));
 store.add(c);
 const saved=new LocalCameraStore(tmp).load()[0];
 assert(saved.manual&&saved.mapcamApproachHeadingDeg===0&&saved.road===null);
 const now=Date.now();
 const fix=(d,t)=>({lat:55-d/111320,lon:37,headingDeg:d>0?0:180,speedKmh:72,accuracyM:5,timeMs:t});
 function approach(cam,sign){
  const engine=new MapcamWarnings();
  engine.update(fix(sign*320,now-1000),[cam],now-1000);
  return engine.update(fix(sign*300,now),[cam],now).some(ev=>ev.type==='camera');
 }
 assert(approach(saved,1));assert(!approach(saved,-1));
 const both=validateCamera(Object.assign({},c,{direction:'both',headingDeg:null}));
 assert(approach(both,1)&&approach(both,-1));
 const f=fix(300,now);
 assert.strictEqual(selectRadar(null,[saved],f,0,null).camera.id,c.id);
 const road={segments:[{start:0,length:300,a:f,b:c}],hit:()=>({distanceM:300})};
 assert.strictEqual(forecastLine(f,road,null,[saved],{},{},null).target,c.id);
 road.hit=()=>null;
 assert.strictEqual(selectRadar(null,[saved],f,0,null,null,road),null);
 assert(store.remove(c.id));assert.deepStrictEqual(new LocalCameraStore(tmp).load(),[]);
}finally{
 const file=path.join(tmp,'user-cameras.json');
 if(fs.existsSync(file))fs.unlinkSync(file);
 fs.rmdirSync(tmp);
}
console.log('PASS coordinate input, validation, persistence, approach direction, warnings, radar and map line');
