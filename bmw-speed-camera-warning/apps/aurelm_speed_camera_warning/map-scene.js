'use strict';
const {CityMapRenderer}=require('./city-map-renderer');
const {CameraLayer}=require('./map-layers');
const {frameProjector,clipSegment}=require('./map-projection');
const {drawLine,drawTrail}=require('./road-line');
const {halfWidth:trajectoryWidth,point:trajectoryPoint}=require('./approach-trajectory');
const {monotonicMs}=require('./ring-pulse');
const style=require('./screen-style'),C=style.colors;
const ln=(cv,a,b,w,c)=>cv.line(a[0],a[1],b[0],b[1],w,c);

class MapScene {
 constructor(){this.roads=new CityMapRenderer();this.cameras=new CameraLayer();}
 draw(cv,state,roadReader,graphics,txt=style.text,cached=null){
  const {MAP,ZOOM_BUTTONS,position,mapPreview,pose,heading,center,scale,city,zoom,live,located,gpsTrack,trajectory,selection,hint}=state;
  const cityRoadRenderer=this.roads,cameraLayer=this.cameras;
  const xy=frameProjector(center,scale,MAP,heading,located);
  cv.roundRect(MAP.x,MAP.y,MAP.w,MAP.h,0,'#040506');
 function clipMapLine(a,b){
  const left=MAP.x+12,top=MAP.y+42,right=MAP.x+MAP.w-12,bottom=MAP.y+MAP.h-12;
  if(a[0]>=left&&a[0]<=right&&a[1]>=top&&a[1]<=bottom&&b[0]>=left&&b[0]<=right&&b[1]>=top&&b[1]<=bottom)return [a,b];
  if(a[0]<left&&b[0]<left||a[0]>right&&b[0]>right||a[1]<top&&b[1]<top||a[1]>bottom&&b[1]>bottom)return null;
  return clipSegment(a,b,left,top,right,bottom);
 }
 function pin(cv,x,y,sel){
  const pulse=sel?(1-Math.cos(monotonicMs()*2*Math.PI/1400))/2:0;
  if(sel){
   const room=Math.min(x-MAP.x-2,MAP.x+MAP.w-x-2,y-MAP.y-40,MAP.y+MAP.h-y-2);
   const radius=Math.min(15+9*pulse,room);
   if(radius>12)cv.arc(x,y,radius-2.5,radius,0,360,C.red);
  }
  cv.circle(x,y,sel?13:10,'#071019');cv.circle(x,y,sel?8+3*pulse:7,C.red);cv.circle(x,y,2.8,'#fff');
 }
 function drawGpsPointer(cv,x,y,live){
  const color=live?C.text:'#777b80';
  // Fixed-size heading-up chevron: two shaded faces, with no animation.
  // Use convex quads supported by both the GPU recorder and PNG canvas.
  const tip=[x,y-29],left=[x-21,y+19],notch=[x,y+8],right=[x+21,y+19],ridge=[x,y-8];
  const shift=p=>[p[0],p[1]+3];
  cv.quad([tip,left,notch,ridge].map(shift),'#000000b0');
  cv.quad([tip,ridge,notch,right].map(shift),'#000000b0');
  cv.quad([tip,left,notch,ridge],color);
  cv.quad([tip,ridge,notch,right],color);
  cv.quad([tip,ridge,notch,right],'#00000020');
  cv.line(x,y-26,x,y+7,1,color);
  const outline=[tip,left,notch,right,tip];
  for(let i=1;i<outline.length;i++)ln(cv,outline[i-1],outline[i],1.7,'#08090b');
 }
  for(let x=MAP.x+40;x<MAP.x+MAP.w;x+=80)ln(cv,[x,MAP.y+8],[x,MAP.y+MAP.h-8],1,C.grid);
  for(let y=MAP.y+30;y<MAP.y+MAP.h;y+=60)ln(cv,[MAP.x+8,y],[MAP.x+MAP.w-8,y],1,C.grid);
  if(cached){
   const start=monotonicMs();
   if(cityRoadRenderer.window)cityRoadRenderer.clear();
   require('./road-texture').paint(cv,cached,state,xy,txt,graphics);
   graphics.stage('road',monotonicMs()-start);
   if(!graphics.texture.words)graphics.counts.roadHits++;
  }else if(roadReader){
   const start=monotonicMs();
   cityRoadRenderer.draw(cv,roadReader,center,scale,heading,MAP,xy,clipMapLine,txt);
   graphics.stage('road',monotonicMs()-start);
   if(cityRoadRenderer.replayed)graphics.counts.roadReplays++;
   if(cityRoadRenderer.reused)graphics.counts.roadHits++;
  }else cityRoadRenderer.clear();
  (city==='yoshkar-ola'?require('./city-map.json').roads:[]).forEach(r=>{
   const a=xy(r[1],r[2],center,scale),b=xy(r[3],r[4],center,scale);
   if(Math.max(a[0],b[0])<MAP.x||Math.min(a[0],b[0])>MAP.x+MAP.w||Math.max(a[1],b[1])<MAP.y||Math.min(a[1],b[1])>MAP.y+MAP.h)return;
   const clipped=clipMapLine(a,b);if(clipped){ln(cv,clipped[0],clipped[1],9,C.edge);ln(cv,clipped[0],clipped[1],5,C.road);}
  });

  const line=selection.line;
  if(located)drawTrail(gpsTrack,center,p=>xy(p.lat,p.lon),clipMapLine,(a,b,w,c)=>ln(cv,a,b,w,c));
  if(trajectory&&!(line&&line.matched)){
   const project=(along,side)=>{const p=trajectoryPoint(trajectory,along,side);return xy(p.lat,p.lon,center,scale);};
   const draw=(a,b,w,color)=>{const clipped=clipMapLine(a,b);if(clipped)ln(cv,clipped[0],clipped[1],w,color);};
   // Extend only the drawing; the camera-selection horizon stays unchanged.
   // Bound the segment count so zoom and speed cannot inflate drawing work.
   const length=trajectory.lengthM*2,segments=64,step=length/segments;
   const color=trajectory.trusted?[72,136,174]:[104,96,75];
   for(let i=0;i<segments;i++){
    const d=i*step,end=(i+1)*step,t=i/(segments-1);
    const alpha=Math.round(255*(1-t*t*(3-2*t)));
    if(!alpha)continue;
    const a=project(d,0),b=project(end,0);
    if(trajectory.trusted){
     draw(a,b,16,[53,75,89,alpha]);
     draw(a,b,12,[20,35,46,alpha]);
    }
    const middle=(d+end)/2,w=trajectoryWidth(trajectory,middle);
    draw(project(middle,-w),project(middle,w),Math.max(1,step*scale),[16,29,40,alpha]);
    const faded=[color[0],color[1],color[2],alpha];
    for(const side of [-1,1])draw(project(d,side*trajectoryWidth(trajectory,d)),project(end,side*trajectoryWidth(trajectory,end)),1,faded);
    draw(a,b,2,faded);
   }
  }
  if(line)drawLine(line,p=>xy(p.lat,p.lon),clipMapLine,(a,b,w,c)=>ln(cv,a,b,w,c),pose);
  const cameraStart=monotonicMs(),selectedId=selection.camera&&selection.camera.id,current=state.current;
  if(cameraLayer.prepare(selection.rows,center,scale,heading,MAP,xy,selectedId,current&&current.camera.id))graphics.counts.cameraHits++;
  let selectedPoint=null;
  for(const item of cameraLayer.points){
   if(!item.visible)continue;
   if(item.camera.id===selectedId)selectedPoint=item.p;
   else pin(cv,item.p[0],item.p[1],false);
  }
  const mapPulseVisible=!!selectedPoint;
  // Draw selection last so nearby cameras cannot hide its pulse.
  if(selectedPoint)pin(cv,selectedPoint[0],selectedPoint[1],true);
  // Keep the new bottom edge legible even in a dense camera cluster.
  const credit=roadReader?'OpenStreetMap contributors / ODbL 1.0':position?'СХЕМА ТРАЕКТОРИИ / КАРТА ГОРОДА НЕ УСТАНОВЛЕНА':'КАРТЫ ГОРОДОВ: НАСТРОЙКИ';
  const creditWidth=roadReader?286:position?360:212;
  const labels=[
   {x:MAP.x+10,y:MAP.y+MAP.h-34,w:creditWidth,h:32},
   {x:ZOOM_BUTTONS[0].x-4,y:ZOOM_BUTTONS[0].y-4,w:72,h:144}
  ];
  cameraLayer.sorted.forEach(({camera:c,p,visible})=>{
   if(!visible)return;
   const active=current&&current.camera.id===c.id;
   if(active)cv.arc(p[0],p[1],16,18,0,360,C.yellow);
   if(!Number.isFinite(c.limit)||c.limit<=0||labels.length>=48)return;
   // Keep all points, but avoid overlapping labels in dense clusters.
   for(const side of [active?-1:1,active?1:-1]){
    const x=p[0]+(side<0?-58:18),y=p[1]-26,w=40,h=25;
    if(x<MAP.x+12||x+w>MAP.x+MAP.w-12||y<MAP.y+45||y+h>MAP.y+MAP.h-12)continue;
    if(labels.some(r=>x<r.x+r.w&&x+w>r.x&&y<r.y+r.h&&y+h>r.y))continue;
    labels.push({x,y,w,h});cv.fillRect(x,y,w,h,'#080d12');txt(cv,String(c.limit),x+w/2,y+21,21,active?C.yellow:C.text,{align:'center'});break;
   }
  });
  graphics.stage('camera',monotonicMs()-cameraStart);
  if(position&&!mapPreview){const p=xy(center.lat,center.lon);drawGpsPointer(cv,p[0],p[1],live);}
  cv.strokeRoundRect(MAP.x,MAP.y,MAP.w,MAP.h,0,1,'#303a46');
  txt(cv,'МАСШТАБ '+String(zoom)+'×',MAP.x+18,MAP.y+25,15,C.muted);
  cv.fillRect(MAP.x+10,MAP.y+MAP.h-34,creditWidth,32,'#040506');
  txt(cv,credit,MAP.x+18,MAP.y+MAP.h-15,14,C.muted,{maxWidth:creditWidth-16});
  if(mapPreview||selection.manual){cv.fillRect(MAP.x+190,MAP.y+5,230,30,C.panel);txt(cv,'ПРОСМОТР / К GPS',MAP.x+305,MAP.y+26,16,C.yellow,{align:'center'});}
  if(hint){
   cv.roundRect(MAP.x+145,MAP.y+51,MAP.w-290,42,6,[8,12,16,220]);
   txt(cv,'ВРАЩЕНИЕ — МАСШТАБ · НАЖАТИЕ — К GPS',MAP.x+MAP.w/2,MAP.y+79,19,C.text,{align:'center',maxWidth:MAP.w-314});
  }
  txt(cv,'На карте: '+selection.rows.length,MAP.x+MAP.w-18,MAP.y+25,15,C.text,{align:'right'});
  return mapPulseVisible;
 }
}
module.exports={MapScene};
