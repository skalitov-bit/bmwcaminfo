'use strict';
const {CityRoads}=require('./city-roads');
const {diff,distance,bearing}=require('./gps-geometry');
const {geometryAccuracy}=require('./gps-quality');
const {roadRole}=require('./approach-trajectory');
const M=.11132, DEG=Math.PI/180, LIMIT=4200;
const point=(x,y)=>({lon:x/1e6,lat:y/1e6});
const key=(x,y)=>x+','+y;
const interpolate=(a,b,t)=>({lat:a.lat+(b.lat-a.lat)*t,lon:a.lon+(b.lon-a.lon)*t});

// SCROAD01 preserves shared vertices and exact tile cuts, but not OSM node IDs.
// Never infer a connection from two crossing lines or a nearby endpoint.
function indexCell(rows){
 const nodes=new Map();
 let count=0;
 for(const r of rows){
  const v=r[6];
  for(let i=0;i<v.length;i+=2){
   if(++count>30000)throw Error('ROAD_CELL_BUDGET');
   const k=key(v[i],v[i+1]);
   if(!nodes.has(k))nodes.set(k,[]);
   if(i&&r[2]!==1)nodes.get(k).push({r,i,d:-2});
   if(i+2<v.length&&r[2]!==-1)nodes.get(k).push({r,i,d:2});
  }
 }
 return {rows,nodes,count};
}
function edge(r,i,d){
 const v=r[6],j=i+d,a=point(v[i],v[i+1]),b=point(v[j],v[j+1]);
 return {r,i,j,a,b,end:key(v[j],v[j+1]),heading:bearing(a,b),len:distance(a,b)};
}
function scan(cells,p,radius,fn){
 const x=p.lon*1e6,y=p.lat*1e6,fx=M*Math.cos(p.lat*DEG),rx=radius/fx,ry=radius/M;
 for(const cell of cells)for(const r of cell.rows){
  const v=r[6];
  for(let i=0;i+3<v.length;i+=2){
   const a=v[i],b=v[i+1],u=v[i+2],w=v[i+3];
   if(x<Math.min(a,u)-rx||x>Math.max(a,u)+rx||y<Math.min(b,w)-ry||y>Math.max(b,w)+ry)continue;
   const dx=(u-a)*fx,dy=(w-b)*M,px=(x-a)*fx,py=(y-b)*M,len2=dx*dx+dy*dy;
   if(!len2)continue;
   const t=Math.max(0,Math.min(1,(px*dx+py*dy)/len2)),err=Math.hypot(px-t*dx,py-t*dy);
   if(err<=radius)fn(r,i,t,err,(Math.atan2(dx,dy)/DEG+360)%360);
  }
 }
}
function snap(cells,fix,heading,prior){
 const radius=Math.min(24,Math.max(12,geometryAccuracy(fix)+5));
 let best=null;
 scan(cells,fix,radius,(r,i,t,err,h)=>{
  const reverse=diff(heading,h)>90;
  if(reverse?r[2]===1:r[2]===-1)return;
  const delta=diff(heading,reverse?(h+180)%360:h);
  if(delta>42)return;
  const e=reverse?edge(r,i+2,-2):edge(r,i,2);
  const known=prior&&prior.some(s=>s.r===r&&s.i===e.i&&s.j===e.j);
  const cost=err+delta*.22-(known?4:0);
  if(!best||cost<best.cost)best={e,t:reverse?1-t:t,cost};
 });
 return best;
}
function continuation(cells,e){
 const choices=new Map();
 for(const cell of cells)for(const n of cell.nodes.get(e.end)||[]){
  const r=n.r,other=r!==e.r,level=r[3]!==e.r[3]||r[4]!==e.r[4]||r[5]!==e.r[5];
  if(level&&(![0,e.r[6].length-2].includes(e.j)||![0,r[6].length-2].includes(n.i)))continue;
  const next=edge(r,n.i,n.d),turn=diff(e.heading,next.heading);
  if(!next.len||turn>(other?58:78))continue;
  const sameName=r[1]&&r[1]===e.r[1];
  if(other&&turn>40&&!sameName)continue;
  const cost=turn+Math.min(18,Math.abs(r[0]-e.r[0])*6)-(sameName?10:0)-(other?0:12);
  const prev=choices.get(next.end);
  if(!prev||cost<prev.cost)choices.set(next.end,{cost,next});
 }
 const list=Array.from(choices.values()).sort((a,b)=>a.cost-b.cost);
 if(!list.length||list.length>1&&list[1].cost-list[0].cost<12)return null;
 return list[0].next;
}
function permits(c,h,width){
 const dt=c.mapcamDirectionType,a=c.mapcamApproachHeadingDeg;
 if(dt===3)return false;
 if(dt===1||dt===2)return Number.isFinite(a)&&(diff(h,a)<=width/2||dt===2&&diff(h,(a+180)%360)<=width/2);
 return !Array.isArray(c.mapcamTravel)||!c.mapcamTravel.length||c.mapcamTravel.some(v=>diff(h,v)<=width/2);
}
// Index only the predicted polyline. Camera lookup does not scan the whole map.
function route(fix,segments,cells){
 const fx=111320*Math.cos(fix.lat*DEG),bins=new Map(),hits=new Map();
 const bin=p=>key(Math.floor((p.lon-fix.lon)*fx/80),Math.floor((p.lat-fix.lat)*111320/80));
 for(const s of segments){
  const steps=Math.ceil(s.length/35);
  for(let i=0;i<=steps;i++){
   const p=interpolate(s.a,s.b,i/steps);
   for(const x of [-20,20])for(const y of [-20,20]){
    const k=bin({lon:p.lon+x/fx,lat:p.lat+y/111320});
    if(!bins.has(k))bins.set(k,new Set());
    bins.get(k).add(s);
   }
  }
 }
 function project(c){
  let best=null;
  for(const s of bins.get(bin(c))||[]){
   const dx=(s.b.lon-s.a.lon)*fx,dy=(s.b.lat-s.a.lat)*111320,x=(c.lon-s.a.lon)*fx,y=(c.lat-s.a.lat)*111320;
   const ratio=(dx*x+dy*y)/(dx*dx+dy*dy);
   // Round joins inside a bend, but never project beyond a T or behind the car.
   if(ratio<0&&s.start===0||ratio>1&&s===segments[segments.length-1])continue;
   const t=Math.max(0,Math.min(1,ratio));
   const err=Math.hypot(x-t*dx,y-t*dy);
   if(err> (s.r[0]<=2?18:13)||best&&best.err<=err)continue;
   best={err,s,distanceM:s.start+t*s.length};
  }
  if(!best)return null;
  const s=best.s,role=roadRole(c);
  let rival=false;
  if(best.err>2||role==='service'){
   const adjacent=neighbours(c,20).map(k=>cells.get(k)).filter(Boolean);
   scan(adjacent,c,Math.min(best.err+3,20),(r,i,t,err,h)=>{
    if(r===s.r&&i===Math.min(s.i,s.j))return;
    if(Math.min(diff(h,s.heading),diff((h+180)%360,s.heading))>40)return;
    if(err+2<best.err||role==='service'&&s.r[0]<5&&r[0]>=5)rival=true;
   });
  }
  if(rival)return null;
  return {distanceM:best.distanceM,roadConfirmed:true,roadHeading:s.heading};
 }
 return {segments,acceptsSection(sample){
  const hit=project(sample);
  return !!hit&&hit.distanceM<100&&diff(hit.roadHeading,sample.heading)<40;
 },hit(c,width){
  if(!hits.has(c.id))hits.set(c.id,project(c));
  const result=hits.get(c.id);
  return result&&permits(c,result.roadHeading,width)?result:null;
 }};
}
function neighbours(p,m){
 if(Math.abs(p.lat)>85)return [];
 const x=Math.round(p.lon*1e6),y=Math.round(p.lat*1e6),dx=m/(M*Math.cos(p.lat*DEG)),dy=m/M,out=[];
 for(let a=Math.floor((x-dx)/10000);a<=Math.floor((x+dx)/10000);a++)
  for(let b=Math.floor((y-dy)/10000);b<=Math.floor((y+dy)/10000);b++)out.push(key(a,b));
 return out;
}
class RoadPrediction{
 constructor(store){this.store=store;this.reset();}
 reset(){this.generation=(this.generation||0)+1;this.previous=null;this.prior=null;this.cells=new Map();this.reader=null;this.count=0;}
 async predict(fix,track){
  const store=this.store,gen=++this.generation,installed=store.installed;
  const valid=()=>!store.closed&&installed===store.installed&&gen===this.generation;
  const prev=this.previous;this.previous=fix;
  const recent=prev&&fix.timeMs>=prev.timeMs&&fix.timeMs-prev.timeMs<=3000&&distance(prev,fix)<150;
  const heading=Number.isFinite(fix.headingDeg)&&fix.speedKmh>=5?fix.headingDeg:
   recent&&distance(prev,fix)>4?bearing(prev,fix):track?track.heading:recent?this.heading:null;
  this.heading=heading;
  const id=await store.choose(fix);
  if(!valid())return null;
  if(!id){this.reset();return null;}
  const file=store.storage.path(installed[id]);
  if(!this.reader||this.reader.file!==file){
   const r=store.reader&&store.reader.file===file?store.reader:await new CityRoads(file).open();
   if(!valid())return null;
   // Reuse the header, never mutate the visible viewport or its cache.
   this.reader=new CityRoads(file);this.reader.meta=r.meta;this.reader.start=r.start;
   this.cells.clear();this.count=0;this.prior=null;
  }
  const reader=this.reader,cells=new Map();
  let loaded=0;
  const load=async keys=>{
   const out=[];
   for(const k of keys){
    if(!reader.meta.cells[k])continue;
    let cell=this.cells.get(k);
    if(!cell){
     const visible=store.reader&&store.reader.file===file&&store.reader.cache.get(k);
     const rows=visible?visible.rows:await reader.readCell(k);
     if(!valid())return [];
     cell=indexCell(rows);
     this.count+=cell.count;
    }
    if(!cells.has(k))loaded+=cell.count;
    this.cells.delete(k);this.cells.set(k,cell);cells.set(k,cell);out.push(cell);
    while(this.count>36000||this.cells.size>32){
     const first=this.cells.keys().next().value;
     this.count-=this.cells.get(first).count;this.cells.delete(first);
    }
    if(cells.size>32||loaded>36000)throw Error('ROAD_PATH_BUDGET');
   }
   return out;
  };
  const initial=await load(neighbours(fix,28));
  if(!valid()||!Number.isFinite(heading))return null;
  const start=snap(initial,fix,heading,recent&&this.prior);
  if(!start){this.prior=null;return null;}
  const segments=[],seen=new Set();
  let e=start.e,t=start.t,total=0;
  while(e&&total<LIMIT&&segments.length<384&&!seen.has(e.end)){
   seen.add(e.end);
   const length=Math.min(LIMIT-total,e.len*(1-t));
   if(length>.01){
    segments.push({a:interpolate(e.a,e.b,t),b:interpolate(e.a,e.b,Math.min(1,t+length/e.len)),start:total,length,heading:e.heading,r:e.r,i:e.i,j:e.j});
    total+=length;
   }
   if(total>=LIMIT)break;
   const around=await load(neighbours(e.b,.01));
   if(!valid())return null;
   e=continuation(around,e);t=0;
  }
  this.prior=segments.slice(0,12);
  return route(fix,segments,cells);
 }
}
module.exports={RoadPrediction,interpolate};
