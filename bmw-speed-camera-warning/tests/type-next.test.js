'use strict';
const assert=require('assert'),path=require('path');
const root=path.resolve(process.argv[2]||path.join(__dirname,'../apps/aurelm_speed_camera_warning'));
const get=n=>require(path.join(root,n));
const atlas=get('cluster-font.json'),screen=get('screen-atlas.json'),font=get('cluster-text');
const nav=get('nav-font.json'),face=font.createFont(nav),style=get('screen-style'),lang=get('i18n');
assert(atlas.style.startsWith('Roboto Condensed'));
assert.strictEqual(atlas.weight,500);
assert(nav.style.startsWith('BMWTypeNext Pro'));
assert.strictEqual(nav.weight,700);
assert(!screen.sheets.regular);
for(const language of ['ru','en','de']){
 lang.setLanguage(language);
 const png=[],cv={fillRect(){},rampRect(){},blit(image){png.push(image);}};
 style.drawNav(cv,'SETTINGS','0.9.106','GPU');
 assert.strictEqual(png.length,7);
 style.tabs.forEach(([id,label],i)=>{
  const title=lang.t(label).toUpperCase();
  assert(Array.from(title).every(face.hasGlyph),title);
  const w=face.width(title,25);
  assert(w<=style.nav.w-34);
  assert.strictEqual(png[i].w,Math.ceil(w)+4);
  style.text(cv,title,20,50,25,id==='SETTINGS'?style.colors.text:style.colors.muted);
  assert.strictEqual(png[png.length-1].w,Math.ceil(font.width(title,25))+4);
  assert(!png[i].d.equals(png[png.length-1].d),'PNG cache mixes tile and ordinary text');
 });
 assert.strictEqual(png[5].w,Math.ceil(font.width('.0.9.106  GPU',17))+4);
 if(require('fs').existsSync(path.join(root,'kit/record.js'))){
  const {Recorder,atlasById}=get('kit/record');
  for(const k of [.765,.92,1.15,1.53]){
   const r=new Recorder(1600,520,{textScale:k});
   style.drawNav(r,'SETTINGS');
   const sheet=screen.sheets['nav'+screen.navSizes.find(n=>n>=25*k)];
   assert.deepStrictEqual(Array.from(r.atlases,atlasById),[sheet]);
   const other=new Recorder(1600,520,{textScale:k});
   style.text(other,'НАСТРОЙКИ',280,80,25,style.colors.text);
   assert.strictEqual(atlasById(other.u[1]),screen.sheets[screen.sizes.find(n=>n>=25*k)]);
  }
 }
}
lang.setLanguage('ru');
console.log('PASS isolated RU/EN navigation labels, original body and version, independent caches');
