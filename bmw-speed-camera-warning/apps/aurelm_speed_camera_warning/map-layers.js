'use strict';
// A single display-space window per layer. Positions are always relative to
// its original anchor, never accumulated or fed back into warning queries.
class Window{
 store(center,scale,heading,area,project){
  const origin=project(center.lat,center.lon);
  this.anchor={lat:center.lat,lon:center.lon,scale,heading,w:area.w,h:area.h,x:origin[0],y:origin[1]};
 }
 offset(center,scale,heading,area,project,margin,turns=false){
  const a=this.anchor;
  if(!a||a.scale!==scale||(!turns&&a.heading!==heading)||a.w!==area.w||a.h!==area.h)return null;
  const origin=project(center.lat,center.lon);
  if(a.x!==origin[0]||a.y!==origin[1])return null;
  // Limit error from the longitude scale changing with latitude to <0.1 px.
  const cos=lat=>Math.cos(lat*Math.PI/180);
  if(Math.abs(cos(center.lat)/cos(a.lat)-1)*(area.w+area.h)>.09)return null;
  const p=project(a.lat,a.lon),dx=p[0]-a.x,dy=p[1]-a.y;
  return Math.max(Math.abs(dx),Math.abs(dy))<=margin?[dx,dy]:null;
 }
}
class CameraLayer extends Window{
 prepare(rows,center,scale,heading,area,project,selected,active){
  const margin=12,left=area.x+14,right=area.x+area.w-14,top=area.y+54,bottom=area.y+area.h-14;
  const offset=this.selected===selected&&this.active===active&&this.rows&&this.rows.length===rows.length&&
   rows.every((c,i)=>{
    const prior=this.rows[i];
    return c===prior||c.id===prior.id&&c.lat===prior.lat&&c.lon===prior.lon&&c.limit===prior.limit;
   })&&this.offset(center,scale,heading,area,project,margin);
  if(!offset){
   this.store(center,scale,heading,area,project);
   this.rows=rows.slice();this.selected=selected;this.active=active;
   this.points=[];
   for(const c of rows){
    const p=project(c.lat,c.lon);
    if(p[0]>=left-margin&&p[0]<=right+margin&&p[1]>=top-margin&&p[1]<=bottom+margin)
     this.points.push({camera:c,x:p[0],y:p[1],p:p.slice(),priority:c.id===active?0:c.id===selected?1:2});
   }
   this.sorted=this.points.slice().sort((a,b)=>a.priority-b.priority||b.y-a.y);
  }
  const dx=offset?offset[0]:0,dy=offset?offset[1]:0;
  for(const item of this.points){
   const p=item.p;p[0]=item.x+dx;p[1]=item.y+dy;
   item.visible=p[0]>=left&&p[0]<=right&&p[1]>=top&&p[1]<=bottom;
  }
  return !!offset;
 }
}
// Cache simplified, projected polylines, not a resampled bitmap. Clip anew at
// the moving edge, preserving road priority, the 1200-segment cap and labels.
class RoadLayer extends Window{
 prepare(reader,groups,center,scale,heading,area,project){
  const offset=this.groups===groups&&this.version===reader.version&&this.offset(center,scale,heading,area,project,82,true);
  // candidates() already limits combined translation and rotation. Always
  // rotate from the original projection, including across north (359 -> 0).
  if(offset){
   // East-west metres per degree vary with latitude. Correct them before
   // rotation so even very short segments at the clip boundary survive.
   const rad=Math.PI/180,a=this.anchor.heading*rad,b=heading*rad;
   const c=Math.cos(b-a),s=Math.sin(b-a);
   const k=Math.cos(center.lat*rad)/Math.cos(this.anchor.lat*rad)-1;
   const ex=k*Math.cos(a),ey=-k*Math.sin(a);
   this.xx=c+ex*Math.cos(b);this.xy=s+ey*Math.cos(b);
   this.yx=-s-ex*Math.sin(b);this.yy=c-ey*Math.sin(b);
   this.transform=!!(k||b!==a);
   this.dx=offset[0];this.dy=offset[1];return true;
  }
  this.transform=false;this.project=project;
  this.store(center,scale,heading,area,project);
  this.groups=groups;this.version=reader.version;this.dx=this.dy=0;
  this.paths=new Map();this.vertices=0;
  return false;
 }
 path(road){
  const project=this.project;
  let points=this.paths.get(road);
  if(points)return points;
  const pts=road[6];
  points=[project(pts[1]/1e6,pts[0]/1e6)];
  for(let i=2;i<pts.length;i+=2){
   const p=project(pts[i+1]/1e6,pts[i]/1e6),a=points[points.length-1];
   const dx=p[0]-a[0],dy=p[1]-a[1];
   if(i===pts.length-2||dx*dx+dy*dy>=6.25)points.push(p);
  }
  // Newly visible roads use the same anchor as previously cached vertices.
  if(this.vertices+points.length<=8192){
   this.paths.set(road,points);this.vertices+=points.length;
  }
  return points;
 }
}
module.exports={CameraLayer,RoadLayer};
