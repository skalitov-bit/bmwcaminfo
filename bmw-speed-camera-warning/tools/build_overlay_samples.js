'use strict';
// Rebuild after replacing camera-500 PCM. Use the same 40% gain as the M4A
// volume-40 set, without beeper, ducking or a second volume adjustment.
const fs=require('fs'),path=require('path');
const root=path.resolve(__dirname,'../native/bmwcaminfo-voice');
const {wavHeader,RATE}=require(root+'/pcm-mixer');
const {stereo48}=require(root+'/audio-trial');
function samples(dir){
 const out={};
 for(const prefix of ['','en-','de-']){
  const name=prefix+'camera-500',mono=fs.readFileSync(path.join(dir,'pcm',name+'.pcm'));
  if(!mono.length||mono.length%2)throw Error('Invalid recording '+name);
  for(let i=0;i<mono.length;i+=2)mono.writeInt16LE(Math.round(mono.readInt16LE(i)*.4),i);
  const stereo=stereo48()(mono);
  out[name+'-24.wav']=Buffer.concat([wavHeader(mono.length,RATE,1),mono]);
  out[name+'-48.wav']=Buffer.concat([wavHeader(stereo.length,48000,2),stereo]);
 }
 return out;
}
if(require.main===module){
 const files=samples(root);
 for(const name of Object.keys(files))fs.writeFileSync(path.join(root,'audio/volume-40',name),files[name]);
}
module.exports={samples};
