'use strict';
// Cached north-up roads, owned by the map worker. Coordinates are always
// derived from the geographic anchor, never from a previous rotated image.
const {frameProjector,clipSegment}=require('./map-projection');
const {CityMapRenderer}=require('./city-map-renderer');
const {Recorder}=require('./kit/record');
const {monotonicMs}=require('./ring-pulse');
const OP=0x53434d31,PRECISION=1e6,RAD=Math.PI/180;
const session=process.pid+'-'+Date.now();
let sequence=0;
function plan(s,side,old){
 if(!side||!s.located||s.mapPreview||s.software||!s.scale||Math.abs(s.center.lat)>82)return null;
 const m=s.MAP,radius=Math.hypot(m.w/2,m.h-48);
 // Reserve room for a turn in any direction plus the distance to the next load.
 const margin=side/2-radius-18;
 if(margin<60)return null;
 if(old&&old.side===side&&old.scale===s.scale&&old.city===s.city){
  const pos=frameProjector(s.center,s.scale,m,s.heading,true);
  const a=pos(old.anchor.lat,old.anchor.lon),b=pos(s.center.lat,s.center.lon);
  if(Math.hypot(a[0]-b[0],a[1]-b[1])<margin)return old;
 }
 return {anchor:{lat:s.center.lat,lon:s.center.lon},scale:s.scale,side,city:s.city,area:{x:0,y:0,w:side,h:side}};
}
function bake(p,reader){
 const t=monotonicMs(),n=p.side,xy=frameProjector(p.anchor,p.scale,p.area,0,false);
 const cv=new Recorder(n,n),roads=new CityMapRenderer(),labels=[];
 // Keep an entire class or none of it: truncating at an arbitrary
 // segment would leave empty sectors as the car turns. Prefer main roads.
 // 8192 segments x two strokes also bounds the daemon vertex buffer.
 const groups=roads.candidates(reader,p.anchor,p.scale,0,p.area,[n/2,n/2],xy);
 const limit=8192;
 let maxKind=-1;
 classes:for(let kind=0;kind<groups.length;kind++){
  const group=groups[kind],before=roads.lines.length,prior=labels.length;
  if(before&&before+group.length>limit)break;
  for(const road of group){
   const pts=road[6];
   let a=xy(pts[1]/PRECISION,pts[0]/PRECISION),best=324,label;
   for(let i=2;i<pts.length;i+=2){
    const b=xy(pts[i+1]/PRECISION,pts[i]/PRECISION);
    const length=(a[0]-b[0])**2+(a[1]-b[1])**2;
    if(length<6.25&&i+2<pts.length)continue;
    const line=clipSegment(a,b,-4,-4,n+4,n+4);
    a=b;
    if(!line||length<.36)continue;
    if(roads.lines.length>=limit){
     if(!before)return null;
     roads.lines.length=before;labels.length=prior;
     break classes;
    }
    const x=line[0],y=line[1];
    roads.lines.push([x[0],x[1],y[0],y[1],road[0],road[5]]);
    if(road[1]&&road[0]<=4&&length>best){
     best=length;label=[road[1],(x[0]+y[0]-n)/2,(x[1]+y[1]-n)/2];
    }
   }
   if(label&&labels.length<2048)labels.push(label);
  }
  if(roads.lines.length>before)maxKind=kind;
 }
 if(!roads.lines.length)return null;
 roads.strokes(cv);
 return {token:session+'-'+(++sequence),labels,maxKind,segments:roads.lines.length,
  words:Buffer.from(cv.u.buffer,0,cv.n*4).toString('base64'),ms:Math.round(monotonicMs()-t)};
}
function binding(p,reader){
 if(!reader||!p)return null;
 if(p.reader!==reader||p.version!==reader.version){
  p.image=bake(p,reader);p.version=reader.version;p.reader=reader;
 }
 return p.image?p:null;
}
function paint(cv,p,s,xy,txt,stats){
 const {anchor,side,image}=p,m=s.MAP,angle=s.heading*RAD,c=Math.cos(angle),t=Math.sin(angle);
 const k=Math.cos(s.center.lat*RAD)/Math.cos(anchor.lat*RAD),a=xy(anchor.lat,anchor.lon);
 cv.clip(m.x+12,m.y+42,m.w-24,m.h-54);
 cv._grow(8);
 const i=cv.n;
 cv.u[i]=OP;cv.u[i+1]=0; // The parent fills in the connection-local layer ID.
 cv.f.set([a[0],a[1],side/2,c,t,k],i+2);cv.n+=8;
 cv.noclip();
 const ref=stats.texture={token:image.token,offset:i+1,side,maxKind:image.maxKind,segments:image.segments};
 if(s.knownRoad!==image.token){ref.words=image.words;ref.buildMs=image.ms;}
 const labels=[];
 for(const l of image.labels){
  const x=a[0]+l[1]*k*c+l[2]*t,y=a[1]-l[1]*k*t+l[2]*c;
  if(x<=m.x+100||x>=m.x+m.w-100||y<=m.y+68||y>=m.y+m.h-45)continue;
  if(labels.some(b=>l[0]===b[0]||Math.abs(x-b[1])<190&&Math.abs(y-b[2])<38))continue;
  labels.push([l[0],x,y]);
  cv.fillRect(x-98,y-16,196,23,'#070a0dc0');
  txt(cv,l[0],x,y+2,15,'#b9c2cc',{align:'center',maxWidth:190});
  if(labels.length>=10)break;
 }
}
module.exports={plan,binding,paint,OP};
