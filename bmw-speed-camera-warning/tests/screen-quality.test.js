'use strict';
const assert=require('assert'),path=require('path');
const root=path.resolve(process.argv[2]),get=name=>require(path.join(root,name));
const {Canvas}=get('kit/canvas'),{Display}=get('kit/display');
const {geometry,softwareImage}=get('kit/responsive-display');
const {atlasById,play}=get('kit/record'),spec=get('kit/app-spec.json');
const {text}=get('screen-style'),data=get('screen-atlas.json');
const d=Object.assign(Object.create(Display.prototype),{
 spec,screen:spec.screens[0],recorders:new Map(),active:()=>true,own:()=>true
});
const integer=n=>assert(Math.abs(n-Math.round(n))<0.0005,'pixel edge '+n);
for(const [w,h] of [[1280,480],[1440,540],[1920,720],[1920,1080],[2560,960]]){
 const p=d.place=geometry({w,h}),k=p.scale;
 const cv=d.canvas(1600,520);
 cv.line(10,26,250,26,1,'#ffffff');
 integer(cv.f[2]*k+p.oy-cv.f[5]*k/2);
 integer(cv.f[5]*k);
 cv.line(1.25,2.5,35,33,1,'#ffffff');
 assert.strictEqual(cv.f[8],1.25);
 for(const size of [14,18,22,28,36,55,96]){
  const r=d.canvas(1600,520);
  text(r,'КАРТА MAP',20,120,size,'#ffffff');
  const f=atlasById(r.u[1]);
  assert.strictEqual(f.size,data.sizes.find(n=>n>=size*k)||96);
  integer((r.f[5]+f.glyphs['К'][5]*(-size/f.size))*k+p.oy);
 }
 for(const kind of ['camera','school','bump','police']){
  const icon=kind==='school'||kind==='bump'?get('hazard-icon').forKind(kind):get(kind+'-icon');
  const r=d.canvas(1600,520);
  icon.drawCanvas(r,10,5,54,45,[255,255,255]);
  const result=play(r.words(),new Canvas(80,60).clear('#000000'));
  assert(result.d.some((v,i)=>i%4===0&&v>128),kind+' missing');
 }
}
assert(Object.values(data.sheets).reduce((n,f)=>n+f.atlasW*f.atlasH,0)<=2*1024*1024);
const page=new Canvas(1600,520).clear('#000000');
page.fillRect(400,0,800,520,'#ffffff');
const result=softwareImage(page,{w:1920,h:720});
const row=result.d.slice(300*result.w*4,301*result.w*4);
assert(row.some((v,i)=>i%4===0&&v>0&&v<255),'interpolated edge');
assert(row.every((v,i)=>i%4!==3||v===255),'opaque');
console.log('PASS central screen sizes, glyph baseline, thin strokes, unchanged diagonal, four icons, atlas budget and PNG interpolation');
