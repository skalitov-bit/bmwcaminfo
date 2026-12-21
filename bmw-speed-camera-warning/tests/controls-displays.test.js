'use strict';
// Supply the staged app directory containing the pinned kit.
const path=require('path'),assert=require('assert');
const root=path.resolve(process.argv[2]||path.join(__dirname,'../apps/aurelm_speed_camera_warning'));
const load=name=>require(path.join(root,name));
const {Canvas}=load('kit/canvas'),{Recorder,play,atlasList}=load('kit/record');
const {drawCentralAlert}=load('central-alert'),{CameraClusterOutput}=load('cluster-output');
const controls=load('control-intro');
const camera={id:'both',mapcamTypeCode:1,controlMask:13,limit:60,camera_model:'СТРЕЛКА'};
function mainImage(event,now,gpu=true,w=850){
 const h=Math.ceil(w*174/1456);
 const cv=gpu?new Recorder(w,h):new Canvas(w,h);
 drawCentralAlert(cv,event,80,{x:0,y:0,w},now);
 return gpu?play(cv.words(),new Canvas(w,h)):cv;
}
// Measure the actual red rims, including their transparent sprite margins.
function checkSigns(cv,count,hasLimit){
 const k=cv.w/1456;
 for(let slot=0;slot<=3;slot++){
  const cx=(944-124*slot)*k,cy=87*k;
  let l=cv.w,r=-1,t=cv.h,b=-1;
  for(let y=0;y<cv.h;y++)for(let x=Math.floor(cx-60*k);x<cx+60*k;x++){
   const i=(y*cv.w+x)*4;
   if(Math.abs(y-cy)>60*k||cv.d[i]<150||cv.d[i+1]>100||cv.d[i+2]>100)continue;
   l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
  }
  if(slot===0?!hasLimit:slot>count){assert.equal(r,-1,'No placeholder rings');continue;}
  assert(Math.abs(r-l+1-108*k)<2&&Math.abs(b-t+1-108*k)<2,'Match speed sign diameter');
  assert(Math.abs((r+l+1)/2-cx)<1&&Math.abs((b+t+1)/2-cy)<1,'Aligned rim centres');
 }
}
module.exports={mainImage,camera,Canvas,CameraClusterOutput,load};
if(require.main===module){
 let clock=5000;
 const output=new CameraClusterOutput({mode:'off',now:()=>clock});
 const e={camera,distanceM:300,speedKmh:60,type:'camera'};
 const same=(a,b)=>Buffer.from(a.d).equals(Buffer.from(b.d));
 output.show(e);
 assert.equal(output.current.controlStartedAt,clock);
 const hold=mainImage(output.current,clock);
 assert(hold.d.some(v=>v));
 const count=atlasList.length;
 clock=5020;
 output.show(e);assert.equal(output.current.controlStartedAt,5000);
 for(const ms of [99,165,231,297,363,429]){
  clock=5000+ms;
  const frozen=Object.assign({},output.current,{controlStartedAt:clock});
  assert(same(mainImage(frozen,clock),mainImage(output.current,clock)),'Static controls at identical gradient phase');
  const png=mainImage(output.current,clock,false);
  assert(png.d.some(v=>v));
 }
 assert.equal(atlasList.length,count,'No per-frame atlas registrations');
 clock=5480;
 const staticEvent=Object.assign({},output.current,{controlStartedAt:null});
 for(const gpu of [false,true]){
  assert(same(mainImage(output.current,clock,gpu),mainImage(staticEvent,clock,gpu)));
  assert(same(mainImage(Object.assign({},e,{controlStartedAt:clock}),clock,gpu),mainImage(staticEvent,clock,gpu)));
 }
 output.show(e);clock=7400;
 assert(!controls.sample(output.current,clock));
 output.updateDistance(247,false);assert.equal(output.current.distanceM,247);
 for(let bits=0;bits<=7;bits++){
  const count=[1,2,4].filter(flag=>bits&flag).length;
  for(const gpu of [false,true]){
   const point={id:'radar',mapcamTypeCode:13,controlMask:(bits&1)|((bits&6)<<1)};
   // Measure the visible rim after compositing the soft edge over the radar.
   const surface=(gpu?new Recorder(600,190):new Canvas(600,190)).clear(load('screen-style').colors.panel);
   load('control-canvas').radarSigns(surface,point,300,95);
   const img=gpu?play(surface.words(),new Canvas(600,190)):surface;
   const groups=[];
   for(let x=0;x<600;x++)for(let y=0;y<190;y++){
    const i=4*(y*600+x);
    if(img.d[i]<140||img.d[i+1]>100||img.d[i+2]>100)continue;
    const prev=groups[groups.length-1];
    if(!prev||x>prev.right+1)groups.push({left:x,right:x});else prev.right=x;
    break;
   }
   assert.equal(groups.length,count,'Radar must show only controls present in the record');
   groups.forEach(g=>assert(Math.abs(g.right-g.left+1-168)<=2,'168 px radar sign'));
   groups.forEach((g,i)=>assert(Math.abs((g.left+g.right+1)/2-(300+(i-(count-1)/2)*192))<=1));
  }
  if(!bits)continue;
  for(const gpu of [true,false])for(const w of [850,1456])for(const limit of [60,null]){
   const test=Object.assign({},e,{camera:{id:'types'+bits,mapcamTypeCode:13,limit,controlMask:(bits&1)|((bits&6)<<1)},controlStartedAt:0});
   const first=mainImage(test,0,gpu,w);
   assert(same(first,mainImage(test,2400,gpu,w)),'No control animation on the central display');
   checkSigns(first,count,limit!==null);
  }
 }
 output.show(Object.assign({},e,{camera:Object.assign({},camera,{id:'next'})}));
 output.clear();assert(!output.current);
 for(const code of [20,22,102]){
  output.show({camera:{mapcamTypeCode:code,id:'test'+code,controlMask:13},distanceM:200});
  assert.equal(controls.sample(output.current,clock),null);
  mainImage(output.current,clock);mainImage(output.current,clock,false);
 }
 output.close();
 console.log('PASS central GPU/PNG, static signs, radar, live metres, clear');
}
