'use strict';
const assert=require('assert'),fs=require('fs'),path=require('path'),vm=require('vm');
const base=path.resolve(process.argv[2]||path.join(__dirname,'../apps/aurelm_speed_camera_warning'));
const api=vm.runInNewContext(fs.readFileSync(path.join(base,'cluster-output.js'),'utf8')+'\n({hudGeometry,makeFrame,HUD_LAYOUT,DISTANCE_RECT,S});',{Buffer,module:{exports:{}},require:n=>require(path.join(base,n))});
const text=require(path.join(base,'cluster-text'));
for(const distanceM of [0,1,8,9,10,11,88,99,100,111,888,999,1000,10000,99999,100000,999999]){
 const e={distanceM,camera:{mapcamTypeCode:1,camera_model:'СТРЕЛКА',limit:60},type:'camera'},g=api.hudGeometry(e);
 assert(Math.abs(g.titleCenter-(g.stripeLeft+Math.round(g.stripeWidth)/2))<=0.25,'Title axis matches the displayed stripe centre for every distance');
 const w=api.HUD_LAYOUT.textWidth;
 assert.strictEqual(JSON.stringify(g),JSON.stringify(api.hudGeometry({distanceM:300})),"Geometry is fixed for all digit counts");
 assert.equal(120-(55+60),5,'Fixed camera gap');
 assert.equal(g.signX,269,'Sign stays anchored beside the four-digit slot');
 assert.equal(g.stripeWidth,252,'Approved compact stripe stays fixed');
 assert.equal((g.signX-32)-(120+w),5,'Keep a clear gap beside the fixed text slot');
 assert(Math.abs(g.stripeLeft+g.stripeWidth/2-(120+w/2))<1e-8,'Stripe is centred on the distance label');
 assert(g.distanceRect.x/api.S+g.distanceRect.w/api.S<g.signX-32,'Distance patch never clears sign');
 assert(g.textWidth+120<g.signX-32,'Titles never intersect sign');
 for(const limit of [null,30,60,120])assert.strictEqual(api.makeFrame({...e,camera:{...e.camera,limit}}).length,840*232*4);
}
// Long model/type labels and all digit counts must leave both icon areas intact.
const crop=(px,x,y,w,h)=>{const rows=[];for(let yy=y*api.S;yy<(y+h)*api.S;yy++)rows.push(px.slice((yy*840+x*api.S)*4,(yy*840+(x+w)*api.S)*4));return Buffer.concat(rows);};
for(const limit of [30,60,120,null]){
 const camera={mapcamTypeCode:1,camera_model:'СТРЕЛКА',limit};
 const reference=api.makeFrame({camera,distanceM:300,type:'camera'});
 for(const distanceM of [0,9,999,1000,99999,999999])for(const model of ['', 'АВТОУРАГАН-ВСМ2', 'МОДЕЛЬ С ПРЕДЕЛЬНО ДЛИННЫМ НАЗВАНИЕМ КОМПЛЕКСА']){
  const event={camera:{...camera,camera_model:model,rearCapture:true},distanceM,type:'camera',accuracyDegraded:true};
  const pixels=api.makeFrame(event);
  assert(crop(pixels,55,40,60,50).equals(crop(reference,55,40,60,50)),'Camera pixels stay at the same location');
  assert(crop(pixels,236,33,66,65).equals(crop(reference,236,33,66,65)),'Limit/unknown-limit pixels are untouched by long text');
 }
}
const compact=require(path.join(base,'hud-compact'));
const g=compact.GEOMETRY;
const {FULL,FONT}=compact;
assert.strictEqual(FULL.center-FULL.width/2-FULL.cameraX-60,FULL.gap);
assert.strictEqual(FULL.signX-32-(FULL.center+FULL.width/2),FULL.gap);
assert(text.width('8888 м',FONT.distance,{preserveCase:true})<=FULL.width);
for(const [name,size] of Object.entries({title:18,shortTitle:19,model:16,distance:32,shortDistance:35,limit:32,unknown:11,status:12,notice:9,shortNotice:11}))
 assert(Math.abs(FONT[name]-size*1.2)<1e-6,name+' scale');
const cropShort=px=>px.slice(2*33*g.IW*4,2*104*g.IW*4);
for(const limit of [null,60,120]){
 const camera={mapcamTypeCode:1,limit};
 const ref=cropShort(compact.frame({camera,distanceM:4200},{},true));
 for(const distanceM of [1000,999,100,99,10,9,0]){
  const frame=compact.frame({camera:Object.assign({},camera,{rearCapture:true}),distanceM},{text:'ПРЕВЫШЕНИЕ',color:[211,44,54,255]},true);
  assert(ref.equals(cropShort(frame)),'Compact icons remain pixel-identical');
 }
}
// The transparent HUD badge must mask the old camera silhouette only inside
// its rounded outline and gap, including in the overlapping compact layout.
for(const lang of ['ru','en']){
 const i18n=require(path.join(base,'i18n'));i18n.setLanguage(lang);
 const e={camera:{limit:null,mapcamTypeCode:1},distanceM:300,type:'camera'};
 for(const [px,stride,x,y] of [[api.makeFrame(e),840,FULL.signX,FULL.signY],[compact.frame(e,{},true),g.IW,g.signX,g.signY]]){
  const alpha=(dx,dy)=>px[((y+dy)*2*stride+(x+dx)*2)*4+3];
  assert.equal(alpha(-29,0),255);assert.equal(alpha(29,0),255);
  assert.equal(alpha(0,-24),255);assert.equal(alpha(0,23),255);
  assert.equal(alpha(-31,0),0);assert.equal(alpha(-26,0),0);
 }
 i18n.setLanguage('ru');
}
const labels=require(path.join(base,'camera-label')).hudLabels;
assert(labels({mapcamTypeCode:1,rearCapture:true}).control.endsWith(' / В СПИНУ'));
assert(!labels({mapcamTypeCode:1,rearCapture:false}).control.includes('В СПИНУ'));
assert(!labels({typeNamespace:'estrelka',typeCode:155,rearCapture:true}).control.includes('В СПИНУ'));

console.log('PASS compact HUD: 5px gaps, fixed icons/stripe across labels and digit counts, safe partial bounds, rear label, known/unknown limits');
