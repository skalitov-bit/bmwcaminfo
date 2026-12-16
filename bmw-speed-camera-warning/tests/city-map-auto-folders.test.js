'use strict';
const assert=require('assert'),path=require('path');
const app=path.resolve(process.argv[2]||path.join(__dirname,'../apps/aurelm_speed_camera_warning'));
const {CityMapPanel}=require(app+'/city-map-panel'),i18n=require(app+'/i18n');
function entry(id,countryCode,name,nameEn,x){
 return {id,countryCode,name,nameEn,coverage:name,coverageEn:nameEn,bytes:1024,center:[x,50],createdAt:'2026-12-09T00:00:00Z'};
}
const west=entry('kazakhstan-west','KZ','Казахстан - Запад','Kazakhstan - West',57);
const east=entry('kazakhstan-east','kz','Казахстан - Восток','Kazakhstan - East',71);
const ge=entry('georgia','GE','Грузия','Georgia',44);
const data=[east,ge,west,entry('north','FR','Север','North',2),entry('south','FR','Юг','South',3)];
const before=JSON.stringify(data),log=[],store={catalog:{cities:data},installed:{},status:'',refresh(){},entry(id){return this.catalog.cities.find(e=>e.id===id)||this.installed[id];},state(){return '';},
 install(id){log.push('add '+id);this.installed[id]=this.entry(id);},remove(id){log.push('del '+id);delete this.installed[id];},update(id){log.push('update '+id);}};
const panel=new CityMapPanel(store,draw,()=>{},e=>log.push('show '+e.id));
const cv={fillRect(){},line(){}},style={colors:{},heading(){},drawSelection(){},text(cv,s){labels.push(s);}};
let labels,targets;
function draw(){labels=[];targets={};panel.draw(cv,style,(cv,x,y,w,h,run,key)=>{targets[key]=()=>panel.tap(x+1,y+1);});}
function click(id){assert(targets[id],id);targets[id]();draw();}
const ids=()=>panel.visibleRows().map(e=>e.id);
panel.open();draw();
assert.deepStrictEqual(ids(),['georgia','@country-kz','@country-fr']);
assert(labels.some(l=>l.includes('КАЗАХСТАН >'))&&labels.some(l=>l.includes('ФРАНЦИЯ >')));
click('map-city-@country-kz');assert.deepStrictEqual(ids(),[west.id,east.id]);
assert(labels.some(l=>l.startsWith('ЗАПАД ·'))&&labels.some(l=>l.startsWith('ВОСТОК ·')));
click('maps-install');click('maps-install');click('maps-show');
click('map-city-kazakhstan-east');click('maps-install');
i18n.setLanguage('en');draw();assert(labels.some(l=>l.startsWith('EAST ·'))&&labels.includes('Kazakhstan - East'));
click('maps-back');assert.equal(panel.selected,'@country-kz');assert(!targets['maps-install']);assert(labels.some(s=>s.includes('KAZAKHSTAN >')));
i18n.setLanguage('de');draw();assert(labels.some(s=>s.includes('KASACHSTAN >'))&&labels.some(s=>s.includes('FRANKREICH >')));
i18n.setLanguage('en');draw();
click('maps-installed');assert.deepStrictEqual(ids(),[west.id,east.id]);assert(labels.some(s=>s.startsWith('KAZAKHSTAN - WEST')));
click('maps-back');store.catalog.cities=[];draw();assert.deepStrictEqual(ids(),['@country-kz']);
click('map-city-@country-kz');click('maps-delete');click('maps-confirm');
assert.deepStrictEqual(ids(),[east.id]);assert.equal(panel.scope,'countries');assert(!panel.confirm);
assert.deepStrictEqual(log,['add kazakhstan-west','update kazakhstan-west','show kazakhstan-west','add kazakhstan-east','del kazakhstan-west']);
store.catalog.cities=data;draw();assert.deepStrictEqual(ids(),['georgia','@country-kz','@country-fr']);
assert.equal(JSON.stringify(data),before);i18n.setLanguage('ru');
console.log('PASS dynamic countries, RU/EN/DE, direct single maps, offline copies, install/update/show/remove, refresh and collapse.');
