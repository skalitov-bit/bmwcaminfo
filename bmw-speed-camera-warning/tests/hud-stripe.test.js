'use strict';
const assert=require('assert'),path=require('path'),fs=require('fs'),vm=require('vm');
const root=path.resolve(__dirname,'../apps/aurelm_speed_camera_warning');
const stripe=require(path.join(root,'hud-stripe')),short=require(path.join(root,'hud-compact'));
const api=vm.runInNewContext(fs.readFileSync(path.join(root,'cluster-output.js'),'utf8')+'\n({makeFrame,footer})',
 {Buffer,module:{exports:{}},require:n=>require(path.join(root,n))});
const e={camera:{id:'a',limit:60,mapcamTypeCode:1},type:'speeding',distanceM:1600};
e.stripeStartM=stripe.start(e);
assert.equal(e.stripeStartM,1600);
assert.equal(stripe.start({camera:e.camera,distanceM:700},e),1600);
assert.equal(stripe.start({camera:{id:'b'},distanceM:700},e),700);
assert.equal(stripe.start({camera:e.camera,phase:'section',distanceM:2500},e),2500);
for(const compact of [false,true]){
 const width=compact?400:504,stride=compact?488:840;
 let last=0;
 for(const distanceM of [1600,1200,800,400,100,0]){
  const event=Object.assign({},e,{distanceM});
  const px=compact?short.frame(event,api.footer(event),true):api.makeFrame(event,false);
  const a=x=>px[(x+(compact?0:100))*4+3];
  let visible=0,partial=0;
  for(let x=0;x<width;x++){
   assert.equal(a(x),a(width-1-x));
   if(a(x)>0)visible++;
   if(a(x)>0&&a(x)<255)partial++;
   assert.equal(a(x),a(x+9*stride));
  }
  assert(visible>last&&partial>6&&a(width/2)===255&&a(0)<5);
  assert(Math.abs(visible/width-(1-.8*distanceM/1600))<.025);
  last=visible;
 }
}
assert.equal(stripe.fraction({phase:'rear',distanceM:99,stripeStartM:1600}),1);
console.log('PASS both HUD formats: actual approach range, symmetric growth, transparent tips at zero, section reset and rear hold');
