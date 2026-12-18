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
 constructor(widget=false){this.layer=new (require('./map-layers').RoadLayer)();this.widget=widget;this.key='';this.lines=[];this.labels=[];this.stats={segments:0,labels:0,prepareMs:0,limited:false};}
 clear(){
  this.window=null;this.layer.groups=null;this.layer.paths=null;
  this.key='';this.lines.length=0;this.labels.length=0;
 }
 // A widget uses half as many pixels per metre for the same selected zoom.
 maxKind(scale){
  const detail=this.widget?scale*2:scale;
  return detail<.1?4:detail<.16?5:6;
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
  // A dense tile can exhaust the drawing budget in the first road cell.
  // Cache distance bands with the viewport, never reorder the shared reader.
  const bands=this.widget?groups.map(()=>[[],[],[],[]]):null;
  for(const road of reader.rows){
   if(road[0]>maxKind)continue;
   const pts=road[6];
   let a=project(pts[1]/1e6,pts[0]/1e6),band=4;
   for(let i=2;i<pts.length;i+=2){
    const b=project(pts[i+1]/1e6,pts[i]/1e6);
    if(!(a[0]<left&&b[0]<left||a[0]>right&&b[0]>right||a[1]<top&&b[1]<top||a[1]>bottom&&b[1]>bottom)){
     if(!bands){groups[road[0]].push(road);break;}
     const dx=Math.max(0,Math.min(a[0],b[0])-origin[0],origin[0]-Math.max(a[0],b[0]));
     const dy=Math.max(0,Math.min(a[1],b[1])-origin[1],origin[1]-80-Math.max(a[1],b[1]));
     band=Math.min(band,3,Math.floor(Math.max(dx,dy)/48));
     if(!band)break;
    }
    a=b;
   }
   if(bands&&band<4)bands[road[0]][band].push(road);
  }
  if(bands)for(let k=0;k<bands.length;k++)groups[k]=[].concat(...bands[k]);
  this.window={reader,version:reader.version,scale,heading,center,w:area.w,h:area.h,x:origin[0],y:origin[1],groups};
  return groups;
 }
 prepare(reader,center,scale,heading,area,project,clip){
  const origin=project(center.lat,center.lon),key=[reader.file,reader.version,center.lat,center.lon,heading,scale,area.w,area.h,origin[0],origin[1]].join(':');if(key===this.key&&this.window&&reader===this.window.reader){this.reused=true;return;}
  this.key=key;const start=process.hrtime();let count=0;this.labels=[];let limited=false;
  const groups=this.candidates(reader,center,scale,heading,area,origin,project);
  this.reused=this.layer.prepare(reader,groups,center,scale,heading,area,project);
  const dx=this.layer.dx,dy=this.layer.dy,from=[0,0],to=[0,0];
  const cellLimit=this.maxKind(scale);
  // Major roads first. Skip fine geometry at distant zoom, preserve all coordinates in package.
  for(let kind=0;kind<=cellLimit;kind++){
   for(const road of groups[kind]){
    const points=this.layer.path(road,project);let longest=null,length=0;
    for(let i=1;i<points.length;i++){
     from[0]=points[i-1][0]+dx;from[1]=points[i-1][1]+dy;
     to[0]=points[i][0]+dx;to[1]=points[i][1]+dy;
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
 draw(cv,reader,center,scale,heading,area,project,clip,text,labelsTop=0,route=null){this.prepare(reader,center,scale,heading,area,project,clip);
  // Draw outlines once, then interiors: intersections do not have capped seams.
  for(const inner of [false,true])for(const l of this.lines){
   const major=l[4]<=3,w=major?8:4;
   // Keep roads legible at widget scale. Preserve the main display palette.
   const color=this.widget?
    (l[5]?'#43515f':inner?(major?'#55687c':'#405368'):(major?'#94aec6':'#72879c')):
    (l[5]?'#263039':inner?(major?'#303b47':'#232c35'):(major?'#56616c':'#39444f'));
   cv.line(l[0],l[1],l[2],l[3],inner?Math.max(1,w-3):w,color);
  }
  this.labels.forEach(l=>{
   if(l[2]-16<labelsTop||this.widget&&l[2]+7>area.h-66)return;
   if(this.widget&&route){
    // Leave the forecast and arrow unobstructed, including on bends.
    for(let i=0;i<route.length;i++){
     const a=route[i],b=route[i+1]||a;
     if(Math.min(a[0],b[0])<=l[1]+105&&Math.max(a[0],b[0])>=l[1]-105&&
        Math.min(a[1],b[1])<=l[2]+22&&Math.max(a[1],b[1])>=l[2]-22)return;
    }
   }
   cv.fillRect(l[1]-98,l[2]-16,196,23,'#070a0dc0');text(cv,l[0],l[1],l[2]+2,15,'#b9c2cc',{align:'center',maxWidth:190});
  });
 }
}
module.exports={CityMapRenderer,viewportBounds};
