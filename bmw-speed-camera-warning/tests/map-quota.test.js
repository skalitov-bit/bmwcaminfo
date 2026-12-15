'use strict';
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert');
const a='../apps/aurelm_speed_camera_warning/',v='../native/bmwcaminfo-voice/';
const mounts=require(a+'hdd-mounts'),q=require(v+'map-quotas');
const {CityMapStore,message}=require(a+'city-map-store');
const {mapUsage}=require(a+'city-map-storage');
const flash='/dev/mmcblk0p10',disk='/dev/disk/by-bus/ata/MGU_HDD_SHARE';
const raw={valid:63,usedBytes:50100,softKiB:100,hardKiB:128,usedInodes:7,softInodes:8,hardInodes:10,blockGraceUntil:0,inodeGraceUntil:0};
function fixture(hdd){
 const table='12 1 179:10 / /var/opt rw - ext4 '+flash+' rw,usrjquota=aquota.user,grpjquota=aquota.group\n'+
  '23 1 '+(hdd?'8:2':'179:10')+' / /var/opt/hdshare rw - ext4 '+(hdd?disk:flash)+' rw';
 return {
  readFileSync(file){
   if(file==='/proc/123/status')return 'Uid:\t12230\t12230\t12230\t12230\nGid:\t12001\t12001\t12001\t12001\n';
   if(file==='/proc/self/mountinfo')return table;
   throw Error('unavailable');
  },
  statSync(file){return {dev:file==='/app'?40:hdd&&file==='/var/opt/hdshare'?2050:45834,
   isDirectory:()=>true,isBlockDevice:()=>true,rdev:file===disk?2050:45834};},
  realpathSync:file=>file==='/mnt/share'?'/var/opt/hdshare':file
 };
}
async function run(){
 await require('./map-write-test.test')(fixture,raw);
 for(const hdd of [true,false]){
  const io=fixture(hdd);
  for(const name of mounts.SHARES){
   const info=mounts.inspect(name,'/app',io);
   assert(info.ok);assert.equal(info.kind,hdd?'HDD':'eMMC');
   assert.equal(info.sameAsVarOpt,!hdd);assert.equal(info.sameDevice,false);
  }
  let calls=0;
  const r=q.inspect(12230,123,io,(dev,uid,gid)=>{
   calls++;assert.equal(uid,12230);assert.equal(gid,12001);
   return {user:raw,group:dev===disk?{errno:3}:Object.assign({},raw,{hardKiB:0})};
  });
  assert.equal(calls,hdd?2:1);assert.equal(r.filesystems.length,calls);
  const x=r.filesystems[0];assert.equal(x.user.hardLimitBytes,131072);assert.equal(x.user.usedBytes,50100);
  assert.equal(x.user.remainingToHardLimitBytes,80972);assert.equal(x.group.remainingToHardLimitBytes,null);
  assert.equal(x.group.hardLimitBytes,0);assert.equal(x.user.hardLimitInodes,10);
  if(hdd)assert.equal(r.filesystems[1].group.status,'no_quota_record');
  assert.equal(r.filesystems[calls-1].paths.length,hdd?2:3);
 }
 assert.equal(mounts.storageKind({source:'/dev/sda1',device:'8:1'},fixture(false)),'unknown');
 assert.equal(q.record({errno:1}).error,'EPERM');
 assert.equal(q.record({valid:2,usedBytes:456}).hardLimitBytes,null);
 const missing=q.inspect(12231,123,fixture(false),(dev,uid,gid)=>{
  assert.strictEqual(gid,null);return {user:raw,group:null};
 });
 assert.equal(missing.filesystems[0].group.error,'GROUP_NOT_VERIFIED');
 assert.equal(missing.filesystems[0].user.status,'ok');
 assert(message(Error('Unknown system error -122, write')).includes('КВОТА'));
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mapusage-')),share=path.join(dir,'share'),local=path.join(dir,'city-maps');
 fs.mkdirSync(share);fs.mkdirSync(local);
 const put=(root,n,b)=>fs.writeFileSync(path.join(root,n),Buffer.alloc(b));
 const options={requireHddNotice:true,storage:{share,mounted:()=>true,kind:'eMMC'}};
 const s=new CityMapStore(dir,options);
 await s.ready;
 assert.strictEqual(s.notice,null);assert(s.storageLabel().includes('eMMC'));assert(!s.hddEnabled());
 const shared=s.storage.root;
 put(local,'a.scroads',4);put(shared,'b.scroads',8);put(shared,'b.scroads.part',3);put(local,'a.scroads.migrating',9);
 put(local,'hybrid-records-v1.bin',99);put(shared,'ignored.json',150);
 const d=await s.storage.report();
 assert.equal(d.kind,'eMMC');assert.equal(d.usage.total.files,2);assert.equal(d.usage.total.bytes,12);
 assert.equal(d.usage.total.temporaryBytes,12);assert.equal(d.usage.total.temporaryFiles,2);
 assert.equal(d.usage.shared.bytes,8);assert.equal(d.usage.local.bytes,4);
 assert.equal((await mapUsage(local,local)).total.bytes,4);
 assert(s.storage.readable({_storage:'hdd',file:'b.scroads',bytes:8}));
 assert(Buffer.byteLength(JSON.stringify(d))<8192);
 assert.strictEqual(d.hddDetected,false);
 s.storage.probeWrite=()=>{throw Object.assign(Error('unknown error'),{errno:-122});};
 assert.equal(await s.storage.prepare(),false);
 assert.equal(s.storage.diagnostic().operationError,'EDQUOT');
 assert(s.storage.readable({_storage:'hdd',file:'b.scroads',bytes:8}));
 assert.equal((await s.storage.report()).usage.shared.bytes,8);
 s.close();
 const saved=q.collect;
 try{
  q.collect=async pid=>{assert.equal(pid,process.pid);return missing;};
  const r=await require(v+'audio-report').collect({alsa:{},s:{},saved:{}},{mapStorage:d},{exec:(bin,args,opts,cb)=>cb(null,'{}','')});
  assert.equal(r.mapStorage.quotas.filesystems[0].user.usedBytes,50100);
  assert.equal(r.mapStorage.usage.total.bytes,12);
  assert.equal(r.mapStorage.gid,d.gid);
 }finally{q.collect=saved;}
 console.log('PASS storage identifiers, UID/GID, quota units and missing limits, usage, eMMC, legacy read and report');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
