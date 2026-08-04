// upload.js — dropzone, file intake/validation, and the media library list.
// Reading technical metadata (dimensions, duration, a thumbnail) uses only
// native <video>/<img> elements here — the heavy FFmpeg engine is loaded
// lazily elsewhere, only when the user actually runs an export/extraction.

import { addMedia, getAll, removeMedia, setActive } from './state.js';
import { formatBytes, formatTime, toast, sniffSignature, escapeHtml } from './utils.js';

let mediaListEl;

export function initUpload(){
  const dropzone = document.getElementById('dropzone');
  const fileInput = document.getElementById('fileInput');
  mediaListEl = document.getElementById('mediaList');
  if(!dropzone || !fileInput || !mediaListEl) return;

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => {
    if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); fileInput.click(); }
  });

  ['dragenter', 'dragover'].forEach(evt => {
    dropzone.addEventListener(evt, (e) => { e.preventDefault(); dropzone.classList.add('is-dragover'); });
  });
  ['dragleave', 'drop'].forEach(evt => {
    dropzone.addEventListener(evt, (e) => { e.preventDefault(); dropzone.classList.remove('is-dragover'); });
  });
  dropzone.addEventListener('drop', (e) => {
    handleFiles(Array.from(e.dataTransfer?.files || []));
  });
  fileInput.addEventListener('change', () => {
    handleFiles(Array.from(fileInput.files || []));
    fileInput.value = '';
  });
}

async function handleFiles(files){
  if(!files.length) return;
  const wasEmpty = getAll().length === 0;
  let firstAdded = null;
  for(const file of files){
    const item = await addOneFile(file);
    if(item && !firstAdded) firstAdded = item;
  }
  renderMediaList();
  if(wasEmpty && firstAdded) setActive(firstAdded.id);
}

async function addOneFile(file){
  const isVideo = file.type.startsWith('video/');
  const isImage = file.type.startsWith('image/');
  if(!isVideo && !isImage){
    toast(`"${file.name}" isn't a supported video or image file.`, 'error');
    return null;
  }
  const item = addMedia(file, isVideo ? 'video' : 'image');

  sniffSignature(file).then(sig => {
    if(!sig) return;
    const looksVideo = /MP4|MOV|WEBM|MKV/i.test(sig);
    const looksImage = /PNG|JPEG|GIF|WEBP/i.test(sig);
    if((isVideo && looksImage) || (isImage && looksVideo)){
      item._sigMismatch = true;
      renderMediaList();
    }
  }).catch(() => {});

  await hydrateMetadata(item);
  renderMediaList();
  return item;
}

function hydrateMetadata(item){
  return new Promise((resolve) => {
    if(item.type === 'image'){
      const img = new Image();
      img.onload = () => {
        item.width = img.naturalWidth;
        item.height = img.naturalHeight;
        item.edits.outW = item.width;
        item.edits.outH = item.height;
        item.thumbnailUrl = item.url;
        resolve();
      };
      img.onerror = () => resolve();
      img.src = item.url;
      return;
    }

    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.src = item.url;
    const finish = () => resolve();
    const timeout = setTimeout(finish, 6000);

    video.addEventListener('loadedmetadata', () => {
      item.duration = video.duration || 0;
      item.width = video.videoWidth || 0;
      item.height = video.videoHeight || 0;
      item.edits.trim.out = item.duration;
      item.edits.outW = item.width;
      item.edits.outH = item.height;
      // hasAudio is determined properly (and reliably) by the waveform
      // decoder in trimTool.js, which actually attempts to decode the audio
      // rather than relying on inconsistent browser-specific element flags.

      const seekTo = Math.min(0.3, (item.duration || 1) / 4);
      const onSeeked = () => {
        try{
          const canvas = document.createElement('canvas');
          canvas.width = 320;
          canvas.height = Math.max(1, Math.round(320 * ((item.height / item.width) || 0.6)));
          canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
          canvas.toBlob((blob) => {
            if(blob) item.thumbnailUrl = URL.createObjectURL(blob);
            clearTimeout(timeout);
            resolve();
          }, 'image/jpeg', 0.72);
        }catch(e){ clearTimeout(timeout); resolve(); }
      };
      video.addEventListener('seeked', onSeeked, { once: true });
      try{ video.currentTime = seekTo; }catch(e){ clearTimeout(timeout); resolve(); }
    }, { once: true });

    video.addEventListener('error', () => { clearTimeout(timeout); resolve(); }, { once: true });
  });
}

function renderMediaList(){
  mediaListEl.innerHTML = '';
  getAll().forEach(item => {
    const card = document.createElement('div');
    card.className = 'media-card';
    card.dataset.id = item.id;
    const badge = item.type === 'video'
      ? `${item.width}×${item.height} · ${formatTime(item.duration).slice(0, 8)}`
      : `${item.width}×${item.height}`;
    card.innerHTML = `
      <div class="media-card-thumb">
        ${item.thumbnailUrl ? `<img src="${item.thumbnailUrl}" alt="" loading="lazy">` : ''}
        ${item._sigMismatch ? `<span class="media-card-sig" title="This file's content signature doesn't match its extension">⚠ check type</span>` : ''}
        <span class="media-card-badge">${badge}</span>
        <button class="media-card-remove" type="button" aria-label="Remove ${escapeHtml(item.name)}">✕</button>
      </div>
      <div class="media-card-info">
        <span class="media-card-name">${escapeHtml(item.name)}</span>
        <span class="media-card-meta">${item.type.toUpperCase()} · ${formatBytes(item.size)}</span>
      </div>`;
    card.querySelector('.media-card-remove').addEventListener('click', (e) => {
      e.stopPropagation();
      removeMedia(item.id);
      renderMediaList();
    });
    card.addEventListener('click', () => setActive(item.id));
    mediaListEl.appendChild(card);
  });
}
