'use strict';
// node tools/build_widget_probes.js <extracted package>/source/javascript
const fs=require('fs'),path=require('path'),app=path.resolve(process.argv[2]);
const {Canvas}=require(path.join(app,'kit/canvas'));
const {text,speedSign}=require(path.join(app,'screen-style'));
const {housing}=require(path.join(app,'control-canvas'));
const out=path.resolve(__dirname,'../assets/widget-probes');
if(!fs.existsSync(out))fs.mkdirSync(out);
const save=(name,cv)=>fs.writeFileSync(path.join(out,'sc-'+name+'.png'),cv.png());
const camera=(cv,x,y,k)=>housing(cv,'hud',x-79.5*k,y-68.5*k,k);
const icon=new Canvas(140,140);
camera(icon,70,70,1.8);
save('camera',icon);
save('empty',new Canvas(140,140));
for(const n of [40,60,90]){
 const sign=new Canvas(140,140);
 speedSign(sign,n,70,70,67);
 save(n,sign);
}
const banner=new Canvas(384,256);
banner.roundRect(25,75,334,106,14,'#121a21');
banner.fillRect(40,75,304,5,'#ed3542');
camera(banner,93,131,1.2);
text(banner,'TEST',238,151,55,'#ffffff',{align:'center'});
save('banner',banner);
