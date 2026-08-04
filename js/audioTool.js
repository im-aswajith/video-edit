// audioTool.js — preview mute/volume (instant, client-side only) plus the
// "remove audio track entirely" export option handled by exportPanel.js.

import { getActive, touch } from './state.js';

let muteToggleBtn, previewMuteCheckbox, volumeSlider, removeAudioCheckbox, noAudioNotice;

const ICON_VOL_ON = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M2 6h2.6L8 3.4v9.2L4.6 10H2V6Z" fill="currentColor"/><path d="M10.5 5.5a3.5 3.5 0 0 1 0 5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M12.3 3.7a6.5 6.5 0 0 1 0 8.6" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity=".6"/></svg>';
const ICON_VOL_OFF = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M2 6h2.6L8 3.4v9.2L4.6 10H2V6Z" fill="currentColor"/><path d="M10.8 6.2 14 9.4M14 6.2l-3.2 3.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';

export function init(){
  muteToggleBtn = document.getElementById('muteToggle');
  previewMuteCheckbox = document.getElementById('previewMuteToggle');
  volumeSlider = document.getElementById('volumeSlider');
  removeAudioCheckbox = document.getElementById('removeAudioExport');
  noAudioNotice = document.getElementById('noAudioNotice');

  muteToggleBtn?.addEventListener('click', () => setMuted(!isMuted()));
  previewMuteCheckbox?.addEventListener('change', (e) => setMuted(e.target.checked));
  volumeSlider?.addEventListener('input', (e) => {
    const item = getActive(); if(!item) return;
    item.edits.previewVolume = parseFloat(e.target.value);
    if(item._mediaEl) item._mediaEl.volume = item.edits.previewVolume;
  });
  removeAudioCheckbox?.addEventListener('change', (e) => {
    const item = getActive(); if(!item) return;
    item.edits.removeAudioExport = e.target.checked;
    touch('audio');
  });

  document.addEventListener('ff:mutechanged', () => {
    const item = getActive(); if(!item) return;
    reflectMuteUI(item.edits.previewMuted);
  });

  document.addEventListener('ff:audioinfo', (e) => {
    const item = getActive();
    if(!item || (e.detail && e.detail.id !== item.id)) return;
    if(noAudioNotice) noAudioNotice.hidden = item.hasAudio !== false;
  });
}

function isMuted(){ const item = getActive(); return item ? !!item.edits.previewMuted : false; }

function setMuted(val){
  const item = getActive(); if(!item) return;
  item.edits.previewMuted = val;
  if(item._mediaEl) item._mediaEl.muted = val;
  reflectMuteUI(val);
  touch('audio');
}

function reflectMuteUI(val){
  if(previewMuteCheckbox) previewMuteCheckbox.checked = val;
  if(muteToggleBtn) muteToggleBtn.innerHTML = val ? ICON_VOL_OFF : ICON_VOL_ON;
}

export function onMediaReady(item){
  const isVideo = item.type === 'video';
  if(item._mediaEl){
    item._mediaEl.muted = !!item.edits.previewMuted;
    item._mediaEl.volume = item.edits.previewVolume ?? 1;
  }
  if(volumeSlider) volumeSlider.value = item.edits.previewVolume ?? 1;
  reflectMuteUI(!!item.edits.previewMuted);
  if(removeAudioCheckbox) removeAudioCheckbox.checked = !!item.edits.removeAudioExport;
  if(noAudioNotice) noAudioNotice.hidden = !(isVideo && item.hasAudio === false);
  if(muteToggleBtn) muteToggleBtn.hidden = !isVideo;
}
