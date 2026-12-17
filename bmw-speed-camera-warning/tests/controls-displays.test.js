'use strict';
// Supply the staged app directory containing the pinned kit.
const path=require('path'),assert=require('assert');
const root=path.resolve(process.argv[2]||path.join(__dirname,'../apps/aurelm_speed_camera_warning'));
const load=name=>require(path.join(root,name));
const {Canvas}=load('kit/canvas'),{Recorder,play,atlasList}=load('kit/record');
const {drawCentralAlert}=load('central-alert'),{CameraClusterOutput}=load('cluster-output');
const {RadarWidget}=load('radar-widget'),controls=load('control-intro');
const camera={id:'both',mapcamTypeCode:1,controlMask:13,limit:60,camera_model:'СТРЕЛКА'};
function widget(big){
 const frames=[],labels={};
 const transport={ready:true,instances:()=>[{visible:true,spawnId:1,big}],
  set:(_,n,s)=>{labels[n]=s;},image:(_,cv)=>frames.push(cv)};
 return {frames,labels,transport,radar:new RadarWidget(transport)};
}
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
function checkMapSigns(cv,count,hasLimit){
 const red=(x,y)=>{
  const i=(y*cv.w+x)*4;
  return cv.d[i]>150&&cv.d[i+1]<100&&cv.d[i+2]<100;
 };
 const columns=[];
 for(let x=0;x<cv.w;x++){
  for(let y=144;y<cv.h;y++)if(red(x,y)){
   const last=columns[columns.length-1];
   if(!last||last.right<x-1)columns.push({left:x,right:x,top:y,bottom:y});
   else{last.right=x;last.top=Math.min(last.top,y);last.bottom=Math.max(last.bottom,y);}
  }
 }
 assert.equal(columns.length,count,'Only active controls appear below the banner');
 columns.forEach(({left,right,top,bottom},i)=>{
  assert(Math.abs(right-left+1-72)<=1&&Math.abs(bottom-top+1-72)<=1,'72 px map sign');
  assert(Math.abs((left+right+1)/2-(384+(i-(count-1)/2)*86))<=.5,'Centred row');
  assert(Math.abs((top+bottom+1)/2-184)<=.5,'Aligned below banner');
 });
 assert.equal(red(567,96),hasLimit,'Limit remains in the header');
 for(let y=52;y<140;y++)for(let x=120;x<210;x++)assert(!red(x,y),'No animated badges on the camera');
}
function checkWidgetSizes(){
 const camera3=Object.assign({},camera,{limit:120});
 const current={camera:camera3,distanceM:1000,speedKmh:145,type:'speeding'};
 const output={current,blinkTimer:1,blinkOpacity:1};
 const map=widget(true),radar=widget(true);
 const state=()=>({position:null,track:[],cameras:[],store:{}});
 const latest=w=>w.frames[w.frames.length-1];
 for(const [fit,side] of [['small',78],['medium',60],['large',38]]){
  map.radar.update(output,true,145,state,fit);
  radar.radar.update(output,true,145,null,fit);
  for(const w of [map,radar]){
   const cv=latest(w);
   assert.equal(cv.w,768);assert.equal(cv.h,532);
   let count=0;
   for(let y=0;y<cv.h;y++)for(let x=0;x<cv.w;x++){
    const i=4*(y*cv.w+x);
    if(w===map?cv.d[i]<100:!cv.d[i+3])continue;
    assert(x>=side*2&&x<768-side*2&&(w===map?y>=44&&y<230:y>=144&&y<424),'Content clipped at '+fit);
    count++;
   }
   assert(count>7000,'Empty '+fit);
  }
  assert.equal(latest(map).d[(72*768+side*2)*4],11);
  const on=latest(radar);
  output.blinkOpacity=0;radar.radar.update(output,true,145,null,fit);
  const off=latest(radar);
  const g=load('cluster-output').fullHud.layout,k=(768-side*4)/280;
  const cx=384+(g.signX-g.center)*k,cy=Math.round(288-58*k)+g.signY*k;
  let changed=0;
  for(let i=3;i<on.d.length;i+=4)if(on.d[i]!==off.d[i]){
   const p=(i-3)/4,r=Math.hypot(p%768+.5-cx,Math.floor(p/768)+.5-cy);
   assert(Math.abs(r-34*k)<k+2,'Pulse stays concentric');changed++;
  }
  assert(changed>100);
  output.blinkOpacity=1;
 }
 assert.equal(map.frames.length,3,'Changing fit redraws the same alert at rest');
}
function checkHiddenWidget(){
 const slots=[{visible:false,spawnId:1,big:true},{visible:false,spawnId:2,big:false}];
 const frames=[],cells={},timing={png:0};
 const w=new RadarWidget({ready:true,instances:()=>slots,timing,
  image:(id,cv)=>{if(id===1){frames.push(cv);timing.png+=75;}},
  set:(id,k,v)=>{if(id===2)cells[k]=v;}});
 const saved=Date.now;
 let now=10000;
 Date.now=()=>now;
 try{
  const output={current:{camera,distanceM:500,stripeStartM:500}};
  const update=()=>w.update(output,true,60,null);
  update();assert.equal(frames.length,1);assert.equal(cells.TextTitle,'500 m');
  now+=200;output.current.distanceM=250;update();assert.equal(frames.length,1);
  now+=2800;update();assert.equal(frames.length,2);assert.equal(cells.TextTitle,'250 m');
  slots.forEach(i=>{i.visible=true;});
  now+=100;output.current.distanceM=0;update();assert.equal(frames.length,2);
  assert.equal(cells.TextTitle,'0 m','Native text independent of PNG budget');
  output.current=null;update();assert.equal(frames.length,3,'Clear immediately');
  assert.equal(cells.TextTitle,'60 km/h');
 }finally{Date.now=saved;}
}
function checkHomeWidgets(){
 const slots=[{visible:true,big:false,spawnId:1},{visible:true,big:true,spawnId:2}];
 const frames={},cells={},sent=[];
 let change;
 const radar=new RadarWidget({ready:true,instances:()=>slots,onChange:fn=>{change=fn;},
  set:(id,name,value)=>{cells[id+name]=value;sent.push(id);},image:(id,cv)=>{frames[id]=cv;}});
 const position={lat:55.75,lon:37.62};
 const store={ensure:()=>Promise.resolve()};
 const state=()=>({position,heading:0,scale:.18,live:true,cameras:[],track:[],store});
 const current={camera,distanceM:300,type:'camera'};
 const output={current:null};
 const saved=Date.now;
 let now=10000;
 Date.now=()=>now;
 try{
  radar.update(output,true,0,state);
  assert.equal(cells['1TextTitle'],'0 km/h');
  assert.equal(cells['1TextInfo'],'Radar');
  const idle=frames[2];
  output.current=current;
  radar.update(output,true,60,state);
  assert.equal(cells['1TextTitle'],'300 m');
  assert.equal(cells['1TextInfo'],'60 km/h');
  assert.equal(cells['2TextInfo'],'');
  assert.equal(frames[1].w,210);assert.equal(frames[1].h,210);
  assert(cells['1GraphicReplacementVisible']);assert(cells['2Map_Visible']);
  assert.strictEqual(cells['2MapReplacement_Visible'],false);
  assert(!('1Map_Visible' in cells));
  // Keep map alerts inside the upper zone and clear of the vehicle arrow.
  const alert=frames[2];
  for(let y=0;y<532;y++)for(let x=0;x<768;x++){
   if(x>=120&&x<648&&y>=52&&y<234)continue;
   const i=(y*768+x)*4;
   for(let c=0;c<4;c++)assert.equal(alert.d[i+c],idle.d[i+c]);
  }
  cells['1TextInfo']='';sent.length=0;
  now+=200;current.distanceM=250;
  radar.update(output,true,60,state);
  assert.deepEqual(sent,[1]);assert.equal(cells['1TextTitle'],'250 m');
  now+=4800;
  radar.update(output,true,60,state);
  assert.equal(cells['1TextInfo'],'60 km/h','Retry lost text even while metres change');
  slots[0].big=true;slots[1].big=false;change('resized');
  radar.update(output,true,60,state);
  assert.equal(cells['2TextTitle'],'250 m');
  assert.equal(cells['1TextTitle'],'');
  assert(frames[1]);
  radar.update(output,true,60,null);
  for(let y=0;y<532;y++)for(let x=0;x<768;x++){
   if(frames[1].d[(y*768+x)*4+3])assert(x>=120&&x<648&&y>=144&&y<424,'Full radar stays visible');
  }
 }finally{Date.now=saved;}
}
async function checkWidgetRoads(){
 const position={lat:55.751,lon:37.62};
 const store={reader:null,ensure:()=>Promise.resolve()};
 const state=()=>({position,heading:0,scale:.0725,live:true,cameras:[],track:[],store});
 const w=widget(true),out={current:null};
 const saved=Date.now;
 let now=10000;
 Date.now=()=>now;
 try{
  w.radar.update(out,true,0,state);
  assert.equal(w.radar.map.lastMap.segments,0);
  // A minor road visible at 1x on the full map must survive the 1/2 scale projection.
  const row=[5,'',0,0,0,0,[37610000,55745000,37630000,55756000]];
  store.reader={file:'test',version:1,contains:()=>true,rows:[row]};
  store.readerId='region';
  await Promise.resolve();
  now+=100;
  w.radar.update(out,true,0,state);
  assert.equal(w.frames.length,2,'Refresh a stationary frame after async map load');
  assert.equal(w.radar.map.lastMap.segments,1);
  assert.equal(w.radar.map.lastMap.region,'region');
  store.reader.rows=[];store.reader.version++;
  now+=300;
  w.radar.update(out,true,0,state);
  assert.equal(w.radar.map.lastMap.segments,0);
  assert(!Buffer.from(w.frames[1].d).equals(Buffer.from(w.frames[2].d)),'Removing roads changes the bitmap');
  // The closest street is last in the input, after 1200 peripheral segments.
  const distant=[5,'',0,0,0,0,[37590000,55751000,37590000,55754000]];
  const nearby=[5,'',0,0,0,0,[37620000,55751000,37620000,55754000]];
  store.reader.rows=Array(1200).fill(distant).concat([nearby]);store.reader.version++;
  now+=400;w.radar.update(out,true,0,state);
  assert(w.radar.map.lastMap.limited);
  assert.equal(w.radar.map.lastMap.segments,1200);
  assert(w.radar.map.roads.lines.some(l=>Math.abs(l[0]-192)<1),'Render the nearest street before the periphery');
  assert.strictEqual(store.reader.rows[0],distant);
  w.radar.map.reset();
  assert.equal(w.radar.map.lastMap.region,'region','Keep diagnostics after leaving the home screen');
  const Renderer=load('city-map-renderer').CityMapRenderer;
  const full=new Renderer(),tile=new Renderer(true);
  for(const zoom of [.55,.75,1,1.25,1.6,2,2.5]){
   assert.equal(full.maxKind(.145*zoom),tile.maxKind(.145*zoom*.5));
  }
 }finally{Date.now=saved;}
}
module.exports={widget,mainImage,camera,Canvas,CameraClusterOutput,load};
if(require.main===module){
 checkHomeWidgets();checkWidgetSizes();checkHiddenWidget();
 let clock=5000;
 const output=new CameraClusterOutput({mode:'off',now:()=>clock});
 const e={camera,distanceM:300,speedKmh:60,type:'camera'};
 const map=widget(true),radar=widget(true),small=widget(false);
 let reads=0;
 const state=()=>{reads++;return {position:null,track:[],cameras:[],store:{}};};
 const latest=w=>w.frames[w.frames.length-1];
 const same=(a,b)=>Buffer.from(a.d).equals(Buffer.from(b.d));
 const update=ms=>{
  clock=5000+ms;
  for(const w of [map,radar,small])w.radar.update(output,true,60,w===map?state:null);
 };
 output.show(e);
 assert.equal(output.current.controlStartedAt,clock);
 update(0);
 const m0=latest(map),r0=latest(radar);
 assert(m0&&r0);assert.equal(small.labels.TextTitle,'300 m');assert.equal(small.frames.length,1);
 const hold=mainImage(output.current,clock);
 assert(hold.d.some(v=>v));
 const count=atlasList.length;
 update(20);assert.equal(map.frames.length,1);assert.equal(radar.frames.length,1);
 output.show(e);assert.equal(output.current.controlStartedAt,5000);
 for(const ms of [99,165,231,297,363,429]){
  update(ms);
  assert.strictEqual(latest(map),m0,'Map is not repainted on animation ticks');
  assert(!same(r0,latest(radar)),'Radar still animates at stationary distance');
  const frozen=Object.assign({},output.current,{controlStartedAt:clock});
  assert(same(mainImage(frozen,clock),mainImage(output.current,clock)),'Static controls at identical gradient phase');
  const png=mainImage(output.current,clock,false);
  assert(png.d.some(v=>v));
 }
 assert.equal(atlasList.length,count,'No per-frame atlas registrations');
 assert(reads<radar.frames.length,'Badge animation reuses the map');
 update(480);
 const settled=[latest(map),latest(radar)];
 const staticEvent=Object.assign({},output.current,{controlStartedAt:null});
 for(const gpu of [false,true]){
  assert(same(mainImage(output.current,clock,gpu),mainImage(staticEvent,clock,gpu)));
  assert(same(mainImage(Object.assign({},e,{controlStartedAt:clock}),clock,gpu),mainImage(staticEvent,clock,gpu)));
 }
 output.show(e);update(2400);
 assert(!controls.sample(output.current,clock));
 for(const [index,w] of [map,radar].entries()){
  const fresh=widget(true);
  fresh.radar.update(output,true,60,index===0?state:null);
  assert(same(settled[index],latest(fresh))&&same(settled[index],latest(w)),'Settled frame equals fresh draw');
 }
 output.updateDistance(247,false);update(2450);
 assert(!same(settled[0],latest(map))&&!same(settled[1],latest(radar)),'Both widgets update live metres');
 const probe=widget(true);
 for(let bits=0;bits<=7;bits++){
  const count=[1,2,4].filter(flag=>bits&flag).length;
  for(const limit of [60,null]){
   const point={id:'same',mapcamTypeCode:13,limit,controlMask:(bits&1)|((bits&6)<<1)};
   const current=Object.assign({},e,{camera:point,controlStartedAt:0});
   probe.radar.update({current,now:()=>0},true,60,state);
   checkMapSigns(latest(probe),count,limit!==null);
  }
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
 probe.radar.update({current:null},true,60,state);
 checkMapSigns(latest(probe),0,false);
 output.show(Object.assign({},e,{camera:Object.assign({},camera,{id:'next'})}));
 update(2450);assert(same(m0,latest(map))&&same(r0,latest(radar)));
 output.clear();update(2600);assert(!same(latest(map),m0)&&!same(latest(radar),r0));
 for(const code of [20,22,102]){
  output.show({camera:{mapcamTypeCode:code,id:'test'+code,controlMask:13},distanceM:200});
  assert.equal(controls.sample(output.current,clock),null);
  mainImage(output.current,clock);mainImage(output.current,clock,false);
 }
 output.close();
 checkWidgetRoads().catch(e=>{console.error(e);process.exitCode=1;});
 console.log('PASS central GPU/PNG, centred static map signs, radar animation, off mode, live metres, navigation icon and text, clear, cache and restart');
}
