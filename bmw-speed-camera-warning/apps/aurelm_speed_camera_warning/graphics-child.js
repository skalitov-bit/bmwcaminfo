'use strict';
// Deliberately no kit/mgu, GPS subscription, database updater or output service.
const {Recorder,play,rampList,layerById}=require('./kit/record');
const {alignPage,SoftwareFrames}=require('./kit/responsive-display');
const {CityMapStore}=require('./city-map-store');
const {viewportBounds}=require('./city-map-renderer');
const {MapScene}=require('./map-scene');
const {encode,decode}=require('./graphics-view');
const i18n=require('./i18n');

// Only reuse the read side of the regional selector. Running the constructor
// here would start storage maintenance and clean up downloads in progress.
class Viewport {
 constructor(){
  this.storage={path:e=>e.file,readable:()=>true};
  this.generation=0;this.installed={};
 }
 choose(p){return CityMapStore.prototype.choose.call(this,p);}
 resetReader(){CityMapStore.prototype.resetReader.call(this);}
 change(){}
 retryStorage(){}
 async load(files,p,scale,h,area,located,anchor){
  const key=JSON.stringify(files);
  if(this.key!==key){this.resetReader();this.key=key;this.installed=files;this.checked=null;}
  if(!p||!Object.keys(files).length)return null;
  const now=Date.now();
  const wanted=[p.lat,p.lon,scale,h,area.h,located,anchor&&anchor.lat,anchor&&anchor.lon].join('/');
  if(wanted!==this.checked||now-this.at>=1000){
   this.checked=wanted;this.at=now;this.lastError='';
   await CityMapStore.prototype.ensure.call(this,p,6500,viewportBounds(anchor||p,scale,h,area,located));
  }
  return this.reader;
 }
}
const scene=new MapScene(),roads=new Viewport(),software=new SoftwareFrames();
const texture=require('./road-texture');
let page,candidates,region;
async function map(d){
 const s=d.state;
 const source=s.source;
 region=texture.plan(s,s.textureSide,region);
 // Keep one reader. A regional border switches back to the real GPS anchor.
 if(region&&roads.reader&&!roads.reader.contains(source))region=texture.plan(s,s.textureSide,null);
 const reader=region?await roads.load(d.files,source,s.scale,0,region.area,false,region.anchor):
  await roads.load(d.files,source,s.scale,s.located?s.sourceHeading:0,s.MAP,s.located);
 const visible=reader&&reader.contains(s.center)?reader:null;
 const cached=texture.binding(region,visible);
 if(!page||page.textScale!==d.scale||!!page.pixelAligned!==!!d.aligned)page=new Recorder(1600,520,{textScale:d.scale});
 page.reset();
 if(d.aligned)alignPage(page,{ox:d.x,oy:d.y});
 const stats={counts:{roadHits:0,cameraHits:0,roadReplays:0},stage(k,v){this[k]=v;}};
 const pulse=scene.draw(page,s,visible,stats,undefined,cached);
 return Object.assign(encode(page),stats,{pulse,segments:cached?cached.image.segments:scene.roads.lines.length,roadError:roads.lastError});
}
function png(d){
 const cv=software.canvas(d.w,d.h);
 for(const ramp of d.ramps)rampList[ramp[0]]=ramp[1];
 for(const l of d.layers)if(!layerById.has(l.id)){
  layerById.set(l.id,{w:l.w,h:l.h,words:decode(l).words});
 }
 play(decode(d).words,cv);
 return software.image(cv,d.screen,out=>({png:out.png().toString('base64')}));
}
async function render(kind,data){
 if(kind==='map'&&data.state&&data.state.selection){
  const selection=data.state.selection;
  if(selection.rows===null)selection.rows=candidates;
  else candidates=selection.rows;
 }
 if(data.lang)i18n.setLanguage(data.lang);
 if(kind==='map')return map(data);
 if(kind==='png')return png(data);
 throw Error('Unknown surface');
}
function listen(){
 process.once('disconnect',()=>process.exit(0));
 process.on('message',m=>{
  const reply=payload=>{
   if(process.connected)process.send(Object.assign({id:m.id},payload),e=>{if(e)process.exit(1);});
  };
  render(m.kind,m.data).then(result=>reply({result,rss:Math.round(process.memoryUsage().rss/1048576)}),
   e=>reply({error:String(e.message||e).slice(0,100)}));
 });
}
if(require.main===module)listen();
module.exports={render,listen};
