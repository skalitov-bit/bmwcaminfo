'use strict';
// A/B harness for two extracted, trusted local SpeedCAM packages. Exercise
// their actual drawMap bodies against identical preloaded roads and poses.
const fs=require('fs'),path=require('path'),assert=require('assert'),Module=require('module');
const before=path.resolve(process.argv[2]),after=path.resolve(process.argv[3]),map=path.resolve(process.argv[4]);
const {CityRoads}=require(after+'/city-roads'),{viewportBounds}=require(after+'/city-map-renderer');
const center={lat:55.757,lon:37.615,heading:0},area={x:266,y:14,w:850,h:504};
const rows=Array.from({length:500},(_,id)=>({id,lat:center.lat+((id*71)%499-80)/31000,lon:center.lon+((id*41)%499-250)/10000,limit:id%2?60:40}));
function load(root,reader){
 const filename=path.join(root,'speedcam-main.js'),src=fs.readFileSync(filename,'utf8');
 const body=src.slice(src.indexOf(' const txt=style.text;'),src.indexOf(' function mapControl(command)'));
 assert(body.includes('function drawMap('));
 const m=new Module(filename,module);m.filename=filename;m.paths=Module._nodeModulePaths(root);
 m._compile(`'use strict';
 const {Recorder}=require('./kit/record'),style=require('./screen-style'),C=style.colors;
 const {frameProjector,clipSegment}=require('./map-projection'),{viewportBounds,CityMapRenderer}=require('./city-map-renderer');
 const {drawTrail}=require('./road-line'),cityRoadRenderer=new CityMapRenderer();
 const monotonicMs=require('./ring-pulse').monotonicMs;
 const updated=${root===after};
 const cameraLayer=updated&&new (require('./map-layers').CameraLayer)();
 const graphics=updated&&new (require('./graphics-performance').GraphicsPerformance)();
 const city='russia',mapPreview=null,zoom=2.5,gpsTrack=[],fix={},mapcamFreshFix=()=>true;
 const vehicleSpeed={snapshot:()=>null},approachTrajectory={value:()=>null},notificationSession={current:null};
 const ZOOM_BUTTONS=[{x:1036,y:366}],mapHintUntil=0;
 let viewportKey=null,viewportTime=0,mapPulseVisible=false;
 module.exports=(reader,MAP,center,rows)=>{
  const cityMaps={reader,generation:1,ensure(){}},mapOrientation={position:center,heading:0},mapMotion={sample:()=>pose};
  let pose;
  ${body}
  const cv=new Recorder(1600,520);
  return {draw(c){pose=c;cv.reset();drawMap(cv,{rows,camera:null,line:null});return cv.words().length;},
   stats(){return {segments:cityRoadRenderer.lines.length,counts:graphics&&graphics.report().counts};}};
 };
 `,filename);
 return m.exports(reader,area,center,rows);
}
async function run(){
 const reader=await new CityRoads(map).open();
 await reader.ensure(center,6500,viewportBounds(center,.3625,0,area,true));
 assert(reader.rows.length);
 const a=load(before,reader),b=load(after,reader),n=250;
 const positions=Array.from({length:n},(_,i)=>({lat:center.lat+i*60/3.6/25/111320,lon:center.lon,heading:0}));
 function trial(engine){
  const t=process.hrtime();let words=0;
  for(const p of positions)words+=engine.draw(p);
  const elapsed=process.hrtime(t);
  return {ms:(elapsed[0]*1000+elapsed[1]/1e6)/n,words};
 }
 trial(a);trial(b);
 const one=[],two=[];
 for(let i=0;i<7;i++){
  const order=i%2?[a,b]:[b,a];
  for(const e of order)(e===a?one:two).push(trial(e));
 }
 const median=x=>x.sort((u,v)=>u.ms-v.ms)[3];
 const old=median(one),now=median(two);
 assert(a.stats().segments>0&&b.stats().segments>0);
 console.log(JSON.stringify({node:process.version,scenario:'60 km/h, 500 simulated pins, 250 poses per pass, median of 7 passes, JS drawMap only',
  loaded:reader.rows.length,segments:b.stats().segments,old,now,reductionPct:Math.round((1-now.ms/old.ms)*100),hits:b.stats().counts.roadHits}));
 reader.close();
}
run().catch(e=>{console.error(e);process.exitCode=1;});
