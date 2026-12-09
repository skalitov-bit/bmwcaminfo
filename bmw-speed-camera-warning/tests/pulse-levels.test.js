'use strict';
const assert=require('assert'),path=require('path'),fs=require('fs');
const root=path.join(__dirname,'../native/bmwcaminfo-voice');
const {PulseOutput}=require(path.join(root,'pulse-output'));
const read=n=>fs.readFileSync(path.join(root,'pcm',n));
function constant(sample){
 const buffer=Buffer.alloc(9600);
 for(let i=0;i<buffer.length;i+=2)buffer.writeInt16LE(sample,i);
 return buffer;
}
function render(id,volume,duck,voice,beeper,frames){
 const out=new PulseOutput({beeperSound:String(id||1),audioMix:{voice:100,beeper:100,duck}},
  {root,now:()=>0,read:beeper?()=>beeper:read});
 out.voice.enqueue(voice,volume);
 if(id)out.beep.set({cameraId:'test',volume,intervalMs:300},{});
 let energy=0,oldEnergy=0,beats=0;
 for(let k=0;k<frames;k++){
  const pair=out.frames();
  for(let i=0;i<pair[0].length;i+=2){
   const v=pair[0].readInt16LE(i),b=pair[1].readInt16LE(i);
   assert(Math.abs(v)+Math.abs(b)<=Math.floor(32767*.96));
   energy+=v*v;
   const offset=k*960+i;
   if(!id&&offset<voice.length){
    const raw=voice.readInt16LE(offset)/32768*volume/100;
    assert(Math.abs(raw)<.96);
    const old=Math.round(Math.round(raw*32767)*.45);oldEnergy+=old*old;
   }
   if(b)beats++;
  }
 }
 if(id)assert(beats>0);
 const levels=out.levels;
 assert(levels.voicePeak+levels.beeperPeak<=.96,'safe even with independent stream offsets');
 out.voice.fail('done');
 return {levels,energy,oldEnergy,beats};
}
const speech=read('strelka.pcm');
const solo=render(0,40,25,speech,null,130);
const expected=Math.round(Math.round(16000*32767/32768*.4)*.80);
assert.strictEqual(render(0,40,25,constant(16000),null,1).levels.voicePeak,expected/32768);
let peak=0;
for(const volume of [20,40,60,80,100]){
 const clean=render(0,volume,25,speech,null,130);
 assert(clean.levels.voicePeak>peak);peak=clean.levels.voicePeak;
 for(let id=1;id<=8;id++){
  const mix=render(id,volume,100,speech,null,130);
  assert.strictEqual(mix.energy,clean.energy,'voice unaffected by beeper');
  if(volume===40)assert.strictEqual(mix.levels.limitedBeeperSamples,0);
 }
}
for(const sign of [-1,1]){
 const loud=constant(sign===1?32767:-32768);
 const stress=render(1,100,100,loud,loud,10);
 assert(stress.levels.limitedBeeperSamples>0);
 assert.strictEqual(stress.beats,4800,'no break in the sustained pulse');
 const tail=constant(4000);loud.copy(tail,0,0,960);
 const recovered=render(1,100,100,loud,tail,10);
 assert(recovered.levels.limitedBeeperSamples<4800);
}
console.log('PASS PulseAudio: 8 beepers x 5 volumes, both polarities, independent peaks, recovery, voice RMS change (dB)',(10*Math.log10(solo.energy/solo.oldEnergy)).toFixed(2));
