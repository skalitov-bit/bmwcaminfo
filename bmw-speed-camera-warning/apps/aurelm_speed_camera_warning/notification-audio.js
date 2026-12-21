'use strict';
// Keep the master switch independent of the stored voice, tone and channel.
// Even the forced camera test must respect a completely silent configuration.
function muteReason(get,mix){
 if(get('notification_sound')==='off')return 'Звуковые уведомления выключены';
 if(get('mapcam_voice')==='off'&&get('notification_beeper')==='off')return 'Голос и бипер выключены';
 const volume=get('notification_volume');
 if(volume===0||volume==='0'||mix&&mix.voice===0&&mix.beeper===0)return 'Громкость звука на нуле';
 return '';
}
// Allow settings, diagnostics, stop and audio recovery even when muted.
function playsAudio(action){
 return ['audio-test','audio-overlay-test','audio-overlay-converter-test','audio-carplay-duck-test',
  'audio-file-probe','audio-mixer-listen','beeper-sounds-listen'].includes(action);
}
module.exports={muteReason,playsAudio};
