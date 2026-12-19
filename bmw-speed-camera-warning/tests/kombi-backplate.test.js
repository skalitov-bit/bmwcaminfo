'use strict';
const assert=require('assert'),fs=require('fs'),path=require('path'),vm=require('vm');
const base=path.resolve(process.argv[2]||path.join(__dirname,'../apps/aurelm_speed_camera_warning'));
const backing=require(path.join(base,'kombi-backplate'));
const p=backing.makePixels(),at=(x,y)=>Array.from(p.slice((Math.floor(y*2)*backing.IW+Math.floor(x*2))*4,(Math.floor(y*2)*backing.IW+Math.floor(x*2))*4+4));
assert.strictEqual(p.length,920*268*4);
assert.strictEqual(at(0,0)[3],0);assert.strictEqual(at(230,60)[3],153,'40% transparent background (60% opacity)');
assert.deepStrictEqual(at(230,8),[211,44,54,255],'Red top');
assert(at(230,125)[0]<10,'No red bottom border');
assert(at(230,126.5)[0]<10,'No antialias red fringe at the open bottom edge');
assert.strictEqual(at(230,130)[3],0,'Agreed reduced height');
assert.strictEqual(at(20,60)[3],0,'Agreed reduced width');
assert.strictEqual(at(81,60)[3],0,'Outside the curved side');
assert.strictEqual(at(83,60)[3],153,'Side is translucent background without a red border');
assert(at(83,60)[0]<40,'No red accent on the side');
function span(y){
 const xs=[];
 for(let x=0;x<backing.W;x+=1/backing.S)if(at(x,y)[3]>35)xs.push(x);
 return [xs[0],xs[xs.length-1]];
}
assert.deepStrictEqual(span(7),[119,340.5],'Shoulders meet the centred stripe');
assert.deepStrictEqual(span(8),[112,347.5],'The shoulders widen symmetrically');
assert.deepStrictEqual(span(126),[71,388.5],'318 px tapered base');
assert(at(120,8)[0]<at(140,8)[0]&&at(140,8)[0]<at(230,8)[0],'Upper accent fades towards the shoulder');
assert(at(121,7.5)[0]>40&&at(121,8)[0]<40&&at(230,9.5)[0]>200,'Upper accent narrows at its ends');
assert.strictEqual(at(78,60)[3],0,'Upper shoulders are inset');
assert(at(78,120)[3]>0,'Backing widens towards the bottom');
// Catch skew between the shoulders and base, including subpixel edges.
for(const progress of [0,.37,1]){
 const frame=backing.makePixels(progress,undefined,40,'classic');
 for(let y=0;y<backing.IH;y++)for(let x=0;x<backing.IW/2;x++){
  const i=y*backing.IW;
  if(frame.readUInt32LE((i+x)*4)!==frame.readUInt32LE((i+backing.IW-1-x)*4))
   assert.fail('Asymmetric classic plate at '+x+','+y+' progress '+progress);
 }
}
for(const dims of [[1088,480],[1280,480],[1440,540]]){
 const pos=backing.layout('map:'+dims[0]+'x'+dims[1]+',hud:800x480');
 assert.strictEqual(pos.x+pos.w/2,dims[0]/2-3);assert.strictEqual(pos.y+pos.h,dims[1]);assert(pos.reported);
 assert(pos.contentX>=pos.x&&pos.contentY>=pos.y);
}
assert(!backing.layout('').reported);
let id=0;
class Render{
 constructor(){this.ready=true;this.targets='map:1088x480,hud:800x480';this.items={};this.uploads=[];this.events={};}
 on(k,fn){this.events[k]=fn;}connect(){}close(){}
 image(o){this.items[++id]={opts:Object.assign({},o),px:Buffer.alloc(o.iw*o.ih*4)};return id;}
 drop(ref){delete this.items[ref];}
 set(ref,o){Object.assign(this.items[ref].opts,o);}
 pixels(ref,rects,px){const item=this.items[ref];this.uploads.push({ref,partial:!!rects,rects,bytes:px.length});
  if(!rects){assert.strictEqual(item.px.length,px.length);px.copy(item.px);return;}
  let off=0;rects.forEach(r=>{for(let y=0;y<r.h;y++){px.copy(item.px,((r.y+y)*item.opts.iw+r.x)*4,off,off+r.w*4);off+=r.w*4;}});
 }
}
const api=vm.runInNewContext(fs.readFileSync(path.join(base,'cluster-output.js'),'utf8')+'\n({CameraClusterOutput,makeFrame,makeRing,ringGeometry});',{
 Buffer,module:{exports:{}},require:n=>n==='./cluster_render_client'?{ClusterRender:Render}:require(path.join(base,n)),
 setTimeout:()=>1,clearTimeout:()=>{},setInterval:()=>2,clearInterval:()=>{}
});
// Check the actual visible pixels, including the animated badges and the
// pulse halo. An empty pixel in the 84 px halo texture is not a visible edge.
const controls=require(path.join(base,'control-intro'));
const outlines=['classic','rounded'].map(shape=>{
 const pixels=backing.makePixels(0,undefined,0,shape);
 const edges=[];
 for(let y=0;y<backing.IH;y++){
  let left=backing.IW,right=-1;
  for(let x=0;x<backing.IW;x++)if(pixels[(y*backing.IW+x)*4+3]===255){left=Math.min(left,x);right=x;}
  edges.push({left,right});
 }
 return {shape,edges,gap:[Infinity,Infinity]};
});
function clearance(buf,width,dx,dy){
 for(let y=0;y<buf.length/(4*width);y++){
  let left=width,right=-1;
  for(let x=0;x<width;x++)if(buf[(y*width+x)*4+3]){left=Math.min(left,x);right=x;}
  if(right<0)continue;
  for(const {edges,gap} of outlines){
   const edge=edges[y+dy];
   gap[0]=Math.min(gap[0],(dx+left-edge.left)/2);
   gap[1]=Math.min(gap[1],(edge.right-dx-right)/2);
  }
 }
}
const event={camera:{id:'test',limit:60,controlMask:13},distanceM:300,type:'speeding',speedKmh:86};
for(let ms=0;ms<=controls.GROW;ms+=10){
 const frame=api.makeFrame(event,true,true);
 new controls.Intro(7,0).attach('map','map',frame,840,ms);
 clearance(frame,840,40,18);
}
for(const mapcamTypeCode of [1,20,22,102])clearance(api.makeFrame({...event,camera:{limit:60,mapcamTypeCode}},true),840,40,18);
const ring=api.ringGeometry('map');
clearance(api.makeRing(),ring.w*2,40+2*ring.x,18+2*ring.y);
for(const {shape,gap} of outlines){
 console.log(shape,'side gaps in px',gap);
 // The badges extend farther from centre than the fixed speed ring.
 // Lock both clearances so the classic shape cannot drift to one side.
 assert.deepStrictEqual(gap,shape==='classic'?[6.5,20.5]:[4.5,5],'Icon clearance: '+shape);
}
const o=new api.CameraClusterOutput({kombiTarget:'map',mode:'both'});
const e={camera:{id:'camera',limit:60,camera_model:'СТРЕЛКА'},distanceM:1000,type:'speeding',speedKmh:90};
o.show(e);
const bg=o.backplate,snapshot=Buffer.from(o.cr.items[bg].px);
assert.strictEqual(Object.keys(o.cr.items).length,5);assert(bg<o.layers.map,'Backing is created before information');
assert(o.cr.items[bg].opts.visible);
assert(snapshot.equals(backing.makePixels(.2)));
const {rect:strip,px:clean}=backing.stripePatch(0);
assert(strip.w*strip.h<backing.IW*backing.IH*.05);
let previous=0;
for(let distance=1000;distance>=0;distance--){
 o.updateDistance(distance,false);
 const progress=1-.8*distance/1000,px=o.cr.items[bg].px;
 if(distance%100===0)assert(px.equals(backing.makePixels(progress)),'KOMBI partial and full frames agree at '+distance);
 const cols=[];
 for(let x=0;x<strip.w;x++){
  // Compare visible light against the clean translucent background. A fully
  // transparent edge can still have a nonzero RGB component.
  let ink=0;
  for(let y=0;y<strip.h;y++){
   const k=((strip.y+y)*backing.IW+strip.x+x)*4;
   const p=(y*strip.w+x)*4;
   ink+=px[k]*px[k+3]-clean[p]*clean[p+3];
  }
  cols.push(ink/255);
 }
 assert.deepStrictEqual(cols,cols.slice().reverse(),'Symmetric growth');
 const left=cols.findIndex(v=>v>2),width=cols.length-2*left;
 assert(left>=0&&Math.abs(width/strip.w-progress)<.05);
 if(distance%100===0){assert(width>previous);previous=width;}
 assert(cols.slice(left,left+width).every(v=>v>2),'No gaps inside the stripe');
 assert(cols.some(v=>v>40&&v<200),'Both tips remain translucent');
}
const updates=o.cr.uploads.filter(x=>x.ref===bg);
assert.strictEqual(updates.filter(x=>!x.partial).length,1,'One full background upload');
assert.strictEqual(updates.length,1001);
for(const patch of updates.slice(1)){
 assert.deepStrictEqual(patch.rects[0],strip);
 assert.strictEqual(patch.bytes,strip.w*strip.h*4);
}
assert(o.cr.items[bg].px.equals(p),'At the camera retain the original curved accent');
assert(o.cr.items[o.layers.hud].px.equals(api.makeFrame(Object.assign({},e,{distanceM:0}))),'HUD frame is unchanged');
const expected=api.makeFrame(Object.assign({},e,{distanceM:0}),true);
assert(o.cr.items[o.layers.map].px.equals(expected),'Centred KOMBI partial updates equal complete rendering');
// Live changes replace the background alone. Alternate levels to exercise the cached stripe rows.
for(const v of [undefined,null,'','abc',NaN,Infinity,true])assert.strictEqual(backing.normalizeTransparency(v),40);
assert.strictEqual(backing.normalizeTransparency(-5),0);
assert.strictEqual(backing.normalizeTransparency(105),100);
assert.strictEqual(backing.normalizeTransparency('78'),80);
for(let level=0;level<=100;level+=5){
 const count=o.cr.uploads.length;
 o.setKombiTransparency(level);
 assert.strictEqual(o.cr.uploads.length,count+1);
 assert.strictEqual(o.cr.uploads[count].ref,bg);
 const px=o.cr.items[bg].px;
 assert.strictEqual(px[(120*backing.IW+460)*4+3],Math.round(255*((100-level)/100)));
 const k=(16*backing.IW+460)*4;
 assert.deepStrictEqual(Array.from(px.slice(k,k+4)),[211,44,54,255]);
 o.setKombiTransparency(String(level));assert.strictEqual(o.cr.uploads.length,count+1);
}
for(const level of [100,0,85,40]){
 o.setKombiTransparency(level);
 for(const distance of [500,250,0]){
  backing.makePixels(0,undefined,level===40?0:40);
  o.updateDistance(distance,false);
  const fraction=require(path.join(base,'hud-stripe')).fraction(o.current);
  assert(o.cr.items[bg].px.equals(backing.makePixels(fraction,undefined,level)),'Partial stripe matches full render');
 }
}
assert(o.cr.items[bg].px.equals(p),'Restoring 40% restores the original banner');
// Keep geometry and all information layers intact during a live switch.
assert.strictEqual(o.kombiShape,'classic');
for(const v of [null,undefined,'bad',0,{},'classic'])assert.strictEqual(backing.normalizeShape(v),'classic');
const initialLayout=o.kombiLayout(),beforeShape=o.cr.uploads.length;
o.setKombiShape('rounded');
assert.strictEqual(o.cr.uploads.length,beforeShape+1);
assert.strictEqual(o.cr.uploads[beforeShape].ref,bg);
assert.deepStrictEqual(o.kombiLayout(),initialLayout);
const rounded=o.cr.items[bg].px;
const alphaAt=(x,y)=>rounded[4*(y*2*backing.IW+x*2)+3];
assert.strictEqual(alphaAt(90,8),0);assert.strictEqual(alphaAt(90,125),0);
for(const y of [26,67,108]){
 assert.strictEqual(alphaAt(88,y),0);assert.strictEqual(alphaAt(89,y),153);
 assert.strictEqual(alphaAt(362,y),153);assert.strictEqual(alphaAt(363,y),0);
}
assert.strictEqual(alphaAt(230,125),153);
o.setKombiShape('rounded');assert.strictEqual(o.cr.uploads.length,beforeShape+1);
for(const level of [0,40,85,100,40]){
 o.setKombiTransparency(level);
 for(const d of [800,350,0]){
  backing.makePixels(0,undefined,level,'classic');
  o.updateDistance(d,false);
  const fraction=require(path.join(base,'hud-stripe')).fraction(o.current);
  assert(rounded.equals(backing.makePixels(fraction,undefined,level,'rounded')),'Rounded stripe patch matches full frame');
 }
}
o.cr.events.ready();assert(o.cr.items[o.backplate].px.equals(backing.makePixels(1,undefined,40,'rounded')));
o.setKombiShape('classic');
assert(o.cr.items[bg].px.equals(p),'No rounded corners left after restoring classic');
const savedShape=new api.CameraClusterOutput({kombiShape:'rounded',mode:'kombi',kombiTarget:'map'});
savedShape.show(e);
assert(savedShape.cr.items[savedShape.backplate].px.equals(backing.makePixels(.2,undefined,40,'rounded')));
savedShape.close();
// Colour can change at identical metres, even while the bar is fully extended.
const gold=[255,205,74,255],red=[211,44,54,255];
function checkColor(color){
 const item=o.cr.items[o.layers.hud],short=o.hudPosition.banner==='short';
 const index=((16*backing.IW)+backing.IW/2)*4;
 assert.deepStrictEqual(Array.from(o.cr.items[bg].px.slice(index,index+4)),color);
 const hudCenter=(short?200:352)*4;
 assert.deepStrictEqual(Array.from(item.px.slice(hudCenter,hudCenter+4)),color);
}
for(const banner of ['full','short']){
 o.setHudPosition({banner,stripe:true});
 o.show({...e,type:'camera',distanceM:500,speedKmh:60});checkColor(gold);
 o.updateDistance(400,false);checkColor(gold);
 const yellow=Buffer.from(o.cr.items[bg].px);
 for(const speeding of [true,false]){
  const count=o.cr.uploads.filter(x=>x.ref===bg).length;
  o.sync({camera:{speeding,distanceM:400,speedKmh:speeding?90:60}});
  checkColor(speeding?red:gold);
  const patches=o.cr.uploads.filter(x=>x.ref===bg).slice(count);
  assert(patches.length===1&&patches[0].partial,'Recolour only the narrow stripe');
 }
 assert(yellow.equals(o.cr.items[bg].px),'No residual red after slowing down');
}
o.setHudPosition({banner:'short',stripe:false});
o.show({...e,camera:{...e.camera,id:'next'},distanceM:2000});
o.updateDistance(1000,false);
assert(o.cr.items[bg].px.equals(backing.makePixels(.6)),'HUD stripe switch does not disable KOMBI');
o.show({...o.current,phase:'section',stripeStartM:1000});
assert(o.cr.items[bg].px.equals(snapshot),'Section starts at 20%, even with unchanged metres');
o.show({...o.current,phase:'rear',distanceM:1000});
assert(o.cr.items[bg].px.equals(p),'Rear hold stays full');
o.updateDistance(75,false);assert(o.cr.items[bg].px.equals(p));
o.cr.targets='map:1280x540,hud:800x480';o.cr.events.ready();
assert.strictEqual(o.cr.items[bg].opts.x,407);assert.strictEqual(o.cr.items[bg].opts.y,406);
assert.strictEqual(o.cr.items[o.layers.map].opts.x,427);assert.strictEqual(o.cr.items[o.layers.map].opts.y,415);
assert.strictEqual(Object.keys(o.cr.items).length,5,'No duplicate layers after reconnect');
o.clear();assert(!o.cr.items[bg].opts.visible);
o.setGpsStatus('lost');assert(!o.cr.items[bg].opts.visible,'Compact GPS status has no backing');
o.setGpsStatus('');assert(!o.cr.items[bg].opts.visible);
o.setMode('kombi');o.show(e);o.updateDistance(500,false);
assert(o.cr.items[o.backplate].px.equals(backing.makePixels(.6)),'Independent of HUD');
o.sync({camera:{speeding:false,distanceM:500,speedKmh:60}});
assert(o.cr.items[o.backplate].px.equals(backing.makePixels(.6,gold)),'KOMBI alone can switch to yellow');
o.setMode('hud');o.show(e);assert.strictEqual(o.backplate,null,'No backing on HUD');
o.close();
console.log('PASS: 40% transparent backing, tapered fading upper accent only, open bottom, centred target bounds, unchanged HUD/information, 1000 narrow stripe patches, same centre, rear hold, resize/reconnect/GPS/mode cleanup.');
