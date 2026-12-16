'use strict';
const mb=n=>(n/1048576).toFixed(2)+' МБ';
// Fixed reference points [longitude, latitude]; never sort against the live GPS fix.
const MOSCOW=[37.6173,55.7558],REGION_CENTERS={moscow:MOSCOW,'tver-oblast':[35.9119,56.8587],'novgorod-oblast':[31.2755,58.5215],'saint-petersburg':[30.3159,59.9391],'mari-el':[47.8972,56.6344]};
const RUSSIA_ID='@russia';
const i18n=require('./i18n');
// Precomputed with Intl.DisplayNames (region, ru/en/de). MGU runs Node 8.
const countryNames=require('./map-country-names.json');
function field(value){return typeof value==='string'?value.trim().slice(0,60):'';}
function countryCode(e){
 const code=(field(e.countryCode)||field(e.menuGroup)||field(e.country)).toUpperCase();
 if(['RU','RUS','RUSSIA','РОССИЯ','РОССИЙСКАЯ ФЕДЕРАЦИЯ'].includes(code))return 'RU';
 if(['DE','DEU','GERMANY','ГЕРМАНИЯ'].includes(code))return 'DE';
 if(code)return code;
 // The earliest Russian packages shipped without country metadata.
 if(Object.prototype.hasOwnProperty.call(REGION_CENTERS,e.id)||['yoshkar-ola','republic-mari-el'].includes(e.id))return 'RU';
 return null;
}
function folderFor(code,items){
 // Retain legacy navigation keys and reference points, including offline.
 const scope=code==='RU'?'russia':code==='DE'?'germany':'country-'+code.toLowerCase();
 const center=code==='RU'?MOSCOW:code==='DE'?[13.405,52.52]:items[0].center;
 const names=countryNames[code]||[];
 const label=k=>{const e=items.find(r=>field(r[k]));return e&&field(e[k]);};
 const ru=label('countryName')||names[0]||label('country')||code;
 const en=label('countryNameEn')||names[1]||ru;
 const de=label('countryNameDe')||names[2]||i18n.t(ru);
 return {id:'@'+scope,scope,group:true,name:{ru,en,de}[i18n.language()],prefixes:[ru,en,de],
  center,bbox:items[0].bbox,count:items.length,items};
}
function countryMenu(all){
 const byCode=new Map(),folders=new Map(),countries=[];
 for(const e of all){
  const code=countryCode(e);
  if(!code){countries.push(e);continue;}
  if(!byCode.has(code))byCode.set(code,[]);
  byCode.get(code).push(e);
 }
 byCode.forEach((items,code)=>{
  if(items.length===1&&code!=='RU'&&code!=='DE'){countries.push(items[0]);return;}
  const folder=folderFor(code,items);
  folders.set(folder.scope,folder);countries.push(folder);
 });
 countries.sort((a,b)=>a.id===RUSSIA_ID?-1:b.id===RUSSIA_ID?1:distanceFromMoscow(a)-distanceFromMoscow(b)||a.name.localeCompare(b.name,'ru'));
 return {countries,folders};
}
function mapLabel(e,folder){
 const lang=i18n.language();
 const name=lang==='de'&&field(e.nameDe)||lang==='en'&&field(e.nameEn)||e.name;
 if(!folder)return name;
 // Strip only an exact country prefix, preserving hyphenated region names.
 const prefix=folder.prefixes.find(p=>name.slice(0,p.length).toUpperCase()===p.toUpperCase()&&/^(?:\s+[-–—]\s+|:\s+)/.test(name.slice(p.length)));
 if(!prefix)return name;
 const tail=name.slice(prefix.length),short=tail.replace(/^\s+[-–—]\s+|^:\s+/,'');
 return short||name;
}
function distanceFromMoscow(e){
 const valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90;
 // New catalogs may specify a city/administrative center. Older packages use known
 // centers; unknown regions fall back to the middle of their coverage bounds.
 let p=REGION_CENTERS[e.id]||(valid(e.center)?e.center:null);
 if(!p&&Array.isArray(e.bbox)&&e.bbox.length===4&&e.bbox.every(Number.isFinite))p=[(e.bbox[0]+e.bbox[2])/2,(e.bbox[1]+e.bbox[3])/2];
 if(!valid(p))return Infinity;
 const rad=Math.PI/180,a=MOSCOW[1]*rad,b=p[1]*rad,dl=(p[0]-MOSCOW[0])*rad;
 const h=Math.pow(Math.sin((b-a)/2),2)+Math.cos(a)*Math.cos(b)*Math.pow(Math.sin(dl/2),2);
 return 6371*2*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))));
}
class CityMapPanel{
 constructor(store,change,back,show){this.store=store;this.change=change;this.back=back;this.show=show;this.scope='countries';this.selected=null;this.offset=0;this.scrollRemainder=0;this.confirm=false;this.buttons=[];}
 rows(){const all=Object.assign({},this.store.installed);this.store.catalog.cities.forEach(e=>all[e.id]=e);return Object.keys(all).map(k=>({entry:all[k],distance:distanceFromMoscow(all[k])})).sort((a,b)=>a.distance-b.distance||a.entry.name.localeCompare(b.entry.name,'ru')||a.entry.id.localeCompare(b.entry.id)).map(row=>row.entry);}
 visibleRows(){
  const all=this.rows();
  this.folder=null;
  if(this.scope==='installed')return all.filter(e=>this.store.installed[e.id]);
  const menu=countryMenu(all);
  if(this.scope==='countries')return menu.countries;
  this.folder=menu.folders.get(this.scope);
  if(this.folder)return this.folder.items;
  // A refresh or removal can collapse a folder while it is open.
  this.scope='countries';this.confirm=false;this.scrollRemainder=0;
  const index=Math.max(0,menu.countries.findIndex(e=>e.id===this.selected));
  this.offset=Math.max(0,index-2);
  return menu.countries;
 }
 open(){this.showStorage=false;this.scope='countries';this.selected=null;this.offset=0;this.confirm=false;this.scrollRemainder=0;this.store.refresh();}
 enterGroup(scope){
  if(this.store.busy||this.scope!=='countries')return;
  const folder=this.visibleRows().find(e=>e.group&&e.scope===scope);
  if(!folder)return;
  this.countryPosition={selected:folder.id,offset:this.offset};
  this.scope=scope;this.selected=folder.items[0].id;this.offset=0;this.confirm=false;this.scrollRemainder=0;
  this.change();if(this.focusItem)this.focusItem(this.selected);
 }
 enterRussia(){this.enterGroup('russia');}
 goBack(){
  if(this.showStorage){this.showStorage=false;this.change();return;}
  if(this.scope==='countries'){this.back();return;}
  const parent=this.scope==='installed'?null:this.countryPosition;
  this.scope='countries';this.confirm=false;this.scrollRemainder=0;
  const rows=this.visibleRows(),index=parent?rows.findIndex(e=>e.id===parent.selected):-1;
  this.selected=index<0?null:parent.selected;
  this.offset=index<0?0:Math.min(index,Math.max(index-2,parent.offset));
  this.change();if(this.focusItem&&this.selected)this.focusItem(this.selected);
 }
 scrollRows(delta){if(this.store.busy)return false;const next=Math.max(0,Math.min(Math.max(0,this.visibleRows().length-3),this.offset+delta));if(next===this.offset)return false;this.offset=next;this.confirm=false;this.change();return true;}
 scrollPixels(dy){if(!Number.isFinite(dy)||this.store.busy)return false;this.scrollRemainder+=dy;const n=Math.trunc(this.scrollRemainder/42);if(!n)return true;this.scrollRemainder-=n*42;const moved=this.scrollRows(n);if(!moved)this.scrollRemainder=0;return moved;}
 moveFrom(id,delta){if(this.store.busy)return null;const rows=this.visibleRows(),at=rows.findIndex(e=>e.id===id);if(at<0)return null;const next=Math.max(0,Math.min(rows.length-1,at+delta));if(next===at)return null;this.selected=rows[next].id;this.offset=Math.max(0,Math.min(Math.max(0,rows.length-3),next<this.offset?next:next>=this.offset+3?next-2:this.offset));this.confirm=false;return this.selected;}
 bindNavigation(display,visible){if(!display||typeof display._ccu!=='function')return;this.focusItem=id=>display._focus({k:'tgt:map-city-'+id});const panel=this,original=display._ccu;display._ccu=function(v){const prefix='tgt:map-city-',key=this.focusKey,L=this.ccuLast,k=Number(v.frontRotaryEncoderOperation),pb=Number(v.frontRotaryEncoderPushButton),df=Number(v.frontRotaryEncoderDeflection);if(visible()&&!this.sheet&&key&&key.indexOf(prefix)===0&&L&&pb===0){let delta=((k-L.k+32768)&65535)-32768;if(Math.abs(delta)>64)delta=0;if(df!==L.df){if(df===1)delta=-1;else if(df===7)delta=1;}const id=delta&&panel.moveFrom(key.slice(prefix.length),delta);if(id){this.ccuLast={k,pb,df};this._focus({k:prefix+id});panel.change();return;}}return original.call(this,v);};}
 tap(x,y){const b=this.buttons.find(b=>x>=b.x&&x<b.x+b.w&&y>=b.y&&y<b.y+b.h);if(b)b.run();}
 draw(cv,style,target){const s=this.store,C=style.colors,txt=style.text;this.buttons=[];
  if(this.showStorage){this.drawStorage(cv,style,target);return;}
  const rows=this.visibleRows(),folder=this.folder,en=i18n.language()==='en',de=i18n.language()==='de';
  style.heading(cv,this.scope==='installed'?'УСТАНОВЛЕННЫЕ КАРТЫ':folder?(de?'KARTEN · ':en?'MAPS · ':'КАРТЫ · ')+folder.name.toUpperCase():'КАРТЫ · СТРАНЫ','');
  const button=(label,x,y,w,h,run,key,enabled,on)=>{cv.fillRect(x,y,w,h,C.panel);if(on)style.drawSelection(cv,x,y,w,h);txt(cv,label,x+w/2,y+h/2+8,22,enabled?C.text:C.muted,{align:'center',maxWidth:w-20});if(enabled){this.buttons.push({x,y,w,h,run});target(cv,x,y,w,h,run,key);}};
  button('ОБНОВИТЬ СПИСОК',1220,12,360,44,()=>{this.confirm=false;s.refresh();},'maps-catalog',!s.busy);
  if(!rows.some(e=>e.id===this.selected)){this.selected=rows[0]?rows[0].id:null;this.confirm=false;}this.offset=Math.max(0,Math.min(this.offset,Math.max(0,rows.length-3)));cv.scroll=rows.length>3;
  txt(cv,rows.length?(this.scope==='installed'?'УСТАНОВЛЕННЫЕ КАРТЫ ':folder?(style.expanded?folder.name.toUpperCase()+' · ':'')+'РЕГИОНЫ ':'СТРАНЫ ')+(this.offset+1)+'–'+Math.min(this.offset+3,rows.length)+' ИЗ '+rows.length+(this.scope==='russia'?' · ПО УДАЛЁННОСТИ ОТ МОСКВЫ':''):'КАРТ НЕТ',290,style.expanded?43:72,style.expanded?22:17,C.muted,{maxWidth:1000});
  rows.slice(this.offset,this.offset+3).forEach((e,i)=>{const y=82+i*68,on=e.id===this.selected;button(e.group?e.name.toUpperCase()+(de?' > · REGIONEN: ':en?' > · REGIONS: ':' > · РЕГИОНОВ: ')+e.count:mapLabel(e,folder).toUpperCase()+' · '+mb(e.bytes)+' · '+s.state(e.id),266,y,1214,60,()=>{if(e.group){this.enterGroup(e.scope);return;}this.selected=e.id;this.confirm=false;if(this.focusItem)this.focusItem(e.id);this.change();},'map-city-'+e.id,!s.busy,on);});
  if(rows.length>3){button('',1496,82,84,60,()=>this.scrollRows(-1),'maps-scroll-up',!s.busy&&this.offset>0);button('',1496,218,84,60,()=>this.scrollRows(1),'maps-scroll-down',!s.busy&&this.offset+3<rows.length);for(const a of [{y:112,dir:-1,on:!s.busy&&this.offset>0},{y:248,dir:1,on:!s.busy&&this.offset+3<rows.length}]){const color=a.on?C.text:C.muted;cv.line(1520,a.y-a.dir*8,1538,a.y+a.dir*8,3,color);cv.line(1538,a.y+a.dir*8,1556,a.y-a.dir*8,3,color);}cv.fillRect(1528,150,20,60,'#24262a');const h=Math.max(7,60*3/rows.length),y=150+(60-h)*this.offset/(rows.length-3);cv.fillRect(1528,y,20,h,C.red);}
  if(!rows.length)txt(cv,this.scope==='installed'?'НЕТ УСТАНОВЛЕННЫХ КАРТ':'СПИСОК ГОРОДОВ ПОЯВИТСЯ ПОСЛЕ ПОДКЛЮЧЕНИЯ К ИНТЕРНЕТУ',290,135,22,C.muted,{maxWidth:1250});
  const group=rows.find(e=>e.id===this.selected&&e.group),e=group?null:this.selected&&s.entry(this.selected),installed=e&&s.installed[e.id];if(!e)this.confirm=false;
  txt(cv,group?(de?'ZUR REGIONALAUSWAHL '+group.name.toUpperCase()+' ÖFFNEN':en?'SELECT '+group.name.toUpperCase()+' TO CHOOSE A REGION':'НАЖМИТЕ «'+group.name.toUpperCase()+'», ЧТОБЫ ВЫБРАТЬ РЕГИОН'):e?(en&&field(e.coverageEn)?e.coverageEn:e.coverage):'КАРТЫ ДОРОГ СКАЧИВАЮТСЯ ОТДЕЛЬНО ОТ БАЗЫ КАМЕР',290,304,19,C.muted,{maxWidth:1240});
  txt(cv,e?'ДАТА ПАКЕТА: '+e.createdAt.slice(0,10)+(installed?' · НА MGU: '+installed.createdAt.slice(0,10):''):'',290,332,18,C.muted,{maxWidth:1240});
  const msg=this.confirm?'УДАЛИТЬ КАРТУ '+e.name.toUpperCase()+'? КАМЕРЫ И УВЕДОМЛЕНИЯ ОСТАНУТСЯ.':s.status;
  txt(cv,msg,290,366,20,this.confirm||s.lastError?C.yellow:C.text,{maxWidth:1240});
  if(s.busy){cv.fillRect(290,377,1260,5,'#252c32');cv.fillRect(290,377,1260*s.progress/100,5,C.red);txt(cv,s.progress+'%',1548,402,17,C.muted,{align:'right'});}
  if(this.confirm){button('ОТМЕНА',266,410,650,58,()=>{this.confirm=false;this.change();},'maps-cancel',true);button('УДАЛИТЬ КАРТУ',930,410,650,58,()=>{this.confirm=false;s.remove(e.id);},'maps-confirm',!s.busy);}
  else{button(installed?'ОБНОВИТЬ':'СКАЧАТЬ',266,410,426,58,()=>installed?s.update(e.id):s.install(e.id),'maps-install',!!e&&!s.busy);button('ПОКАЗАТЬ КАРТУ',710,410,426,58,()=>this.show(installed),'maps-show',!!installed&&!s.busy);button('УДАЛИТЬ',1154,410,426,58,()=>{this.confirm=true;this.change();},'maps-delete',!!installed&&!s.busy);}
  button('НАЗАД',266,480,300,38,()=>this.goBack(),'maps-back',true);
  button('ХРАНИЛИЩЕ КАРТ',584,480,330,38,()=>{this.showStorage=true;this.change();},'maps-hdd',true);
  if(this.scope==='countries')button('УСТАНОВЛЕННЫЕ',928,480,260,38,()=>{this.scope='installed';this.selected=null;this.offset=0;this.confirm=false;this.change();},'maps-installed',!s.busy);
  txt(cv,'OpenStreetMap contributors · ODbL 1.0 · '+(s.limitLabel?s.limitLabel():'Лимит карт 128 МБ'),1578,507,15,C.muted,{align:'right',maxWidth:this.scope==='countries'?375:642});
 }
 async testHelper(share){
  if(this.testing||this.store.busy)return;
  this.testing=true;this.testShare=share;this.testMessage='ПРОВЕРКА ЗАПИСИ...';this.change();
  try{
   const r=await require('./map-storage-helper').test(share);
   const status=r.test&&r.test.status;
   this.testMessage=status==='separate_accounting_observed'?'ПРОБА: РАСХОД УЧТЁН У ПОМОЩНИКА':
    status==='app_usage_unchanged'?'ПРОБА: РАСХОД SPEEDCAM НЕ ИЗМЕНИЛСЯ':'ПРОБА: НЕТ ПОДТВЕРЖДЕНИЯ. СМ. ОТЧЁТ';
  }catch(e){this.testMessage=e.message==='MAP_HDD_HELPER_BUSY'?'ПОВТОРИТЕ ПРОБУ ЧЕРЕЗ 15 С':'ПРОБА: ПОМОЩНИК НЕДОСТУПЕН';}
  finally{this.testing=false;if(this.showStorage&&!this.store.closed)this.change();}
 }
 drawStorage(cv,style,target){const s=this.store,C=style.colors,txt=style.text,d=s.storage.diagnostic(),tr=require('./i18n').t,why=require('./hdd-status').reason;
  style.heading(cv,'ХРАНИЛИЩЕ КАРТ','');cv.fillRect(266,style.expanded?14:74,1314,style.expanded?410:350,C.panel);
  const device=d.attempts.find(r=>r.path===d.share&&r.mount);
  const lines=[s.storageLabel(),d.root,d.active?'ХРАНИЛИЩЕ ДОСТУПНО':why(d.reason||'MAP_HDD_UNAVAILABLE')];
  if(device)lines.push(device.mount.source);
  if(d.operationError)lines.push(why(d.operationError));
  if(d.freeBytes!==null)lines.push(tr('СВОБОДНО НА РАЗДЕЛЕ')+': '+mb(d.freeBytes));
  d.attempts.forEach(r=>{lines.push(r.path+(r.realPath&&r.realPath!==r.path?' -> '+r.realPath:''));lines.push('  '+tr(why(r.reason||(r.access?'ГОТОВО':'ДИСК ОБНАРУЖЕН')))+(r.helper||r.access==='helper'?' / '+tr('СИСТЕМНЫЙ ПОМОЩНИК'):''));if(r.directError&&!r.aliasOf)lines.push('  '+tr(r.helper==='ready'||r.access==='helper'?'ДОСТУП ПРЕДОСТАВЛЕН ПОМОЩНИКОМ':'НЕТ ПРЯМОЙ ЗАПИСИ: '+r.directError));});
  const canTest=device&&device.mount&&device.mount.source&&device.ok;
  if(canTest&&this.testShare===d.share&&this.testMessage)lines.splice(10,0,tr(this.testMessage));
  lines.slice(0,11).forEach((line,i)=>txt(cv,line,290,style.expanded?45+i*35:102+i*28,style.expanded?21:19,C.text,{maxWidth:1250}));
  const buttons=[{label:'ПРОВЕРИТЬ',key:'maps-hdd-check',run:()=>{if(!s.busy)s.prepareStorage();}}];
  if(canTest)buttons.push({label:tr('ПРОБА ЗАПИСИ 64 КБ'),key:'maps-hdd-test',run:()=>this.testHelper(d.share)});
  buttons.push({label:'НАЗАД',key:'maps-hdd-back',run:()=>this.goBack()});
  buttons.forEach((b,i)=>{b.y=442;b.x=266+i*(canTest?445:670);b.w=canTest?424:644;b.h=60;cv.fillRect(b.x,b.y,b.w,b.h,C.panel);txt(cv,b.label,b.x+b.w/2,b.y+39,22,C.text,{align:'center'});if((!s.busy&&!this.testing)||b.key==='maps-hdd-back'){this.buttons.push(b);target(cv,b.x,b.y,b.w,b.h,b.run,b.key);}});
 }
}
module.exports={CityMapPanel};
