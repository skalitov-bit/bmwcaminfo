'use strict';
const assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path');
const {create,serve,parse}=require('../native/speedcam-cluster/cluster');
const {Service}=require('../apps/aurelm_speed_camera_warning/slot105-trial');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'sc-service-'));
const dir=path.join(root,'var/opt/cluster-render'),file=path.join(dir,'cluster-render.local.conf');
const stock='# Original\nhud_slot = 0x323\nother = untouched';
function mkdir(d){if(!fs.existsSync(d)){mkdir(path.dirname(d));fs.mkdirSync(d);}}
mkdir(path.join(dir,'current'));fs.writeFileSync(file,stock);
const read=()=>fs.readFileSync(file,'utf8');
let restarts=0,fail=false;
function restart(){restarts++;if(fail){fail=false;throw Error('restart');}}
const r=create(root,restart),a={},b={};
r.recover();assert.equal(restarts,0);
assert.throws(()=>r.command(a,'keep'),/expired/);
assert.throws(()=>r.command(a,'try 0x999'),/invalid/);
assert.equal(r.command(a,'try'),'trial');
assert.throws(()=>r.command(b,'stock'),/busy/);
assert.throws(()=>r.command(b,'keep'),/busy/);
const trial=read();
assert(trial.includes('panel_slot = 0x105\npanel_scene_id = 0x010004f1\npanel_content_class = 0\npanel_take_over_stock = 0\n'));
assert.equal(r.command(a,'keep'),'kept');r.disconnect(a);
assert.equal(read(),trial.replace('cluster trial','cluster kept'));
const next=create(root,restart);next.recover();
assert.equal(next.command(b,'status'),'kept');assert.equal(restarts,1);
assert.equal(next.command(b,'try'),'kept');assert.equal(restarts,1);
fs.appendFileSync(file,'\n# Later setting\n');
next.restore();assert.equal(read(),stock+'\n# Later setting\n');assert.equal(restarts,2);
next.restore();assert.equal(restarts,2);
for(const custom of ['\n# dante-slotlab begin kept\n','\npanel_slot = 0x107\n','\n# speedcam-cluster trial\n']){
 fs.writeFileSync(file,stock+custom);
 assert.throws(()=>r.command(a,'try'),/busy|modified/);assert.equal(read(),stock+custom);
}
fs.writeFileSync(file,stock);
const dante=path.join(root,'dev/shm/dante-slotlab');mkdir(dante);
fs.writeFileSync(path.join(dante,'state'),'mode=trial\n');
assert.throws(()=>r.command(a,'try'),/busy/);
fs.writeFileSync(path.join(dante,'state'),'mode=stock\n');
r.command(a,'try');r.disconnect(a);assert.equal(read(),stock);
r.command(a,'try');next.recover();assert.equal(read(),stock);r.disconnect(a);
const schedule=global.setTimeout;
let expire=null;
try{
 global.setTimeout=(callback,ms)=>{assert.equal(ms,30000);expire=callback;};
 r.command(a,'try');expire();assert.equal(read(),stock);
 assert.throws(()=>r.command(a,'keep'),/expired/);
}finally{global.setTimeout=schedule;}
fail=true;assert.throws(()=>r.command(a,'try'),/restart/);assert.equal(read(),stock);
r.command(a,'try');fs.appendFileSync(file,'\n# dante-slotlab begin kept\npanel_slot = 0x106\n');
assert.throws(()=>r.command(a,'keep'),/busy/);r.disconnect(a);
assert.equal(read(),stock+'\n# dante-slotlab begin kept\npanel_slot = 0x106\n');
fs.writeFileSync(file,stock);
fs.unlinkSync(file);r.command(a,'try');r.command(a,'keep');next.recover();
assert.equal(next.command(b,'status'),'kept');next.restore();assert(!fs.existsSync(file));
fs.writeFileSync(file,stock);
// The previous binding must survive cancellations and a process restart during a swap.
assert.equal(r.command(a,'try103'),'trial');
assert.equal(r.command(a,'keep'),'kept103');
const kept103=read();
assert(kept103.includes('panel_slot = 0x103\n'));
assert.equal(next.command(a,'status'),'kept103');
assert.throws(()=>r.command(a,'swap103'),/busy/);
assert.throws(()=>r.command(a,'swap104'),/invalid/);
assert.equal(r.command(a,'swap105'),'trial');
r.disconnect(a);assert.equal(read(),kept103);
r.command(a,'swap105');next.recover();assert.equal(read(),kept103);r.disconnect(a);
fail=true;assert.throws(()=>r.command(a,'swap105'),/restart/);assert.equal(read(),kept103);
r.command(a,'swap105');assert.equal(r.command(a,'keep'),'kept');
const kept105=read();
r.command(a,'swap103');assert.equal(r.command(a,'revert'),'kept');assert.equal(read(),kept105);
r.command(a,'swap103');assert.equal(r.command(a,'keep'),'kept103');assert.equal(read(),kept103);
r.restore();assert.equal(read(),stock);
const socket=process.platform==='win32'?'\\\\.\\pipe\\speedcam-cluster-'+process.pid:path.join(root,'test.sock');
async function wire(){
 const one=new Service(socket),two=new Service(socket);
 try{
  assert.equal(await one.send('status'),'stock');
  assert.equal(await one.send('try'),'trial');
  assert.equal(await one.send('keep'),'kept');one.close();
  assert.equal(await two.send('status'),'kept');
  assert.equal(await two.send('stock'),'stock');assert.equal(read(),stock);
  assert.equal(await two.send('try103'),'trial');
  assert.equal(await two.send('keep'),'kept103');
  assert.equal(await two.send('status'),'kept103');
  assert.equal(await two.send('stock'),'stock');
  assert.equal(await two.send('try'),'trial');two.close();
  for(let i=0;i<50&&parse(read()).mode!=='stock';i++)await new Promise(ok=>setTimeout(ok,20));
  assert.equal(read(),stock);
 }finally{one.close();two.close();}
}
function remove(dir){
 fs.readdirSync(dir).forEach(n=>{const p=path.join(dir,n);if(fs.lstatSync(p).isDirectory())remove(p);else fs.unlinkSync(p);});
 fs.rmdirSync(dir);
}
const server=serve(r,socket,()=>wire().then(()=>{
 console.log('PASS cluster: stock, try, keep, restart, restore, conflict, failed restart, socket disconnect');
},e=>{console.error(e);process.exitCode=1;}).then(()=>server.close(()=>remove(root))));
