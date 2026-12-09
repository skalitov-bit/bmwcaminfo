'use strict';
// A single snapshot for the pin, side panel and arrow controls. The prediction
// may reach a camera beyond the 500 nearest points in the display cache.
class MapSelection {
 constructor(){this.reset();}
 reset(){this.manualId=null;this.aheadId=null;}
 snapshot(rows,line){
  const ahead=line&&line.camera;
  const id=ahead?ahead.id:null;
  if(id!==this.aheadId){this.manualId=null;this.aheadId=id;}
  if(ahead){
   const i=rows.findIndex(c=>c.id===id);
   if(i!==0){
    rows=rows.slice();
    if(i>0)rows.splice(i,1);
    rows.unshift(ahead);
   }
  }
  const first=ahead?0:-1;
  let index=this.manualId===null?first:rows.findIndex(c=>c.id===this.manualId);
  if(index<0){this.manualId=null;index=first;}
  return {rows,index,first,manual:this.manualId!==null,camera:this.manualId===null?ahead||null:rows[index]};
 }
 step(selection,delta){
  const {rows,index,first}=selection;
  const next=Math.max(first,Math.min(rows.length-1,index+delta));
  if(next===index)return false;
  this.manualId=next===first?null:rows[next].id;
  return true;
 }
}
module.exports={MapSelection};
