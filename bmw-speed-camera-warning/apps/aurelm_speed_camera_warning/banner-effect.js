'use strict';
const data=require('./banner-params');
// Addresses for glyphs, pre-rendered symbols and sign anchors are all in
// supersampled pixels. No per-camera texture, raster patch or shape change.
module.exports=function effect(layout){
 const short=layout==='short',map=layout==='map';
 const sx=short?260:map?606:538,sy=short?136:map?116:130;
 return `
uniform vec4 u_symbol;
uniform vec4 u_lines[4];
uniform vec4 u_letters[${data.offsets[4]/4}];
const vec2 page=vec2(${data.W}.,${data.H}.);
float channel(vec4 a,float i){return i<.5?a.r:i<1.5?a.g:i<2.5?a.b:a.a;}
float letter(float i){return channel(u_letters[int(floor(i*.25))],mod(i,4.));}
vec4 caption(vec4 base,vec2 p,vec4 line,float first){
 float count=mod(line.w,128.);
 if(count<.5)return base;
 vec2 q=(p-line.xy)/line.z;
 if(q.y< -52.||q.y>194.||q.x<0.)return base;
 float lo=0.,hi=count;
 for(int k=0;k<6;k++){
  if(hi-lo<1.5)break;
  float mid=floor((lo+hi)*.5);
  if(floor(letter(first+mid)/128.)<=q.x)lo=mid;
  else hi=mid;
 }
 float code=letter(first+lo),id=mod(code,128.);
 q.x-=floor(code/128.);
 vec2 uv=(q+vec2(8.,56.))*.25;
 float cell=floor(id*.25);
 vec4 meta=floor(texture2D(u_base,vec2(160.5+cell,132.5)/page)*255.+.5);
 vec2 origin=2.*meta.xy;
 if(uv.x>=meta.z-.5||uv.y<.5||uv.y>=meta.w-.5)return base;
 float a=channel(texture2D(u_base,(origin+uv)/page),mod(id,4.));
 float c=floor(line.w/128.);
 vec3 rgb=c<.5?vec3(245.,249.,252.):c<1.5?vec3(169.,190.,207.):c<2.5?vec3(211.,44.,54.):vec3(255.,205.,74.);
 return over(base,vec4(rgb/255.,a));
}
vec4 labels(vec4 base,vec2 p){
 ${data.offsets.slice(0,4).map((off,i)=>'base=caption(base,p,u_lines['+i+'],'+off+'.);').join('\n ')}
 return base;
}
vec4 symbols(vec2 p){
 vec4 base=vec4(0.);
 vec2 b=p-u_hub;
 if(u_symbol.x>.5)b.x-=${short?'80.':'0.'};
 if(abs(b.x)<80.&&abs(b.y)<66.){
  vec2 uv=b+vec2(80.,66.);
  if(u_symbol.x<.5)base=texture2D(u_base,uv/page);
  else base=vec4(vec3(245.,249.,252.)/255.,channel(texture2D(u_base,(uv+vec2(160.,0.))/page),u_symbol.x-1.));
 }
 vec2 d=p-vec2(${sx}.,${sy}.);
 if(u_symbol.y<0.||abs(d.y)>=68.||abs(d.x)>=80.)return base;
 if(u_symbol.y<.5){
  if(abs(d.y)>=54.)return base;
  ${short?`vec2 corner=abs(d)-vec2(54.,43.5);
  float sdf=length(max(corner,vec2(0.)))+min(0.,max(corner.x,corner.y))-6.;
  base.a*=clamp(sdf-3.5,0.,1.);`:''}
  float a=channel(texture2D(u_base,(d+vec2(80.,186.))/page),u_symbol.z);
  return over(base,vec4(vec3(${map?'169.,190.,207.':'245.,249.,252.'})/255.,a));
 }
 float radius=length(d);
 ${short?'base.a*=clamp(radius-67.5,0.,1.);':''}
 if(radius>64.5)return base;
 vec4 signBg=vec4(vec3(211.,44.,54.)/255.,clamp(64.5-radius,0.,1.));
 if(radius<52.5)signBg=vec4(1.,1.,1.,clamp(52.5-radius,0.,1.));
 float n=u_symbol.w,scale=min(.4,84./(n*96.));
 vec2 q=d/scale+vec2(48.*n,68.5);
 float col=floor(q.x/96.);
 if(col<0.||col>=n||q.y< -3.||q.y>143.)return signBg;
 float id=mod(floor(u_symbol.y/floor(pow(10.,n-col-1.)+.5)),10.);
 vec3 cell=id<4.?vec3(0.,6.,84.):id<8.?vec3(84.,4.,87.):vec3(171.,8.,126.);
 float u=cell.x+clamp(q.x-96.*col-cell.y,.5,cell.z-.5);
 float a=channel(texture2D(u_sheet,vec2(u,q.y+4.)/sheetSize),mod(id,4.));
 return over(signBg,vec4(vec3(20.,29.,38.)/255.,a));
}
`;
};
