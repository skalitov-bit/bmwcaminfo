'use strict';
const titles=require('./page-titles.json');
function section(view,dialog,warnings,types,maps,audio){
 if(dialog)return {language:'LANGUAGE',hdd:'HDD_NOTICE',support:'SUPPORT',exclusion:'WARNINGS'}[dialog];
 if(view==='SETTINGS'&&warnings)return 'WARNINGS';
 if(view==='NOTIFICATION_TYPES')return types.channel==='banner'?'BANNERS':'VOICES';
 if(view==='CITY_MAPS')return maps.showStorage?'HDD':maps.scope==='installed'?'INSTALLED_MAPS':maps.scope==='russia'?'RU_MAPS':maps.scope==='germany'?'DE_MAPS':'CITY_MAPS';
 if(view==='AUDIO_CHANNELS')return {files:'OVERLAY_FILES',mixer:'MIXER','beeper-sounds':'BEEPER',share:'SHARE',report:audio.reportHome==='engineering'?'DISPLAY_LOG':'REPORT',duck:'DUCK'}[audio.screen]||view;
 return view;
}
// Use the same StringId cell as the stock state. The generic ui.text helper
// swallows transport errors, so check the component acknowledgement directly.
class PageTitle{
 constructor(ui,log,repaint,timeout){
  this.ui=ui;this.log=log;this.repaint=repaint;this.timeout=timeout||2500;
  this.available=typeof ui.comp==='function';this.ready=false;this.requested=null;this.sent=null;
 }
 hide(){this.requested=null;this.sent=null;this.generation=(this.generation||0)+1;}
 show(key,language){
  if(!this.available)return false;
  this.requested=titles[key]?'SID_SPEEDCAM_PAGE_'+key+'_'+(language==='en'||language==='de'?language.toUpperCase():'RU'):'SID_AURELM_SPEED_CAMERA_WARNING_MAIN_TITLE';
  this.flush();return this.ready;
 }
 flush(){
  if(!this.available||this.pending||!this.requested||this.sent===this.requested)return;
  const id=this.requested,generation=this.generation;
  this.pending=true;
  let component;
  const restore=()=>{
   if(!component||typeof component.setValue!=='function')return;
   try{Promise.resolve(component.setValue(0,'Text','SID_AURELM_SPEED_CAMERA_WARNING_MAIN_TITLE','StringId')).catch(()=>{});}catch(e){}
  };
  const finish=err=>{
   clearTimeout(timer);
   if(!this.pending||!this.available){if(!err)restore();return;}
   this.pending=false;
   if(err){
    this.available=false;if(this.ready)restore();this.ready=false;
    this.log.warn('MAIN_TITLE_FALLBACK '+String(err));
    this.repaint();return;
   }
   if(this.generation===generation)this.sent=id;
   const first=!this.ready;this.ready=true;
   this.flush();
   if(first&&this.requested)this.repaint();
  };
  const timer=setTimeout(()=>finish(new Error('RHMI timeout')),this.timeout);
  try{
   component=this.ui.comp('MAIN_TITLE');
   if(!component||typeof component.setValue!=='function')throw new Error('missing MAIN_TITLE');
   Promise.resolve(component.setValue(0,'Text',id,'StringId')).then(r=>finish(r===false?new Error('RHMI rejected title'):null),e=>finish(e||new Error('RHMI error')));
  }catch(e){finish(e);}
 }
}
module.exports={PageTitle,section};
