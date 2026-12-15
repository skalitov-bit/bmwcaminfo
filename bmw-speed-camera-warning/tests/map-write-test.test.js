'use strict';
const assert=require('assert'),q=require('../native/bmwcaminfo-voice/map-quotas');
const test=require('../native/bmwcaminfo-voice/map-write-test');
module.exports=async function(fixture,raw){
 const share='/var/opt/hdshare',uid=12230;
 function setup(options){
  const o=options||{},io=fixture(false),read=io.readFileSync;
  const state={opened:0,closed:0,bytes:0};
  io.readFileSync=file=>file==='/proc/self/status'?
   'Uid:\t0\t0\t0\t'+(o.fsuid||0)+'\nGid:\t0\t0\t0\t0\n':read(file);
  io.openSync=(file,flags,mode)=>{
   assert.strictEqual(file,share);assert.strictEqual(flags,0x430082);assert.strictEqual(mode,384);
   if(o.unsupported)throw Object.assign(Error(),{code:'EOPNOTSUPP'});
   state.opened++;return 13;
  };
  io.fstatSync=()=>({dev:45834,uid:o.owner||0,gid:0,nlink:0,isFile:()=>true,size:state.bytes,blocks:state.bytes/512});
  io.writeSync=(fd,b)=>{assert.equal(fd,13);assert.equal(b.length,65536);state.bytes=b.length;return b.length;};
  io.fsyncSync=()=>{if(o.full)throw Object.assign(Error(),{code:'EDQUOT'});};
  io.closeSync=fd=>{assert.equal(fd,13);state.closed++;state.bytes=0;};
  function quota(dev,id,gid){
   assert.equal(dev,'/dev/mmcblk0p10');assert(id===uid||id===0);
   if(o.noHelper&&id===0)return {user:{errno:1},group:{errno:1}};
   if(o.noApp&&id===uid)return {user:{errno:3}};
   const bytes=id===uid?226017280+(o.busy?state.bytes:0):300000000+state.bytes;
   return {user:Object.assign({},raw,{usedBytes:bytes,hardKiB:id===0?0:241524}),group:raw};
  }
  return {io,quota,state};
 }
 const known=setup(),r=q.inspect(uid,123,known.io,known.quota);
 assert.strictEqual(r.helper.fsuid,0);assert.strictEqual(r.helper.fsgid,0);
 assert.equal(r.filesystems[0].helper.user.hardLimitBytes,0);
 assert.equal(r.filesystems[0].helper.group.usedBytes,raw.usedBytes);
 assert.equal(r.filesystems[0].user.usedBytes,226017280);
 // A larger package request must never replace the actual kernel limits.
 assert.equal(r.filesystems[0].user.hardLimitBytes,247320576);
 assert.equal(r.filesystems[0].user.remainingToHardLimitBytes,21303296);
 assert.equal(known.state.opened,0,'report must not write');
 const denied=setup({noHelper:true}),v=q.inspect(uid,123,denied.io,denied.quota).filesystems[0];
 assert.equal(v.helper.user.error,'EPERM');assert.equal(v.user.status,'ok');
 for(const [options,expected,err,opened] of [
  [{},'separate_accounting_observed',null,1],
  [{noHelper:true},'app_usage_unchanged',null,1],
  [{noApp:true},'inconclusive','APP_ACCOUNTING_UNAVAILABLE',0],
  [{busy:true},'inconclusive','APP_USAGE_CHANGED',1],
  [{fsuid:uid},'inconclusive','SAME_UID',0],
  [{owner:uid},'inconclusive','UNEXPECTED_TEST_FILE',1],
  [{full:true},'inconclusive','EDQUOT',1],
  [{unsupported:true},'inconclusive','EOPNOTSUPP',0]
 ]){
  const f=setup(options),result=test.measure(share,uid,f.io,f.quota);
  assert.equal(result.status,expected);assert.equal(result.error,err);
  assert.equal(f.state.opened,opened);assert.equal(f.state.closed,opened);
  if(expected==='separate_accounting_observed'){
   assert.equal(result.during.helperBytes-result.before.helperBytes,65536);
   assert.deepStrictEqual(result.before,result.after);
  }
 }
 for(const request of [{share:0,path:share},{share:0,uid:0},{share:2},{share:-1},{share:'0'}]){
  let message;try{await test.run(Object.assign({action:'map-storage-test'},request));}catch(e){message=e.message;}
  assert.equal(message,'MAP_HDD_HELPER_REQUEST');
 }
 // Run the service-side action and report pipeline in isolation, mocking only
 // the Linux worker boundary. No local or vehicle device may be written here.
 const cp=require('child_process'),original=cp.execFile,platform=Object.getOwnPropertyDescriptor(process,'platform');
 try{
  Object.defineProperty(process,'platform',{value:'linux',configurable:true});
  const sample=test.measure(share,uid,known.io,known.quota);
  let writes=0;
  cp.execFile=(bin,args,opts,done)=>{
   assert.equal(bin,process.execPath);
   if(args[0].endsWith('map-write-test.js')){
    assert.deepStrictEqual(args.slice(1),['0']);writes++;done(null,JSON.stringify(sample));
   }else{
    assert(args[0].endsWith('map-quotas.js'));done(null,JSON.stringify(r));
   }
  };
  assert.equal((await q.collect(123)).lastWriteTest,undefined);
  const response=await test.run({action:'map-storage-test',share:0});
  assert.equal(response.test.status,'separate_accounting_observed');
  assert.equal(response.uid,uid);
  assert.equal((await q.collect(123)).lastWriteTest.during.appBytes,226017280);
  let error;try{await test.run({action:'map-storage-test',share:0});}catch(e){error=e.message;}
  assert.equal(error,'MAP_HDD_HELPER_BUSY');assert.equal(writes,1);
 }finally{cp.execFile=original;Object.defineProperty(process,'platform',platform);}
 console.log('PASS helper identity and quota accounting, 8 write scenarios, strict input, anonymous file cleanup (mock)');
};
