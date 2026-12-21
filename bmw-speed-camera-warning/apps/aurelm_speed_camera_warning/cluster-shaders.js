'use strict';
// Cluster Render 0.5.7, GLSL ES 1.00. Straight alpha, top-left UV.
// All coordinates below are in the original supersampled textures.
const text=require('./cluster-text'),control=require('./control-intro'),plate=require('./kombi-backplate');
// Lossless packing: the RGBA channels are four independent alpha masks.
 // Colour compression (ETC2) would mix the edges of unrelated digits.
const AW=300,AH=228;
const cells=[[0,6,84],[84,4,87],[171,8,126]];
let cached;
function atlas(){
 if(cached)return cached;
 // Avoid rasterising twelve glyphs and three icons on the first HUD alert.
 try{
  const sheet=require('zlib').inflateSync(Buffer.from(require('./banner-digits.json'),'base64'));
  if(sheet.length===AW*AH*4)return cached=sheet;
 }catch(_){/* Development builds can regenerate the sheet from original masks. */}
 return cached=buildAtlas();
}
function buildAtlas(){
 const image=Buffer.alloc(AW*AH*4);
 // Four monochrome glyphs per RGBA cell. Keep a transparent bilinear gutter.
 Array.from('0123456789mм').forEach((ch,i)=>{
  const g=text.raster(ch);
  if(g.size!==192||g.x!==0||g.y< -3||g.y+g.h>143||g.w>146||
     g.advance!==[96,143,126][i<10?0:i-9])throw Error('cluster font geometry');
  const [left,trim,width]=cells[Math.floor(i/4)];
  for(let y=0;y<g.h;y++)for(let x=0;x<g.w;x++){
   const a=g.alpha[y*g.w+x];
   if(!a)continue;
   if(x<=trim||x>=trim+width-1)throw Error('cluster font gutter');
   image[((g.y+4+y)*AW+left+x-trim)*4+i%4]=a;
  }
 });
 for(let i=0;i<3;i++){
  const src=control.sprite(77,i);
  for(let y=0;y<77;y++)src.copy(image,((149+y)*AW+1+i*80)*4,y*308,(y+1)*308);
 }
 return image;
}
const {HZ,BLEND_MS}=require('./metre-track');
// Both clock variants keep the original static branch for stops / GPS /
// labels. u_live.w carries the sample's timestamp; u_step limits its life.
// The native clock is periodic. Allow a small early tick and never project
// beyond the lease. A display with an unrelated epoch holds the input value.
function clockFor(mode){
 if(mode!=='native'&&mode!=='forced')return {fn:'',elapsed:'u_step'};
 const clock=mode==='forced'?
  'float dt=(u_time-u_live.w)*1000.;':
  'float dt=(mod(u_time-u_live.w+1800.,3600.)-1800.)*1000.;';
 const fn=`uniform highp float u_time;
float elapsedMs(){
 ${clock}
 if(dt < -80. || dt > u_step+150.) return 0.;
 return clamp(dt,0.,u_step);
}`;
 return {fn,elapsed:"elapsedMs()"};
}
function common(clock){return `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_base;
uniform vec4 u_live;
uniform vec3 u_from;
uniform float u_step;${clock.fn}
// Negative u_from.z selects a bounded motion track. Both the stripe and
// the number use the same local clock, including the GPS correction.
float distanceAt(float ms){
 return max(1.,u_live.x-u_from.x*ms*.001+u_from.y*max(0.,1.-ms/${BLEND_MS}.));
}
float progress(){
 if(u_from.z<0.)return 1.-.8*min(1.,distanceAt(${clock.elapsed})/(-u_from.z));
 return mix(u_from.y,u_live.y,clamp(u_step/200.,0.,1.));
}
vec3 ink(){return mix(vec3(255.,205.,74.),vec3(211.,44.,54.),u_live.z)/255.;}
vec4 over(vec4 a, vec4 b){
 float k=a.a*(1.-b.a);
 return vec4((a.rgb*k+b.rgb*b.a)/max(k+b.a,0.00001),k+b.a);
}
`;
}
function cardFor(layout,mode){
 const clock=clockFor(mode);
 return common(clock)+`
uniform sampler2D u_sheet;
uniform vec4 u_box;
uniform vec4 u_geo;
uniform vec4 u_font;
uniform vec3 u_mask;
uniform vec2 u_hub;
uniform float u_grow;
const vec2 sheetSize=vec2(${AW}.0,${AH}.0);
vec4 metres(vec2 pos){
 // Source font units, same origin and baseline as cluster-text.draw.
 // Pick the layout of the displayed number, including intermediate 1000 / 100.
 float ms=u_step-u_from.z;
 // Tolerate both integer-millisecond keys and a fractional display clock.
 float frame=clamp(floor((ms+.5)*.03),0.,3.);
 float m=floor(mix(u_from.x,u_live.x,frame/3.)+.5);
 if(u_from.z<0.){
  float t=floor((${clock.elapsed}+u_live.y+.5)*${HZ}./1000.)*(1000./${HZ}.)-u_live.y;
  m=floor(distanceAt(t)+.5);
 }
 float n=m<100.?(m<10.?1.:2.):(m<1000.?3.:(m<10000.?4.:(m<100000.?5.:6.)));
 float width=n*96.+44.+u_font.z;
 float scale=min(u_font.x,u_font.y/width);
 vec2 q=vec2(pos.x-(u_box.z-width*scale)*.5,pos.y-4.)/scale;
 float col=floor(q.x/96.);
 float id=0.;
 if(q.x<0. || q.y< -3. || q.y>143.)return vec4(0.);
 if(col<n){
  float divisor=floor(pow(10.,n-col-1.)+0.5);
  id=mod(floor(m/divisor),10.);
  q.x-=96.*col;
 }else{
  q.x-=96.*n+44.;
  if(q.x<0. || q.x>=u_font.z)return vec4(0.);
  id=10.+u_font.w;
 }
 vec3 cell=id<4.?vec3(${cells[0].map(x=>x+'.').join(',')}):
    (id<8.?vec3(${cells[1].map(x=>x+'.').join(',')}):vec3(${cells[2].map(x=>x+'.').join(',')}));
 float u=cell.x+clamp(q.x-cell.y,.5,cell.z-.5);
 vec4 glyph=texture2D(u_sheet,vec2(u,q.y+4.)/sheetSize);
 float c=mod(id,4.);
 return vec4(ink(),c<0.5?glyph.r:c<1.5?glyph.g:c<2.5?glyph.b:glyph.a);
}
vec4 badge(vec4 base,vec2 p,vec2 start,vec2 finish,float id,float t){
 float w=6.+floor(71.*t);
 vec2 corner=floor(mix(start,finish,t)-w*.5+.5);
 vec2 uv=(p-corner)/w;
 if(min(uv.x,uv.y)<0. || max(uv.x,uv.y)>=1.)return base;
 vec2 at=clamp(uv*77.,vec2(.5),vec2(76.5));
 return over(base,texture2D(u_sheet,(at+vec2(1.+80.*id,149.))/sheetSize));
}
${require('./banner-effect')(layout)}
void main(){
 vec2 p=v_uv*u_geo.xy;
 vec2 q=p-u_box.xy;
 if(u_live.x>=0. && min(q.x,q.y)>=0. && q.x<u_box.z && q.y<u_box.w){
  gl_FragColor=metres(q);return;
 }
 if(u_live.x>=0. && u_geo.w>0. && p.y<10.){
  float r=u_geo.w*progress();
  gl_FragColor=vec4(ink(),1.-smoothstep(.8*r,r,abs(p.x-u_geo.z)));return;
 }
 vec4 base=labels(u_live.x<0.?vec4(0.):symbols(p),p);
 if(u_live.x<0.){gl_FragColor=base;return;}
 vec2 b=p-u_hub;
 if(abs(b.x)<80. && abs(b.y)<80.){
  float t=u_grow*(1.+u_grow-u_grow*u_grow);
  if(u_mask.x>.5)base=badge(base,b,vec2(-30.,20.),vec2(-37.5,38.5),0.,t);
  if(u_mask.y>.5)base=badge(base,b,vec2(-30.,-20.),vec2(-37.5,-38.5),1.,t);
  if(u_mask.z>.5)base=badge(base,b,vec2(10.,0.),vec2(29.5,.5),2.,t);
 }
 gl_FragColor=base;
}`;
}
function backingFor(mode){return common(clockFor(mode))+`
uniform float u_axis;
uniform vec2 u_plate;
const vec2 page=vec2(${plate.PACK_W}.0,${7+plate.IH/2}.0);
vec4 atIndex(float i){
 return texture2D(u_base,(vec2(mod(i,page.x),floor(i/page.x))+.5)/page);
}
void main(){
 vec2 p=v_uv*vec2(${plate.IW}.0,${plate.IH}.0);
 float sx=u_axis-abs(p.x-u_axis);
 float row=floor(p.y);
 float x=clamp(sx-${plate.PACK_X}.0,.5,page.x-.5);
 vec4 masks=texture2D(u_base,vec2(x,7.5+floor(row*.5))/page);
 vec2 pair=mod(row,2.)<.5?masks.rg:masks.ba;
 float alpha=mix(pair.x,pair.y,u_plate.x)*u_plate.y;
 vec4 base=vec4(atIndex(4.*page.x+row).rgb,alpha);
 float dx=abs(p.x-${plate.IW/2}.0);
 float r=progress()*${plate.HALF}.0;
 if(dx<r && p.y<32.){
  float i=floor(p.x)-${plate.IW/2-plate.HALF}.0;
  vec4 profiles=atIndex(i);
  vec2 edge=mix(profiles.rg,profiles.ba,u_plate.x);
  float top=dot(edge,vec2(255.,255./256.));
  float a=smoothstep(0.,progress()*${plate.FADE}.0,r-dx);
  float cover=clamp(min(p.y+.5,top+${plate.EDGE*plate.S}*a)-max(p.y-.5,top),0.,1.);
  base=over(base,vec4(ink(),cover*a));
 }
 gl_FragColor=base;
}`;
}
const backing=backingFor();
const ring=`
precision highp float;
varying vec2 v_uv;
uniform float u_pulse;
void main(){
 float d=length((v_uv-.5)*168.);
 float a=clamp(min(70.-d,d-66.),0.,1.);
 gl_FragColor=vec4(vec3(211.,44.,54.)/255.,a*u_pulse);
}`;
module.exports={cardFor,backingFor,backing,ring,atlas,buildAtlas,AW,AH};
