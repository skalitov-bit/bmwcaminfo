'use strict';
const assert=require('assert'),fs=require('fs'),path=require('path'),os=require('os'),vm=require('vm');
const js=path.resolve(process.argv[2]);
const {beepState}=require(js+'/overspeed-beeper');
const {SettingsPanel}=require(js+'/settings-panel');
const i18n=require(js+'/i18n');
const now=10000,fix={lat:56,lon:48,speedKmh:40,accuracyM:5,timeMs:now};
const camera={id:'a',limit:60,mapcamTypeCode:1},state={camera,phase:'point',distanceM:300};
const check=(mode,s=state,f=fix,monitor=true,volume=40,force=false)=>beepState(s,f,now,monitor,true,volume,force,mode);
assert.strictEqual(check('always').intervalMs,800);
assert.strictEqual(check('always',Object.assign({},state,{distanceM:30})).intervalMs,300);
assert.strictEqual(check('auto'),null);
assert.strictEqual(check('auto',state,Object.assign({},fix,{speedKmh:80})),null);
const fast=Object.assign({},fix,{speedKmh:81});
assert(check('auto',state,fast));
assert.strictEqual(check('off',state,fast),null);
assert(check('off',state,fix,true,40,true));
const noLimit=Object.assign({},state,{camera:{id:'b',mapcamTypeCode:3}});
assert(check('always',noLimit));
assert.strictEqual(check('auto',noLimit,fast),null);
assert(check('always',Object.assign({},state,{phase:'section',useAverage:true,speedKmh:35})));
assert(check('always',{camera:Object.assign({},camera,{rearCapture:true}),phase:'rear',distanceM:50}));
for(const s of [null,{camera,phase:'end',distanceM:1},{camera,phase:'rear',distanceM:3},
 {camera,phase:'point',distanceM:NaN},{camera,phase:'section',distanceM:-1}])assert.strictEqual(check('always',s),null);
assert.strictEqual(check('always',state,fix,false),null);
assert.strictEqual(check('always',state,fix,true,0),null);
assert.strictEqual(check('always',state,Object.assign({},fix,{timeMs:now-5000})),null);

// Use the packaged settings store without initializing the vehicle SDK.
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'speedcam-beeper-'));
const kit=fs.readFileSync(js+'/kit/mgu.js','utf8');
const Settings=vm.runInNewContext(kit.match(/class Settings \{[\s\S]*?\n\}/)[0]+'; Settings',{fs,path,DATA_DIR:dir});
const spec=require(js+'/kit/app-spec.json'),key='notification_beeper';
const main=fs.readFileSync(js+'/speedcam-main.js','utf8');
const rows=vm.runInNewContext(main.match(/const warningRows=\[[\s\S]*?\n \];/)[0]+'warningRows',{VOLUME_LEVELS:['20','40','60','80','100']});
const r=rows.find(item=>item.key===key);
assert.deepStrictEqual(Array.from(r.values,(v,i)=>[v,r.labels[i]]),spec.settings.find(item=>item.key===key).options);
const noop=()=>{},cv={fillRect:noop,line:noop,rampRect:noop};
try{
 for(const lang of ['ru','en','de'])for(const expanded of [true,false]){
  i18n.setLanguage(lang);
  const store=new Settings(spec.settings),panel=new SettingsPanel();
  store.set(key,'off');store.set('mapcam_voice','off');store.set('audio_force_notifications','off');
  panel.page='sound';
  const index=item=>Math.max(0,item.values.indexOf(store.get(item.key)));
  function draw(){
   const targets={},texts=[];
   panel.draw(cv,{expanded,colors:{},text:(c,t)=>texts.push(i18n.t(t)),heading:noop,drawSelection:noop},
    (c,x,y,w,h,run,id)=>{targets[id]={x,y,w,h,run};},
    {index,rows,health:['',''],get:k=>store.get(k)},
    {active:page=>page===panel.page,set:(k,i)=>{assert.equal(k,key);store.set(k,r.values[i]);}});
   assert(texts.includes({ru:'Всегда',en:'Always',de:'Immer'}[lang]));
   return targets;
  }
  const id='warning-setting-'+key;
  const t=draw()[id+'-always'];
  panel.tap(t.x+t.w/2,t.y+t.h/2);
  assert.equal(new Settings(spec.settings).get(key),'always');
  draw()[id+'-auto'].run();assert.equal(store.get(key),'auto');
  draw()[id+'-always'].run();assert.equal(store.get(key),'always');
  draw()[id].run();assert.equal(store.get(key),'off');
  assert.equal(store.get('mapcam_voice'),'off');
  assert.equal(store.get('audio_force_notifications'),'off');
 }
}finally{fs.unlinkSync(path.join(dir,'settings.json'));fs.rmdirSync(dir);}
console.log('PASS beeper modes, thresholds, cadence, GPS, mute, touch, controller, persistence and RU/EN/DE');
