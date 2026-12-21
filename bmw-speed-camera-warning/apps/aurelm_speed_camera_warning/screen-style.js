'use strict';
const font=require('./cluster-text'),i18n=require('./i18n');
let hudCanvas;
const colors={bg:'#000000',panel:'#08090b',road:'#333b45',edge:'#56616d',text:'#f5f9fc',muted:'#a9becf',blue:'#f5f9fc',red:'#d32c36',green:'#f5f9fc',yellow:'#ffcd4a',grid:'#1b232d'};
const tabs=[['MAP','КАРТА'],['RADAR','РАДАР'],['ADD','ДОБАВИТЬ'],['MY','МОИ КАМЕРЫ'],['SETTINGS','НАСТРОЙКИ']];
const nav={x:20,y:24,w:222,h:(518-24)/tabs.length,gap:0};
const content={x:266,y:74,w:1314,h:398};
const cache=new Map();let cacheBytes=0;
const backgrounds=new Map();let backgroundBytes=0;
function cachedBackground(cv,key,x,y,w,h,draw){
 if(cv.recording!==true||typeof cv.blit!=='function'||![x,y,w,h].every(Number.isInteger)||w<=0||h<=0)return false;
 let layer=backgrounds.get(key);
 if(!layer){
  const bytes=w*h*4;
  // Do not create/evict an unbounded sequence of remote textures.
  if(backgrounds.size>=16||backgroundBytes+bytes>2*1024*1024)return false;
  const record=require('./kit/record');
  if(typeof record.makeLayer!=='function')return false;
  layer=record.makeLayer(w,h,draw);backgrounds.set(key,layer);backgroundBytes+=bytes;
 }
 cv.blit(layer,x,y);return true;
}
const navFont=font.createFont(require('./nav-font.json'));
function text(cv,value,x,baseline,size,color,options,face=font){
 const o=options||{},s=i18n.t(value).toUpperCase().replace(/[·•]/g,'/').replace(/[—−–]/g,'-').replace(/×/g,'X').replace(/[«»]/g,'').replace(/,/g,o.preserveCommas?',':' ');
 size=face.fittedSize(s,size,o.maxWidth||Math.max(1,1580-x));
 if(cv.recording===true){
  if(!hudCanvas)hudCanvas=require('./hud-canvas');
  return hudCanvas.text(cv,s,x,baseline-face.capHeight(size),size,color,o,face);
 }
 const rgb=color.match(/[a-f\d]{2}/gi).map(v=>parseInt(v,16));
 const inset=face.topInset(s,size),key=JSON.stringify([s,size,color,face===navFont]);let image=cache.get(key);
 if(!image){
  const w=Math.max(1,Math.ceil(face.width(s,size))+4),h=Math.ceil(size*1.5)+4+inset;
  image={w,h,d:Buffer.alloc(w*h*4)};face.draw(image.d,w,h,1,s,2,2+inset,size,rgb);
  if(image.d.length<=8*1024*1024){
   while(cache.size&&(cache.size>=160||cacheBytes+image.d.length>8*1024*1024)){const k=cache.keys().next().value;cacheBytes-=cache.get(k).d.length;cache.delete(k);}
   cache.set(key,image);cacheBytes+=image.d.length;
  }
 }
 let left=x-2;if(o.align==='center')left-=face.width(s,size)/2;else if(o.align==='right')left-=face.width(s,size);
 cv.blit(image,Math.round(left),Math.round(baseline-face.capHeight(size)-2-inset));return size;
}
function tabAt(x,y){
 if(x<nav.x||x>=nav.x+nav.w)return null;
 const i=Math.floor((y-nav.y)/(nav.h+nav.gap));
 return i>=0&&i<tabs.length&&y>=nav.y+i*(nav.h+nav.gap)&&y<nav.y+i*(nav.h+nav.gap)+nav.h?tabs[i][0]:null;
}
function drawSelection(cv,x,y,w,h,overlay){
 if(!overlay&&cachedBackground(cv,'selected:'+w+':'+h,x,y,w,h,c=>selectionPixels(c,0,0,w,h,false)))return;
 selectionPixels(cv,x,y,w,h,overlay);
}
function drawFocus(cv,x,y,w,h){
 // Translucent focus for controls whose labels have already been painted.
 selectionPixels(cv,x,y,w,h,true,true);
}
// One interpolated horizontal ramp per surface. Shared stops let renderd
// upload each palette only once, regardless of tile width or screen scale.
const graphite=['#111214','#08090b'];
function fade(rgb,alpha){
 return [1,.957,.844,.684,.5,.316,.156,.043,0].map(t=>rgb.concat(Math.round(alpha*t)));
}
function palette(accent,rgb,left){
 return {accent,fill:[left,colors.panel],tint:fade(rgb,28),edge:fade(rgb,255)};
}
const selected=palette(colors.red,[211,44,54],'#301216');
const focused=palette('#8e8e8e',[142,142,142],'#2a2a2a');
function selectionPixels(cv,x,y,w,h,overlay,gray){
 const p=gray?focused:selected;
 cv.rampRect(x,y,w,h,0,overlay?p.tint:p.fill);
 cv.rampRect(x,y,w,1,0,p.edge);
 cv.rampRect(x,y+h-1,w,1,0,p.edge);
 cv.fillRect(x,y,Math.min(4,w),h,p.accent);
}
function drawNavTile(cv,id,active,version,renderMode,gray){
 const i=tabs.findIndex(t=>t[0]===id);if(i<0)return;
 const label=tabs[i][1],y=Math.round(nav.y+i*nav.h),h=Math.round(nav.y+(i+1)*nav.h)-y,on=active===id;
  if(on)drawSelection(cv,nav.x,y,nav.w,h);
  else if(gray){if(!cachedBackground(cv,'nav-focus:'+nav.w+':'+h,nav.x,y,nav.w,h,c=>selectionPixels(c,0,0,nav.w,h,false,true)))selectionPixels(cv,nav.x,y,nav.w,h,false,true);}
  else if(!cachedBackground(cv,'nav:'+nav.w+':'+h,nav.x,y,nav.w,h,c=>navBackground(c,0,0,nav.w,h)))navBackground(cv,nav.x,y,nav.w,h);
  const title=i18n.t(label).toUpperCase();
  const face=Array.from(title).every(navFont.hasGlyph)?navFont:font;
  text(cv,title,nav.x+20,y+h/2+face.capHeight(25)/2,25,on?colors.text:colors.muted,{maxWidth:nav.w-34},face);
  if(id==='SETTINGS'&&version){
   const suffix='.'+version+(renderMode?'  '+renderMode:''),right=nav.x+nav.w-12,baseline=y+h-10;
   text(cv,suffix,right,baseline,17,colors.muted,{align:'right'});
   // A small v shares the baseline with the version; the UI atlas is uppercase.
   text(cv,'V',right-font.width(suffix,17)-1,baseline,12,colors.muted,{align:'right'});
  }
}
function drawNav(cv,active,version,renderMode){
 tabs.forEach(([id])=>drawNavTile(cv,id,active,version,renderMode,false));
}
function drawNavFocus(cv,id,state){
 if(!state||state.active===id)return;
 drawNavTile(cv,id,state.active,state.version,state.renderMode,true);
}
function navBackground(cv,x,y,w,h){
 cv.rampRect(x,y,w,h,0,graphite);
}
function heading(cv,title,detail){
 text(cv,title,content.x,46,30,colors.text,{maxWidth:760});
 if(detail)text(cv,detail,1580,44,17,colors.muted,{align:'right',maxWidth:500});
 cv.line(content.x,60,1580,60,2,'#28323d');
}
function speedSign(cv,limit,x,y,r){
 cv.circle(x,y,r,colors.red);cv.circle(x,y,r*26/32,'#ffffff');
 const size=font.fittedSize(String(limit),r,1.38*r);
 text(cv,limit,x,y+font.capHeight(size)/2,size,'#141d26',{align:'center',maxWidth:1.38*r});
}
module.exports={text,colors,tabs,nav,content,tabAt,drawNav,drawNavFocus,drawSelection,drawFocus,heading,speedSign};
