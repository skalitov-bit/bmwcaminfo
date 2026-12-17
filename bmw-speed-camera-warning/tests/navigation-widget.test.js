'use strict';
// node tests/navigation-widget.test.js <extracted source/javascript>
// Exercise the actual packaged PNG queue, with BMW asset registration simulated.
const fs=require('fs'),path=require('path'),assert=require('assert'),vm=require('vm');
const root=path.resolve(process.argv[2]);
const spec=require(path.join(root,'kit/app-spec.json')).startWidget;
const {RadarWidget}=require(path.join(root,'radar-widget'));
const kit=fs.readFileSync(path.join(root,'kit/mgu.js'),'utf8');
const writes=[],cells={},files=new Map(),assets=[],callbacks={};
let fail='',delay=null,failPNG=false;
const bundle={
 async createResourceHandles(list){
  if(failPNG)throw Error('PNG unavailable');
  if(delay)await new Promise(r=>{delay=r;});
 },
 getResourceHandle:f=>f,
 async destroyResourceHandles(filesToRemove){filesToRemove.forEach(f=>files.delete(f));}
};
const comp={
 spawnedInstances:{1:{widgetSize:1},2:{widgetSize:2}},
 on:(event,fn)=>{callbacks[event]=fn;},getResourceBundle:()=>bundle,
 async setValue(id,name,value,type){
  writes.push([id,name,type]);
  if(type==='Asset'){
   if(fail===name)return false;
   if(fail==='all')throw Error('unsupported asset');
   const data=files.get(value);
   assert.equal(data.toString('ascii',1,4),'PNG');
   assets.push([id,name,data.readUInt32BE(16),data.readUInt32BE(20)]);
  }
  cells[id+name]=value;
 }
};
const Widget=vm.runInNewContext(kit.slice(kit.indexOf('class Widget {'),kit.indexOf('/* ---------------- generic settings'))+
 kit.slice(kit.indexOf('function widgetText('),kit.indexOf('/* ---------------- run ----------------'))+'\nWidget',{
 Buffer,path,SPEC:{id:'test'},RHMI_RES:'res',RUN_TAG:'test',log:{info(){},warn(){}},
 fs:{writeFileSync:(file,bytes)=>files.set(file,bytes),renameSync:(from,to)=>{files.set(to,files.get(from));files.delete(from);}}
});
async function run(){
 assert.equal(spec.layout,'LT_Table_MapWidget');
 const w=new Widget(spec),radar=new RadarWidget(w);
 w.attach({getByName:()=>comp});
 const camera={id:'a',mapcamTypeCode:1,limit:60,controlMask:13};
 const state=()=>({position:{lat:55.751,lon:37.62},heading:0,scale:.18,live:true,cameras:[],track:[],store:{ensure:()=>Promise.resolve()}});
 const output={current:{camera,distanceM:300,type:'speeding'}};
 let now=10000;
 Date.now=()=>now;
 const update=()=>{now+=1100;radar.update(output,true,82,state);};
 const drain=()=>Promise.all(Object.keys(w._img).map(id=>w._img[id].busy));
 update();await drain();
 assert.deepEqual(assets,[[1,'GraphicReplacement',210,210],[2,'Map',768,532]]);
 assert.equal(cells['1TextTitle'],'300 m');assert.equal(cells['1TextInfo'],'60 km/h  !');
 assert.strictEqual(cells['1GraphicReplacementVisible'],true);
 assert.strictEqual(cells['2Map_Visible'],true);
 assert(!writes.some(x=>x[0]===1&&x[1]==='Map_Visible'));
 assert(!writes.some(x=>/IconDR|BackgroundImage1|TextCam|Progress|TextRecordings/.test(x[1])));
 const n=writes.length;
 update();await drain();assert.equal(writes.length,n,'deduplicate at rest');
 fail='Map';output.current.distanceM=200;update();await drain();
 assert.equal(assets[assets.length-1][1],'MapReplacement_Graphic');
 assert.strictEqual(cells['2Map_Visible'],false);
 assert.strictEqual(cells['2MapReplacement_Visible'],true);
 fail='all';output.current.distanceM=100;update();await drain();
 assert.equal(cells['2TextTitle'],'100 m');assert.strictEqual(cells['1GraphicReplacementVisible'],false);
 assert.strictEqual(cells['2MapReplacement_Visible'],false);
 assert.equal(radar.nav.report().assets.large,'text');
 fail='';output.current.distanceM=0;update();await drain();
 assert.equal(cells['2TextTitle'],'');assert.strictEqual(cells['1GraphicReplacementVisible'],true);
 output.current=null;output.gpsStatus='lost';update();await drain();
 assert.equal(cells['1TextTitle'],'GPS: LOST');
 assert.strictEqual(cells['1GraphicReplacementVisible'],false);
 failPNG=true;output.gpsStatus=null;update();await drain();
 assert.equal(cells['2TextTitle'],'82 km/h');
 assert(radar.nav.report().assets.lastError.includes('PNG unavailable'));
 failPNG=false;
 // A late large PNG must not be sent to a spawn resized to small.
 comp.spawnedInstances={2:{widgetSize:2}};
 callbacks.resize({spawnId:2});
 delay=true;update();assert.equal(typeof delay,'function');
 const release=delay;delay=null;
 const count=assets.length;
 comp.spawnedInstances[2].widgetSize=1;callbacks.resize({spawnId:2});
 update();release();await drain();
 assert.deepEqual(assets.slice(count),[[2,'GraphicReplacement',210,210]]);
 assert.equal(cells['2Map'],'sc-empty.png');
 assert.equal(cells['2TextTitle'],'82 km/h');
 assert.strictEqual(cells['2GraphicReplacementVisible'],true);
 console.log('PASS packaged navigation widget: native cells, PNGs, deduplication, fallback, GPS, resize during upload');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
