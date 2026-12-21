'use strict';
function viewportBounds(center,scale,heading,area,located){
 const h=(heading||0)*Math.PI/180,c=Math.cos(h),s=Math.sin(h),pts=[];
 for(const x of [-area.w/2-60,area.w/2+60])for(const y of [-(located?area.h-48:area.h/2)-60,(located?48:area.h/2)+60]){
  const right=x/scale,forward=-y/scale,east=right*c+forward*s,north=-right*s+forward*c;
  pts.push([center.lon+east/(111320*Math.cos(center.lat*Math.PI/180)),center.lat+north/111320]);
 }
 return [Math.min.apply(null,pts.map(p=>p[0])),Math.min.apply(null,pts.map(p=>p[1])),Math.max.apply(null,pts.map(p=>p[0])),Math.max.apply(null,pts.map(p=>p[1]))];
}
// No database work here: only the asynchronously loaded road cells, bounded drawing.
class CityMapRenderer{
 constructor(){this.layer=new (require('./map-layers').RoadLayer)();this.key='';this.lines=[];this.labels=[];this.stats={segments:0,labels:0,prepareMs:0,limited:false};}
 clear(){
  this.window=null;this.layer.groups=null;this.layer.paths=null;this.layer.project=null;this.layer.anchor=null;this.strokeCache=null;this.reused=false;
  this.key='';this.lines.length=0;this.labels.length=0;
 }
 maxKind(scale){
  return scale<.1?4:scale<.16?5:6;
 }
 // Keep a padded set of road fragments in world coordinates. Reuse it across
 // intermediate frames, including small turns, without resampling an image.
 candidates(reader,center,scale,heading,area,origin,project){
  const old=this.window;
  if(old&&old.reader===reader&&old.version===reader.version&&old.scale===scale&&
     old.w===area.w&&old.h===area.h&&old.x===origin[0]&&old.y===origin[1]){
   const p=project(old.center.lat,old.center.lon);
   const shift=Math.hypot(p[0]-origin[0],p[1]-origin[1]);
   const rotation=Math.abs((heading-old.heading+540)%360-180)*Math.PI/180;
   if(shift+rotation*Math.hypot(area.w/2,area.h)<82)return old.groups;
  }
  const groups=Array.from({length:7},()=>[]),maxKind=this.maxKind(scale);
  const left=area.x-90,right=area.x+area.w+90,top=area.y-90,bottom=area.y+area.h+90;
  for(const road of reader.rows){
   if(road[0]>maxKind)continue;
   const pts=road[6];
   let a=project(pts[1]/1e6,pts[0]/1e6);
   for(let i=2;i<pts.length;i+=2){
    const b=project(pts[i+1]/1e6,pts[i]/1e6);
    if(!(a[0]<left&&b[0]<left||a[0]>right&&b[0]>right||a[1]<top&&b[1]<top||a[1]>bottom&&b[1]>bottom)){
     groups[road[0]].push(road);break;
    }
    a=b;
   }
  }
  this.window={reader,version:reader.version,scale,heading,center,w:area.w,h:area.h,x:origin[0],y:origin[1],groups};
  return groups;
 }
 prepare(reader,center,scale,heading,area,project,clip){
  this.samePose=false;
  const origin=project(center.lat,center.lon),key=[reader.file,reader.version,center.lat,center.lon,heading,scale,area.w,area.h,origin[0],origin[1]].join(':');if(key===this.key&&this.window&&reader===this.window.reader){this.reused=true;this.samePose=true;return;}
  this.strokeCache=null;this.key=key;const start=process.hrtime();let count=0;this.labels=[];let limited=false;
  const groups=this.candidates(reader,center,scale,heading,area,origin,project);
  this.reused=this.layer.prepare(reader,groups,center,scale,heading,area,project);
  const dx=this.layer.dx,dy=this.layer.dy,from=[0,0],to=[0,0];
  const {xx,xy,yx,yy,transform,anchor}=this.layer,ox=anchor.x,oy=anchor.y;
  const cellLimit=this.maxKind(scale);
  // Major roads first. Skip fine geometry at distant zoom, preserve all coordinates in package.
  for(let kind=0;kind<=cellLimit;kind++){
   for(const road of groups[kind]){
    const points=this.layer.path(road);let longest=null,length=0;
    let px=points[0][0]+dx,py=points[0][1]+dy;
    if(transform){
     const u=points[0][0]-ox,v=points[0][1]-oy;
     px=ox+dx+xx*u+xy*v;py=oy+dy+yx*u+yy*v;
    }
    for(let i=1;i<points.length;i++){
     from[0]=px;from[1]=py;
     if(transform){
      const u=points[i][0]-ox,v=points[i][1]-oy;
      px=ox+dx+xx*u+xy*v;py=oy+dy+yx*u+yy*v;
     }else{px=points[i][0]+dx;py=points[i][1]+dy;}
     to[0]=px;to[1]=py;
     const c=clip(from,to);if(!c)continue;
     const x=c[1][0]-c[0][0],y=c[1][1]-c[0][1],len=x*x+y*y;
     if(len<.36)continue;
     if(count>=1200){limited=true;break;}
     const l=this.lines[count]||(this.lines[count]=[]);
     l[0]=c[0][0];l[1]=c[0][1];l[2]=c[1][0];l[3]=c[1][1];l[4]=kind;l[5]=road[5];count++;
     if(len>length){length=len;longest=[(l[0]+l[2])/2,(l[1]+l[3])/2];}
    }
    if(road[1]&&kind<=4&&longest&&length>18*18&&this.labels.length<10&&!this.labels.some(l=>l[0]===road[1]||Math.abs(l[1]-longest[0])<190&&Math.abs(l[2]-longest[1])<38)){
     const x=longest[0],y=longest[1];if(x>area.x+100&&x<area.x+area.w-100&&y>area.y+68&&y<area.y+area.h-45)this.labels.push([road[1],x,y]);
    }
    if(limited)break;
   }if(limited)break;
  }
  this.lines.length=count;
  const t=process.hrtime(start);this.stats={segments:this.lines.length,labels:this.labels.length,prepareMs:t[0]*1000+t[1]/1e6,limited};
 }
 draw(cv,reader,center,scale,heading,area,project,clip,text,labelsTop=0){this.prepare(reader,center,scale,heading,area,project,clip);
  // The recorder's plain LINE words have no atlas or texture dependencies.
  // Cache only these strokes. Text, controls, route and moving pins stay live.
  const rec=cv.recording&&cv.u&&typeof cv._grow==='function';
  this.replayed=false;
  const cached=rec&&this.strokeCache;
  if(cached&&cached.scale===cv.textScale&&cached.x===cv.pixelX&&cached.y===cv.pixelY&&cached.aligned===cv.pixelAligned){
   this.replayed=true;
   cv._grow(cached.words.length);cv.u.set(cached.words,cv.n);cv.n+=cached.words.length;
  }else{
   const first=cv.n;
   this.strokes(cv);
   if(rec&&this.samePose)this.strokeCache={scale:cv.textScale,x:cv.pixelX,y:cv.pixelY,aligned:cv.pixelAligned,words:cv.u.slice(first,cv.n)};
  }
  this.drawLabels(cv,text,labelsTop);
 }
 strokes(cv){
  // Draw outlines once, then interiors: intersections do not have capped seams.
  for(const inner of [false,true])for(const l of this.lines){
   const major=l[4]<=3,w=major?8:4;
    const color=(l[5]?'#263039':inner?(major?'#303b47':'#232c35'):(major?'#56616c':'#39444f'));
   cv.line(l[0],l[1],l[2],l[3],inner?Math.max(1,w-3):w,color);
  }
 }
 drawLabels(cv,text,labelsTop){
  this.labels.forEach(l=>{
   if(l[2]-16<labelsTop)return;
   cv.fillRect(l[1]-98,l[2]-16,196,23,'#070a0dc0');text(cv,l[0],l[1],l[2]+2,15,'#b9c2cc',{align:'center',maxWidth:190});
  });
 }
}
module.exports={CityMapRenderer,viewportBounds};
