'use strict';
const font=require('./cluster-text'),banner=require('./banner-text'),i18n=require('./i18n');
const {FONT,FULL}=require('./hud-compact'),{hudLabels}=require('./camera-label');
const {policeKind}=require('./point-kind'),{hazardKind}=require('./notification-types');
const {gpsMessage}=require('./gps-message');
const atlas=require('./banner-atlas.json'),glyphs=Array.from(atlas.alphabet);
const offsets=[0,64,96,144,176],ids=new Map(glyphs.map((c,i)=>[c,i]));
const advances=glyphs.map(g=>font.raster(g).advance);
const unpacked={};
function texture(layout){
 if(!unpacked[layout]){
  const buf=require('zlib').inflateSync(Buffer.from(atlas.layouts[layout],'base64'));
  const plate=require('./kombi-backplate');
  const area=layout==='plate'?plate.PACK_W*(7+plate.IH/2):atlas.W*atlas.H;
  if(buf.length!==area*4)throw Error('banner atlas size');
  unpacked[layout]=buf;
 }
 return unpacked[layout];
}
// A character is a glyph ID and a pen position in 192-unit font space.
// Packed integers stay exact even in a 24-bit GLSL float mantissa.
function line(value,x,y,size,maxWidth,colour,row){
 if(!value)return null;
 const s=Array.from(i18n.t(value).toUpperCase()),cap=offsets[row+1]-offsets[row];
 if(s.length>cap)s.splice(cap-3,Infinity,'.','.','.');
 let width=0;
 const letters=s.map(ch=>{
  const id=ids.has(ch)?ids.get(ch):ids.get('?'),packed=width*128+id;
  width+=advances[id];
  return packed;
 });
 const step=Math.min(size/96,2*maxWidth/Math.max(1,width));
 return {geo:[x*2-width*step/2,y*2,step,s.length+colour*128],letters};
}
function content(layout,c,lang){
 const short=layout==='short',map=layout==='map',police=policeKind(c),hazard=hazardKind(c);
 const label=hudLabels(c),x=map?210:short?100:FULL.center;
 const title=short&&police==='stationary'?'СТАЦИОНАРНЫЙ ПОСТ ДПС':label.control;
 const size=short?FONT.shortTitle:FONT.title,width=short?196:map?182:FULL.stripeWidth;
 const limit=Number(c.limit);
 const sign=police||hazard&&!short?-1:Number.isFinite(limit)&&limit>0?Math.round(limit):hazard?-1:0;
 const icon=police?1:hazard==='school'?2:hazard?3:0;
 const digits=sign>0?String(sign).length:0;
 if(digits>6)throw Error('limit range');
 return {
  symbol:[icon,sign,lang==='de'?2:lang==='en'?1:0,digits],
  title:line(banner.title(title,size,width),x,short?12:map?8:11,size,width,0,0),
  model:!short&&label.model?line(banner.model(label.model,18,118),x,map?32:33,18,118,1,1):null
 };
}
function rows(layout,card,status){
 const short=layout==='short',map=layout==='map',x=short?100:map?210:FULL.center;
 const gps=status.text.indexOf('🛰')===0;
 const below=!short&&!map&&!status.notice&&(gps||font.width(status.text,FONT.status)>FULL.width);
 const width=short?196:map?(gps?196:168):below?192:FULL.width;
 return [card.title,card.model,
  line(banner.status(status.text,FONT.status,width),x,short?152:map?(gps?96:91):below?101:87,
   FONT.status,width,status.color[0]===211?2:0,2),
  line(status.notice,x,short?171:105,short?FONT.shortNotice:FONT.notice,short?196:168,3,3)];
}
function gps(layout,status){
 const short=layout==='short';
 return [line(gpsMessage(status==='reserve'?'lost':status),short?100:layout==='map'?210:FULL.center,
  short?206:98,short?FONT.shortNotice:FONT.status,short?196:260,3,0)];
}
function bind(scene,item,lines){
 const geo=Array(16).fill(0),letters=Array(offsets[4]).fill(0);
 lines.forEach((v,i)=>{
  if(!v)return;
  v.geo.forEach((n,j)=>geo[4*i+j]=n);
  v.letters.forEach((n,j)=>letters[offsets[i]+j]=n);
 });
 scene.value(item,'u_lines',geo);
 scene.value(item,'u_letters',letters);
}
module.exports={content,rows,gps,bind,texture,W:atlas.W,H:atlas.H,offsets};
