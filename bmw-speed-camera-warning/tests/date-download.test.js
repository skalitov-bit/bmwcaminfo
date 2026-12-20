'use strict';
// node date-download.test.js path/to/javascript [directory with catalog.json and .scroads]
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('assert'),https=require('https');
const EventEmitter=require('events'),PassThrough=require('stream').PassThrough;
const base=path.resolve(process.argv[2]||path.join(__dirname,'../apps/aurelm_speed_camera_warning'));
const {UpdateClock,TTL,dateError,failure}=require(base+'/update-clock'),i18n=require(base+'/i18n');
const {CityMapStore}=require(base+'/city-map-store'),{CameraStore}=require(base+'/disk-camera-store');
const {createGet}=require(base+'/date-transport'),{download}=require(base+'/city-map-store');
const wait=()=>new Promise(r=>setImmediate(r));
const fail=async(p,re)=>{let e;try{await p;}catch(x){e=x;}assert(e&&re.test(e.message),String(e));};
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'speedcam-clock-'));
const orig=https.get,entered=Date.UTC(2026,11,20,10,30);
let tick=200,moving=false,backup=0,clock,db,maps,manual=false,broken=false;
function emit(run){
 const req=new EventEmitter();req.destroy=req.setTimeout=()=>{};
 process.nextTick(()=>run(req));return req;
}
function expired(){return emit(req=>req.emit('error',Object.assign(Error('certificate has expired'),{code:'CERT_HAS_EXPIRED'})));}
function response(cb,b){
 return emit(()=>{
  const res=new PassThrough();res.statusCode=200;res.headers={'content-length':String(b.length)};
  cb(res);res.end(b);
 });
}
let fileData,catalog;
function client(){return {get(o,cb,now){
 assert(now()>=entered&&now()<=entered+TTL);backup++;
 if(o.path.endsWith('channel.json')){
  const m=require(base+'/hybrid-manifest-v1.json');
  const prefix='https://github.com/skalitov-bit/speedcam-db/releases/download/db-'+m.revision+'-'+m.contentHash.slice(0,12)+'/';
  return response(cb,Buffer.from(JSON.stringify({schemaVersion:1,minAppVersion:'0.9.32',manifest:m,files:{index:prefix+m.index.file,records:prefix+m.records.file}})));
 }
 if(o.path.endsWith('catalog.json'))return response(cb,Buffer.from(JSON.stringify(catalog)));
 if(o.path.endsWith('.scroads'))return response(cb,broken?Buffer.alloc(fileData.length):fileData);
 throw Error('unexpected path');
},close(){}};}
function draw(){
 const targets={},labels=[];
 clock.draw({fillRect(){}},{colors:{},drawSelection(){},text:(cv,s)=>labels.push(s)},(cv,x,y,w,h,run,key)=>{
  assert(x>=0&&y>=0&&x+w<=1600&&y+h<=520);targets[key]=run;
 });
 assert.equal(Object.keys(targets).length,14);
 return {targets,labels};
}
async function unpackTest(){
 // Exercise the packaged Linux image under Node 8 on Windows, mocking only OS execution.
 const cp=require('child_process'),original=cp.spawn;
 const moduleName=require.resolve(base+'/date-transport');
 const first=require.cache[moduleName];delete require.cache[moduleName];
 let binary,staged;
 try{
  cp.spawn=(file,args,opts)=>{
   assert.strictEqual(opts.env.GOMAXPROCS,'1');assert.deepStrictEqual(args,[]);
   binary=file;
   assert.strictEqual(require('crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex'),require(base+'/date-client.json').sha256);
   const child=new EventEmitter();
   child.stdout=new PassThrough();child.stderr=new PassThrough();child.stdin=new PassThrough();
   child.stdin.on('data',b=>{assert.equal(JSON.parse(b).Millis,entered);});
   child.stdin.on('finish',()=>process.nextTick(()=>{
    child.stdout.write('{"Status":200,"Length":2,"Location":""}\n{}');
    child.emit('close',0);
   }));
   return child;
  };
  const dns=require('dns'),lookup=dns.lookup;
  try{
   dns.lookup=(host,o,cb)=>cb(null,'127.0.0.1');
   staged=require(base+'/date-transport').session(tmp);
   const data=await download('https://raw.githubusercontent.com/skalitov-bit/speedcam-db/main/maps/catalog.json',null,4096,null,
    (opts,cb)=>staged.get(opts,cb,()=>entered));
   assert.strictEqual(data.toString(),'{}');assert(fs.existsSync(binary));
  }finally{dns.lookup=lookup;}
 }finally{
  cp.spawn=original;require.cache[moduleName]=first;
  if(staged)staged.close();
 }
 await wait();assert(!fs.existsSync(binary));
}
async function run(){
 await unpackTest();
 const packed=require('zlib').gunzipSync(fs.readFileSync(base+'/date-client.bin'));
 assert.strictEqual(require('crypto').createHash('sha256').update(packed).digest('hex'),require(base+'/date-client.json').sha256);
 assert.strictEqual(packed.readUInt16LE(18),62);
 assert(dateError({code:'CERT_NOT_YET_VALID'}));assert(dateError({message:'certificate has expired'}));
 for(const code of ['ENOTFOUND','ECONNRESET','ERR_TLS_CERT_ALTNAME_INVALID','DEPTH_ZERO_SELF_SIGNED_CERT','UNABLE_TO_GET_ISSUER_CERT_LOCALLY'])assert(!dateError({code}));
 https.get=expired;
 clock=new UpdateClock({canAsk:()=>!moving,change(){},client,tick:()=>tick});
 db=new CameraStore({dataDir:tmp,bundledDir:base,interactive:()=>manual,updateClock:clock});
 const current=(await db.loadLocal()).database;
 assert.equal((await db.refresh()).error,'DATE_DOWNLOAD_CLOCK');assert(!clock.pending);
 manual=true;moving=true;
 assert.equal((await db.refresh()).error,'DATE_DOWNLOAD_CLOCK');assert(!clock.pending);
 moving=false;
 const movingTest=db.refresh();await wait();assert(clock.pending);moving=true;clock.check();
 assert.equal((await movingTest).error,'DATE_DOWNLOAD_CANCELLED');moving=false;
 const realDate=Date;let cancel;
 try{
  global.Date=class extends realDate {constructor(...a){super(...(a.length?a:['2179-06-05T14:37:01Z']));}};
  cancel=db.refresh();await wait();assert(clock.pending);
  assert(clock.mgu.startsWith('2179-06-05'));assert(!clock.session);
 }finally{global.Date=realDate;}
 for(const lang of ['ru','en','de']){
  i18n.setLanguage(lang);const page=draw();assert(page.labels[0].includes('MGU'));assert(failure('DATE_DOWNLOAD_CLOCK').lines[0]);
 }
 i18n.setLanguage('ru');
 clock.values=[2028,2,29,15,0,180];const stale=draw().targets;
 stale['date-get-0-plus']();assert.strictEqual(clock.values[2],28);
 clock.tap(380,447);assert.equal((await cancel).error,'DATE_DOWNLOAD_CANCELLED');
 assert.strictEqual(db.current,current);assert.strictEqual(backup,0);
 const op=()=>clock.run('cameras',()=>true,get=>get===expired?Promise.reject(Error('certificate is not yet valid')):get({},null));
 const retry=db.refresh();await wait();assert(clock.pending);
 stale['date-get-accept']();assert(!clock.session);
 clock.values=[2026,12,20,13,30,180];draw().targets['date-get-accept']();
 assert.strictEqual((await retry).error,undefined);assert.strictEqual(backup,1);assert.strictEqual(clock.session.time,entered);
 manual=false;assert.equal((await db.refresh()).error,'DATE_DOWNLOAD_CLOCK');assert(!clock.pending);
 tick+=TTL+10;const again=op();await wait();assert(clock.pending&&!clock.session);clock.close();await fail(again,/CANCELLED/);
 await fail(clock.run('maps',()=>true,()=>Promise.reject(Error('ENOTFOUND'))),/ENOTFOUND/);assert(!clock.pending);
 await fail(download('https://raw.githubusercontent.com/skalitov-bit/speedcam-db/main/maps/catalog.json',null,4096,null,
   createGet(()=>{throw Error('DATE_DOWNLOAD_CLIENT');},(h,o,cb)=>cb(null,'127.0.0.1'))),/DATE_DOWNLOAD_CLIENT/);
 if(process.argv[3]){
  const dir=path.resolve(process.argv[3]);catalog=JSON.parse(fs.readFileSync(path.join(dir,'catalog.json'),'utf8'));
  const entry=catalog.cities[0];fileData=fs.readFileSync(path.join(dir,entry.file));
  maps=new CityMapStore(tmp,{requireHddNotice:true,updateClock:clock});await maps.ready;
  const refresh=maps.refresh();await wait();assert(clock.pending);
  clock.values=[2026,12,20,13,30,180];draw();clock.tap(1000,447);assert(await refresh,maps.lastError);
  broken=true;assert.strictEqual(await maps.install(entry.id),false);assert.equal(maps.lastError,'MAP_HASH');
  assert(!maps.installed[entry.id]);assert(!fs.readdirSync(maps.dir).some(f=>f.endsWith('.part')));
  broken=false;assert(await maps.install(entry.id),maps.lastError);
  assert.strictEqual(maps.installed[entry.id].sha256,entry.sha256);
  const old=maps.installed[entry.id];clock.reset();
  const next=maps.refresh();await wait();clock.answer(false);assert(!await next);assert.strictEqual(maps.installed[entry.id],old);
 }
 console.log('PASS clock, manual/automatic, moving, touch, controller, RU/EN/DE, expiry, TLS errors, trusted client'+(maps?', bad map, install and rollback':''));
}
function clean(p){for(const name of fs.readdirSync(p)){const f=path.join(p,name);if(fs.lstatSync(f).isDirectory())clean(f);else fs.unlinkSync(f);}fs.rmdirSync(p);}
function close(){https.get=orig;if(clock)clock.close();if(db)db.close();if(maps)maps.close();clean(tmp);}
run().then(close,e=>{console.error(e);process.exitCode=1;close();});

