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
 const o=new api.CameraClusterOutput(Object.assign({mode:'both',hudPosition:{banner},now:()=>time},options));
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
 // Check every millisecond, including frames between the normal 33 ms ticks.
 for(const [layout,stride,cx,cy,size,gap] of [['hud',840,176,28,38,43],['map',840,210,26,38,42],['short',488,100,20,28,35]]){
  for(let bits=1;bits<=7;bits++){
   const intro=new controls.Intro(bits,0);
   intro.attach(layout,layout,Buffer.alloc(stride*454*4),stride,0);
   const {g,area}=intro.targets[layout];
   const start=intro.positions(g,0),end=intro.positions(g,intro.end);
   start.forEach((p,j)=>{
    assert.equal(p.w,size*2);assert.equal(p.h,size*2);
    assert.equal(p.x+p.w/2,2*cx+(2*j-start.length+1)*gap);
    assert.equal(p.y+p.h/2,2*cy);
    const q=end[j],slot=[[-15,10],[-15,-10],[5,0]][q.id];
    assert.equal(q.x+q.w/2,2*(g.cx+slot[0]));assert.equal(q.y+q.h/2,2*(g.cy+slot[1]));
   });
   for(let ms=controls.HOLD;ms<=intro.end;ms++){
    const points=intro.positions(g,ms);
    points.forEach((p,j)=>{
     const x=p.x+p.w/2,y=p.y+p.h/2;
     const t=Math.max(0,Math.min(1,(ms-controls.HOLD-j*controls.STEP)/controls.STEP));
     const u=t*t*(3-2*t);
     for(const axis of ['x','y']){
      const a=start[j][axis]+start[j].w/2,b=end[j][axis]+end[j].w/2;
      assert(Math.abs(p[axis]+p.w/2-(a+(b-a)*u))<=.500001,'Straight path within pixel rounding');
     }
     assert(p.x>=area.x&&p.x+p.w<=area.x+area.w&&p.y>=area.y&&p.y+p.h<=area.y+area.h);
     if(layout==='short'&&(t===0||t===1))assert(Math.hypot(x-260,y-136)>=64+p.w/2,'Sign clear at rest');
     for(let i=0;i<j;i++){
      const q=points[i];
      assert(Math.hypot(x-q.x-q.w/2,y-q.y-q.h/2)>=(p.w+q.w)/2,'Badges stay separate');
     }
    });
   }
  }
 }
 for(const banner of ['full','short']){
  const {o,advance,verify,tasks}=rig(banner);
  const event={camera:{id:'s',mapcamTypeCode:1,limit:60,camera_model:'СТРЕЛКА',controlMask:13},type:'camera',distanceM:300};
  o.show(event);verify(0);
  const uploads=o.cr.uploads;
  advance(999);assert.equal(o.cr.uploads,uploads);
  const original=o.intro;
  for(let i=0;i<28;i++){
   const ms=1000+i*33;
   o.updateDistance(290-i,false);
   // A digit update between animation ticks must not slice through a badge.
   if(i>0)verify(ms-33);
   advance(ms);
   if(i===3||i===15)o.sync({s:{speeding:i===3,distanceM:290-i,speedKmh:i===3?90:60}});
   if(i===6)o.setKombiTarget('panel');
   assert.strictEqual(o.intro,original);verify(ms);
  }
  advance(1900);assert(!o.intro);verify();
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
 solo.o.show(test);solo.advance(999);assert.equal(calls,0);
 solo.advance(1000);solo.advance(1300);solo.o.show(test);solo.advance(1900);
 assert.equal(calls,3);assert(!solo.o.intro);assert.equal(solo.o.cr,null);
 solo.o.clear();solo.o.show(test);solo.o.close();solo.advance(4000);
 assert(!solo.tasks.size);assert.equal(calls,3);
 console.log('PASS centred starts, direct paths, control masks, legacy DB, 7 combinations, landing sequence, live metres, speed changes, HUD/KOMBI, PANEL, timer cleanup');
}
