'use strict';
const assert=require('assert'),path=require('path');
const {CityMapPanel}=require('../apps/aurelm_speed_camera_warning/city-map-panel');
const packed=path.resolve(process.argv[2]),{Display}=require(packed+'/kit/display'),{Recorder}=require(packed+'/kit/record'),style=require(packed+'/screen-style');
const countries=['Berlin','Bavaria','Hesse','Saxony','Bremen','Hamburg','Saarland','Brandenburg','Thuringia','Lower Saxony','Baden-Wuerttemberg','Saxony-Anhalt','North Rhine-Westphalia','Schleswig-Holstein','Mecklenburg-Western Pomerania','Rhineland-Palatinate'];
const entries=countries.map((name,i)=>({id:'de-state-'+i,name,bytes:1000,createdAt:'2026-11-25T00:00:00Z',coverage:name,countryCode:'DE',menuGroup:'germany',center:[13-i*.2,52]}));
const all=[{id:'moscow',name:'Москва',bytes:1000,createdAt:'2026-11-25T00:00:00Z',coverage:'Москва'},...entries,{id:'uae',name:'ОАЭ',bytes:1000,center:[54.3773,24.4539]}];
let targets=[],d,installs=[],shown=[],removed=[],exited=0;
const store={installed:{},catalog:{cities:all},busy:false,status:'',state:()=>'',entry:id=>all.find(e=>e.id===id),refresh(){},install(id){installs.push(id);},update(){},remove(id){removed.push(id);}};
function draw(){const cv=new Recorder(1600,520);panel.draw(cv,style,(cv,x,y,w,h,fn,key)=>cv.target(x,y,w,h,fn,key,0));targets=cv.targets;if(d)d.pageTargets=targets;}
const panel=new CityMapPanel(store,draw,()=>exited++,e=>shown.push(e.id));
d=Object.create(Display.prototype);Object.assign(d,{pageTargets:[],ccuLast:null,focusKey:null,sheet:null,place:{scale:1,ox:0,oy:0,x:0,y:0,w:1600,h:520},log:{info(){},error(e){throw e;}},_repaint(){},_tabList:()=>({tabs:[],sel:-1,settings:-1}),buttons:()=>[]});panel.bindNavigation(d,()=>true);
const target=key=>targets.find(t=>t.key===key);
function click(key){const t=target(key);assert(t,key);panel.tap(t.x+2,t.y+2);}
let knob=0;function input(pb){d._ccu({frontRotaryEncoderOperation:knob,frontRotaryEncoderPushButton:pb||0,frontRotaryEncoderDeflection:0});}
function press(key){d._focus({k:'tgt:'+key});for(const n of [0,1,0])input(n);}
panel.open();draw();assert.deepStrictEqual(panel.visibleRows().map(e=>e.id),['@russia','@germany','uae']);
click('map-city-@germany');assert.equal(panel.scope,'germany');assert.equal(panel.visibleRows().length,16);assert.equal(d.focusKey,'tgt:map-city-'+panel.selected);
const ordered=panel.visibleRows();input();for(let i=1;i<16;i++){knob++;input();assert.equal(panel.selected,ordered[i].id);assert(target('map-city-'+ordered[i].id));}assert.equal(panel.offset,13);
click('maps-install');assert.equal(installs.pop(),ordered[15].id);
store.installed[ordered[15].id]=ordered[15];draw();click('maps-show');assert.equal(shown.pop(),ordered[15].id);click('maps-delete');assert(panel.confirm);click('maps-confirm');assert.equal(removed.pop(),ordered[15].id);
press('maps-back');assert.equal(panel.scope,'countries');assert.equal(panel.selected,'@germany');assert.equal(d.focusKey,'tgt:map-city-@germany');assert(!target('maps-install'),'folder cannot be installed');
press('map-city-@russia');assert.equal(panel.scope,'russia');assert.deepStrictEqual(panel.visibleRows().map(e=>e.id),['moscow']);press('maps-back');
store.busy=true;panel.enterGroup('germany');assert.equal(panel.scope,'countries');store.busy=false;
store.catalog.cities=[];draw();assert.deepStrictEqual(panel.visibleRows().map(e=>e.id),['@germany']);click('map-city-@germany');assert.equal(panel.visibleRows().length,1);click('maps-back');click('maps-back');assert.equal(exited,1);
const i18n=require('../apps/aurelm_speed_camera_warning/i18n');i18n.setLanguage('en');assert.equal(i18n.t('КАРТЫ · ГЕРМАНИЯ'),'MAPS · GERMANY');assert.equal(i18n.t('Бавария'),'Bavaria');i18n.setLanguage('ru');
console.log('PASS Germany: 16 states, touch, rotary scrolling, saved offline maps, install/show/remove, parent focus, Russia unchanged, RU/EN');
