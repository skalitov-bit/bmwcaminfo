'use strict';
const assert=require('assert'),path=require('path');
const base=path.resolve(process.argv[2]||path.join(__dirname,'../apps/aurelm_speed_camera_warning'));
const load=name=>require(path.join(base,name));
const text=load('cluster-text'),i18n=load('i18n'),{hudLabels}=load('camera-label');
const style=load('banner-text'),compact=load('hud-compact'),{fullHud,footer}=load('cluster-output');
const draw=text.draw;
let frames=0,labels=0;
text.draw=function(...a){
 const [,,,scale,value,,,size,,o]=a;
 assert.equal(scale,2);
 assert(!o||!o.capScale,'Nonuniform scaling: '+value);
 const actual=draw(...a);
 if(o&&[252,182,196,118].includes(o.maxWidth)&&size>=18){
  assert.strictEqual(actual,size,'Unexpected title/model size: '+value);
  assert(!value.endsWith('...'),value);
 }
 labels++;
 return actual;
};
try{
 for(const lang of ['ru','en','de']){
  i18n.setLanguage(lang);
  for(const [typeNamespace,codes] of [['mapcam',[1,2,3,4,5,6,7,8,9,11,13,15,16,20,22,102]],['estrelka',[15,16,68,155,156,192,194,199,200,208,210,211,227]]]){
   for(const typeCode of codes)for(const rearCapture of [false,true]){
    const camera={typeNamespace,typeCode,limit:rearCapture?130:60,rearCapture,camera_model:'МУЛЬТАРАДАР'};
    const raw=hudLabels(camera).control;
    for(const [size,width] of [[21.6,252],[21.6,182],[22.8,196]]){
     const result=style.title(raw,size,width);
     assert(text.width(result,size)<=width,result);
     if(raw.includes('В СПИНУ'))assert(result.includes(lang==='de'?'HINTEN':lang==='en'?'REAR':'В СПИНУ'),result);
     if(lang!=='ru')assert(!/[А-ЯЁ]/.test(result),result);
    }
    const e={camera,distanceM:1000,phase:rearCapture?'rear':'point',type:'speeding',accuracyDegraded:true};
    fullHud.frame(e,false);fullHud.frame(e,true);compact.frame(e,footer(e),true);
    frames+=3;
   }
  }
  for(const v of ['ПОСЛЕ / ПРЕВЫШЕНИЕ','УЧАСТОК / ПРЕВЫШЕНИЕ','ЧАСТ. СРЕДНЯЯ 123']){
   assert(text.width(style.status(v,14.4,112),14.4)<=112);
  }
  for(const model of ['СТРЕЛКА','АВТОПАТРУЛЬ','МУЛЬТАРАДАР','АВТОУРАГАН','ФОТОФИНИШ']){
   assert.strictEqual(style.model(model,18,118),i18n.t(model).toUpperCase());
  }
  assert(text.width(style.model('X'.repeat(48),18,118),18)<=118);
  assert.equal(style.distance(987),lang==='ru'?'987 м':'987 m');
  for(const n of [20,60,90,100,110,120,130,250]){
   const px=Buffer.alloc(128*128*4);
   style.limit(px,128,128,2,32,32,n,38.4);
   let min=128,max=-1;
   for(let p=3;p<px.length;p+=4)if(px[p]){
    const y=Math.floor(p/512);min=Math.min(min,y);max=Math.max(max,y);
   }
   assert(max>min&&Math.abs((min+max+1)/2-64)<=1,'Speed sign centre '+n);
  }
 }
}finally{text.draw=draw;i18n.setLanguage('ru');}
console.log('PASS banner typography: '+frames+' frames, '+labels+' labels, RU/EN/DE, three layouts, rear capture, GPS, speed limits');
