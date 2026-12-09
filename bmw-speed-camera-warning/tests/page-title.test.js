'use strict';
const assert=require('assert'),path=require('path');
const root=path.resolve(__dirname,'../apps/aurelm_speed_camera_warning');
const {PageTitle,section}=require(root+'/page-title');
const tick=()=>new Promise(r=>setImmediate(r));
(async()=>{
 const writes=[],errors=[],log={warn:v=>errors.push(v)};let repaint=0,resolve;
 const c=new PageTitle({comp(name){assert.strictEqual(name,'MAIN_TITLE');return {setValue(row,cell,id,type){
  assert.deepStrictEqual([row,cell,type],[0,'Text','StringId']);writes.push(id);return new Promise(r=>{resolve=r;});
 }}}},log,()=>repaint++);
 assert.strictEqual(c.show('MAP','ru'),false);
 c.show('MAP','ru');c.show('MY','ru');c.show('SETTINGS','en');
 assert.equal(writes.length,1);resolve(true);await tick();
 assert.deepStrictEqual(writes,['SID_SPEEDCAM_PAGE_MAP_RU','SID_SPEEDCAM_PAGE_SETTINGS_EN']);resolve(true);await tick();
 assert(c.show('SETTINGS','en'));assert.equal(writes.length,2);
 c.hide();c.show('SETTINGS','en');assert.equal(writes.length,3);resolve(false);await tick();
 assert(!c.show('MAP','ru'));assert.equal(writes[3],'SID_AURELM_SPEED_CAMERA_WARNING_MAIN_TITLE');assert.equal(repaint,2);
 const fail=new PageTitle({comp:()=>null},log,()=>repaint++);assert(!fail.show('MAP','ru'));assert(!fail.available);
 const slow=new PageTitle({comp:()=>({setValue:()=>new Promise(()=>{})})},log,()=>repaint++,10);
 slow.show('RADAR','ru');await new Promise(r=>setTimeout(r,25));assert(!slow.ready&&!slow.available);
 assert.equal(section('CITY_MAPS',null,false,null,{scope:'germany'}),'DE_MAPS');
 assert.equal(section('AUDIO_CHANNELS',null,false,null,null,{screen:'mixer'}),'MIXER');
 assert.equal(section('SETTINGS','language',true),'LANGUAGE');
 assert.equal(section('SETTINGS','hdd',true),'HDD_NOTICE');
 assert.equal(section('NOTIFICATION_TYPES',null,false,{channel:'voice'}),'VOICES');
 assert.equal(errors.length,3);
 console.log('PASS title deduplication, coalescing, RU/EN, return, modal precedence, rejection, missing component, timeout');
})().catch(err=>{console.error(err);process.exitCode=1;});
