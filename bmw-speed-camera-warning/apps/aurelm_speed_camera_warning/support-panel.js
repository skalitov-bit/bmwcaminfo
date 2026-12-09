'use strict';
const qrcode=require('./report-qrcode');
const URL='https://pay.cloudtips.ru/p/93ccdd74';
const INTERNATIONAL_URL='https://buymeacoffee.com/skalitov';
// Code-native artwork: the donut does not depend on emoji/font support on MGU.
function donut(cv,x,y,r,bg){
 const k=r/24;
 const dot=(a,b,size,c)=>cv.circle(x+a*k,y+b*k,size*k,c);
 const dash=(a,b,dx,dy,w,c)=>{
  cv.line(x+a*k,y+b*k,x+(a+dx)*k,y+(b+dy)*k,w*k,c);
  dot(a,b,w/2,c);dot(a+dx,b+dy,w/2,c);
 };
 // Golden crust, cherry glaze and an open centre even at 44 px.
 dot(0,0,24,'#cb631e');dot(0,-1.5,22.5,'#ffb438');dot(0,-3,20.8,'#ffdc83');
 dot(0,-1.5,20,'#b82022');dot(0,-2.5,19.5,'#f0382c');
 dot(-1,-4,17.8,'#ff4731');
 for(const [a,b,size] of [[-16,6,3.8],[-9,13,4.7],[3,15,4],[14,9,3.6]])dot(a,b,size,'#f0382c');
 dot(0,-1,8.5,'#a72e16');dot(0,.5,7.5,'#ffbc51');dot(0,0,6.1,bg);
 for(const [a,b,dx,dy,c] of [
  [-14,-9,3,-3,'#fff9de'],[-6,-17,4,1,'#55f2ff'],[6,-15,2,3,'#ffef44'],
  [12,-8,3,-1,'#fffaf0'],[15,-1,-2,4,'#5affca'],[9,9,3,2,'#ffe945'],
  [0,14,3,-2,'#81f1ff'],[-10,9,2,3,'#fff8ea'],[-16,1,3,2,'#ffef44'],
  [-10,-4,-1,2,'#85faff'],[1,-12,1,1,'#e3b2ff']
 ])dash(a,b,dx,dy,3,c);
}
class SupportPanel{
 constructor(close){this.close=close;this.codes=Object.create(null);}
 matrix(url){url=url||URL;if(!this.codes[url]){const qr=qrcode(0,'M');qr.addData(url,'Byte');qr.make();this.codes[url]=qr;}return this.codes[url];}
 drawQr(cv,url,x,y){
  const qr=this.matrix(url),n=qr.getModuleCount(),cell=8,size=(n+8)*cell;
  cv.fillRect(x,y,size,size,'#ffffff');
  for(let row=0;row<n;row++)for(let col=0;col<n;col++)if(qr.isDark(row,col))cv.fillRect(x+(col+4)*cell,y+(row+4)*cell,cell,cell,'#000000');
  return size;
 }
 draw(cv,style,target){
  const C=style.colors,txt=style.text;
  cv.fillRect(210,28,1180,462,C.panel);cv.strokeRoundRect(210,28,1180,462,0,2,C.edge);
  donut(cv,254,66,29,C.panel);txt(cv,'ПОДДЕРЖАТЬ ПРОЕКТ',298,77,30,C.text,{maxWidth:1000});
  const leftSize=this.drawQr(cv,URL,246,112),rightSize=this.drawQr(cv,INTERNATIONAL_URL,1062,112);
  txt(cv,'CLOUDTIPS',246+leftSize/2,443,25,C.text,{align:'center',maxWidth:296});
  txt(cv,'ОПЛАТА ИЗ РФ',246+leftSize/2,472,18,C.muted,{align:'center',maxWidth:296});
  txt(cv,'BUY ME A COFFEE',1062+rightSize/2,443,25,C.text,{align:'center',maxWidth:296});
  txt(cv,'ОПЛАТА ИЗ ДРУГИХ СТРАН',1062+rightSize/2,472,18,C.muted,{align:'center',maxWidth:296});
  const center=802;
  [['СПАСИБО, ЧТО ПОЛЬЗУЕТЕСЬ SPEEDCAM!',147,23,C.text],
   ['Отсканируйте любой QR-код',194,24,C.text],
   ['камерой телефона.',226,24,C.text],
   ['База данных и проект',273,21,C.muted],
   ['распространяются бесплатно.',302,21,C.muted],
   ['Запрос карт регионов',340,22,C.text],
   ['и другие пожелания:',368,22,C.text]].forEach(t=>txt(cv,t[0],center,t[1],t[2],t[3],{align:'center',maxWidth:462,preserveCommas:true}));
  const contact='TELEGRAM: skalitov',contactLeft=center-(require('./cluster-text').width(contact,24)+48)/2,iconX=contactLeft+17;
  cv.circle(iconX,402,17,'#229ed9');
  // Optical centering: align the filled paper plane's centre with the circle.
  cv.quad([[iconX-15,401],[iconX+9,392],[iconX+5,413],[iconX-5,406]],'#ffffff');
  cv.quad([[iconX-5,406],[iconX+4,397],[iconX-2,408],[iconX-3,412]],'#b6e0f4');
  txt(cv,contact,contactLeft+48,410,24,C.text,{maxWidth:415});
  style.drawSelection(cv,571,432,462,42);
  txt(cv,'ЗАКРЫТЬ',center,461,23,C.text,{align:'center',maxWidth:422});
  target(cv,571,432,462,42,this.close,'support-close');
 }
 tap(x,y){if(x>=571&&x<1033&&y>=432&&y<474)this.close();}
}
module.exports={SupportPanel,donut,URL,INTERNATIONAL_URL};
