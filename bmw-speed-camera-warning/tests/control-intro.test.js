'use strict';
const assert=require('assert'),path=require('path'),fs=require('fs'),vm=require('vm');
const root=path.resolve(__dirname,'../apps/aurelm_speed_camera_warning');
const controls=require(path.join(root,'control-intro')),compact=require(path.join(root,'hud-compact'));
const {decodeRecord}=require(path.join(root,'hybrid-catalog'));
function rig(banner,options){
 let time=0,id=0;
 const tasks=new Map();
 class Render{
  constructor(){this.ready=true;this.targets='map:1088x480,hud:800x480,panel:1920x720';this.items={};this.events={};this.uploads=0;}
  on(name,fn){this.events[name]=fn;}connect(){}close(){}
  image(opts){this.items[++id]={opts,px:Buffer.alloc(opts.iw*opts.ih*4)};return id;}
  drop(ref){delete this.items[ref];}
  set(ref,o){Object.assign(this.items[ref].opts,o);}
  pixels(ref,rects,data){
   this.uploads++;
   const item=this.items[ref],w=item.opts.iw;
   if(!rects){assert.equal(data.length,item.px.length);data.copy(item.px);return;}
   let n=0;
   for(const r of rects){
    assert(r.x>=0&&r.y>=0&&r.x+r.w<=w&&r.y+r.h<=item.opts.ih);
    for(let i=0;i<r.h;i++){data.copy(item.px,((i+r.y)*w+r.x)*4,n,n+r.w*4);n+=r.w*4;}
   }
   assert.equal(n,data.length);
  }
 }
 const api=vm.runInNewContext(fs.readFileSync(path.join(root,'cluster-output.js'),'utf8')+'\n({CameraClusterOutput,makeFrame,footer})',{
  Buffer,module:{exports:{}},require:n=>n==='./cluster_render_client'?{ClusterRender:Render}:require(path.join(root,n)),
  setTimeout:(fn,delay)=>{tasks.set(++id,{fn,at:time+delay});return id;},clearTimeout:k=>tasks.delete(k),
  setInterval:()=>++id,clearInterval:()=>{}
 });
 const o=new api.CameraClusterOutput(Object.assign({kombiTarget:'map',mode:'both',hudPosition:{banner},now:()=>time},options));
 function advance(ms){
  time=ms;
  for(const [key,t] of Array.from(tasks))if(tasks.has(key)&&time>=t.at){tasks.delete(key);t.fn();}
 }
 function verify(ms){
  for(const target of ['map','hud']){
   const short=target==='hud'&&o.hudPosition.banner==='short',e=o.current;
   const expected=short?compact.frame(e,api.footer(e),true,!!o.intro):api.makeFrame(e,target==='map',!!o.intro);
   if(o.intro){
    const fresh=new controls.Intro(controls.mask(e.camera),0);
    fresh.attach(target,short?'short':target,expected,short?488:840,ms);
   }
   const actual=o.cr.items[o.layers[target]].px;
   assert(actual.equals(expected),'Stale animation patch '+target+' '+banner+' '+time+'ms, pixel '+Math.floor(actual.findIndex((v,i)=>v!==expected[i])/4));
  }
 }
 return {o,advance,verify,tasks};
}
module.exports=rig;
if(require.main===module){
 const meta={types:{m13:['traffic','traffic','fixed']},models:{0:{}},sourceRevisions:{}};
 const raw=Buffer.alloc(112);
 for(let i=0;i<2;i++){raw.writeUInt16LE(13,52*i+12);raw.writeUInt32LE(104,52*i+30);}
 raw.writeUInt32LE(13,104);raw.writeUInt32LE(8,108);
 assert.strictEqual(decodeRecord(raw.slice(0,104),0,2,meta).controlMask,null);
 meta.controlLayout='tail-u32-le-v1';
 for(const i of [0,1])assert.equal(controls.mask(decodeRecord(raw,i*52,2,meta)),[7,4][i]);
 assert.throws(()=>decodeRecord(raw.slice(0,111),0,2,meta),/INVALID/);
 assert.equal(controls.mask({mapcamTypeCode:1}),1);
 assert.equal(controls.mask({mapcamTypeCode:13,limit:60}),0);
 assert.equal(controls.mask({mapcamTypeCode:13,controlMask:2}),1);
 for(const code of [20,22,102])assert.equal(controls.mask({mapcamTypeCode:code,controlMask:13}),0);
 assert.equal(controls.mask({camera_family:'dummy',mapcamTypeCode:1,controlMask:13}),0);
 // Start on the original lenses and travel continuously as the rings grow.
 const lenses=[[-15,10],[-15,-10],[5,0]];
 for(const layout of Object.keys(controls.layouts)){
  const g=controls.layouts[layout],scale=g.scale||1;
  const animated=['hud','map','short'].includes(layout);
  const opened=animated?[[-18.75,19.25],[-18.75,-19.25],[14.75,.25]]:[[-18,16.5],[-18,-16.5],[12,0]];
  for(let bits=1;bits<=7;bits++){
   const intro=new controls.Intro(bits,0);
   assert.equal(intro.end,480);
   const start=intro.positions(g,0),end=intro.positions(g,intro.end);
   const last=start.map(()=>0);
   assert.deepStrictEqual(start.map(p=>p.id),[0,1,2].filter(i=>bits&(1<<i)));
   for(let ms=0;ms<=intro.end;ms++){
    const points=intro.positions(g,ms);
    points.forEach((p,j)=>{
     const x=p.x+p.w/2,y=p.y+p.h/2;
     assert.equal(p.w,p.h);assert(p.w>=last[j]);last[j]=p.w;
     assert.equal(p.w,points[0].w,'Simultaneous growth');
     const lens=lenses[p.id],dest=opened[p.id];
     const t=ms/intro.end,ratio=t+t*t-t*t*t;
     for(const [axis,center,actual] of [[0,g.cx,x],[1,g.cy,y]]){
      const a=Math.round(2*(center+lens[axis]*scale)),b=animated?2*(center+dest[axis]):Math.round(2*(center+dest[axis]*scale));
      assert(Math.abs(actual-(a+(b-a)*ratio))<=.500001,'Straight path from the first frame');
     }
     if(ms===controls.FRAME){
      assert(p.w>start[j].w&&p.w<2*17*scale,'First tick grows inside the lens');
      const dx=x-start[j].x-start[j].w/2,dy=y-start[j].y-start[j].h/2;
      assert(dx*(dest[0]-lens[0])+dy*(dest[1]-lens[1])>0,'First tick moves toward the destination');
     }
     const box=end[j];
     assert(p.x>=box.x&&p.y>=box.y&&p.x+p.w<=box.x+box.w&&p.y+p.h<=box.y+box.h,'Animation fits dirty rectangle');
     assert.equal(start[j].w,2*Math.round(3*scale));
     assert.equal(end[j].w,animated?Math.round(64*1.2):2*Math.round(32*scale));
     assert.deepStrictEqual(p,controls.position(g,p.id,ms));
     if(layout==='short'){
      assert(Math.hypot(x-260,y-136)>=70+p.w/2,'Clear of flashing halo');
      assert(p.y+p.h<=compact.DISTANCE.y&&p.y>=64);
     }
     if(layout==='hud')assert(p.x+p.w<=238&&p.y>=60&&(p.y+p.h<=198||p.x+p.w<=160));
     if(layout==='map')assert(p.x+p.w<=306&&(p.y>=48||p.x+p.w<=238)&&(p.y+p.h<=180||p.x+p.w<=224));
     if(layout==='widget')assert(p.x>=8&&p.x+p.w<=144&&p.y>=8&&p.y+p.h<=128);
     if(layout==='central')assert(p.x>=8&&p.x+p.w<=388&&p.y>=0&&p.y+p.h<=348);
     for(let i=0;i<j;i++){
      const q=points[i];
      assert(Math.hypot(x-q.x-q.w/2,y-q.y-q.h/2)>=(p.w+q.w)/2,'Badges stay separate');
     }
    });
   }
   assert.deepStrictEqual(end,intro.positions(g,Infinity),'Final frame matches settled positions');
   if(animated)end.forEach((p,j)=>{
    const dx=p.x+p.w/2-start[j].x-start[j].w/2;
    const dy=p.y+p.h/2-start[j].y-start[j].h/2;
    assert(Math.hypot(dx,dy)+8.5*2<=p.w/2*392/400,'Opened badge covers its lens inside the visible rim');
   });
  }
 }
 for(const banner of ['full','short']){
  const {o,advance,verify,tasks}=rig(banner);
  const event={camera:{id:'s',mapcamTypeCode:1,limit:60,camera_model:'СТРЕЛКА',controlMask:13},type:'camera',distanceM:300};
  o.show(event);verify(0);
  const uploads=o.cr.uploads;
  advance(32);assert.equal(o.cr.uploads,uploads);
  const original=o.intro;
  for(let i=1;i<=14;i++){
   const ms=i*33;
   o.updateDistance(290-i,false);
   // A digit update between animation ticks must not slice through a badge.
   verify(ms-33);
   advance(ms);
   if(i===3||i===12)o.sync({s:{speeding:i===3,distanceM:290-i,speedKmh:i===3?90:60}});
   if(i===6)o.setKombiTarget('panel');
   assert.strictEqual(o.intro,original);verify(ms);
  }
  advance(480);assert(!o.intro);verify();
  o.show(event);assert(!o.intro);verify();
  for(let bits=1;bits<=7;bits++){
   const start=2000*bits;advance(start);
   o.show(Object.assign({},event,{camera:{id:'c'+bits,mapcamTypeCode:13,controlMask:(bits&1)|((bits&6)<<1)}}));
   assert(o.intro);const end=o.intro.end;
   o.updateDistance(109,false);advance(start+end-50);verify(end-50);
   advance(start+end);verify();assert(!o.intro);
  }
  o.show(event);o.clear();advance(20000);assert(!o.intro&&!tasks.size);
  o.show(event);o.close();assert(!tasks.size);
 }
 // A single elapsed-time clock also drives visible screens without a cluster.
 let calls=0;
 const solo=rig('full',{mode:'off',onControlFrame:()=>calls++});
 const test={camera:{id:'solo',mapcamTypeCode:1,controlMask:13},distanceM:200};
 solo.o.show(test);solo.advance(32);assert.equal(calls,0);
 solo.advance(33);solo.advance(245);solo.o.show(test);solo.advance(480);
 assert.equal(calls,3);assert(!solo.o.intro);assert.equal(solo.o.cr,null);
 solo.o.clear();solo.o.show(test);solo.o.close();solo.advance(4000);
 assert(!solo.tasks.size);assert.equal(calls,3);
 console.log('PASS original lenses, outward expansion, control masks, legacy DB, 7 combinations, simultaneous growth, live metres, speed changes, HUD/KOMBI, PANEL, timer cleanup');
}
