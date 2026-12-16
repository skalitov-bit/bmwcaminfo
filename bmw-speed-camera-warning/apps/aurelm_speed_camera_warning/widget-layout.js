'use strict';
// Logical BMW widget coordinates. The HMI zooms and shades BackgroundImage1.
// Fit the content inside the central area, leaving the full map behind it.
const scale=2,width=384,height=256;
const fits={
 small:{side:78,top:86,height:38,diameter:32},
 medium:{side:60,top:82,height:44,diameter:36},
 large:{side:38,top:78,height:48,diameter:40}
};
const labels={small:'Малый',medium:'Средний',large:'Крупный'};
function layout(value){
 const key=value==='small'||value==='large'?value:'medium';
 const box=fits[key];
 return Object.assign({key,label:labels[key],width:width-2*box.side,
  signsTop:box.top+box.height+4,next:{small:'medium',medium:'large',large:'small'}[key]},box);
}
module.exports={layout,scale,width,height};
