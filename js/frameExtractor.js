// frameExtractor.js — pulls real frames via FFmpeg's fps filter (accurate,
// actual decode — not an approximate canvas-seek loop), honoring whatever
// crop and trim range are currently set so "what you see is what you get."

import { getActive } from './state.js';
import { getFFmpeg, writeInputFile, onStatus } from './mediaEngine.js';
import { getCropPixelRect } from './cropTool.js';
import { formatTime, toast, downloadBlob, guessExtension, baseName } from './utils.js';
import { probeVideoInfo } from './metadataTool.js';

let modeRadios, intervalWrap, intervalSlider, intervalNumber, estimateEl, extractBtn;
let progressWrap, progressFill, galleryEl, galleryActions, selectAllCheckbox, downloadSelectedBtn, downloadAllZipBtn;

export function init(){
  modeRadios = document.querySelectorAll('input[name="frameMode"]');
  intervalWrap = document.getElementById('frameIntervalWrap');
  intervalSlider = document.getElementById('frameIntervalSlider');
  intervalNumber = document.getElementById('frameInterval');
  estimateEl = document.getElementById('frameCountEstimate');
  extractBtn = document.getElementById('extractFramesBtn');
  progressWrap = document.getElementById('frameProgress');
  progressFill = progressWrap?.querySelector('.progress-fill');
  galleryEl = document.getElementById('frameGallery');
  galleryActions = document.getElementById('frameGalleryActions');
  selectAllCheckbox = document.getElementById('selectAllFrames');
  downloadSelectedBtn = document.getElementById('downloadSelectedFrames');
  downloadAllZipBtn = document.getElementById('downloadAllFramesZip');

  modeRadios.forEach(r => r.addEventListener('change', () => {
    intervalWrap.hidden = r.value !== 'interval';
    updateEstimate();
  }));
  intervalSlider?.addEventListener('input', () => { intervalNumber.value = intervalSlider.value; updateEstimate(); });
  intervalNumber?.addEventListener('input', () => { intervalSlider.value = intervalNumber.value; updateEstimate(); });

  extractBtn?.addEventListener('click', runExtraction);
  selectAllCheckbox?.addEventListener('change', () => {
    galleryEl.querySelectorAll('.frame-check').forEach(cb => { cb.checked = selectAllCheckbox.checked; });
  });
  downloadSelectedBtn?.addEventListener('click', downloadSelected);
  downloadAllZipBtn?.addEventListener('click', downloadAllZip);
}

export function onMediaReady(item){
  galleryEl.innerHTML = '';
  galleryActions.hidden = true;
  progressWrap.hidden = true;
  if(selectAllCheckbox) selectAllCheckbox.checked = false;
  if(item.frames && item.frames.length){
    item.frames.forEach(appendFrameCard);
    galleryActions.hidden = false;
  }
  const isVideo = item.type === 'video';
  extractBtn.disabled = !isVideo;
  updateEstimate();
}

function selectedMode(){
  return Array.from(modeRadios).find(r => r.checked)?.value || 'interval';
}

function updateEstimate(){
  const item = getActive();
  if(!item || item.type !== 'video'){ estimateEl.textContent = ''; return; }
  const dur = Math.max(0, item.edits.trim.out - item.edits.trim.in);
  let n;
  if(selectedMode() === 'every'){
    n = Math.round(dur * (item._sourceFps || 30));
  }else{
    const interval = Math.max(0.1, parseFloat(intervalNumber.value) || 1);
    n = Math.floor(dur / interval) + 1;
  }
  estimateEl.textContent = `Estimated frames: ${n}${n > 400 ? ' — this may take a while and use a lot of memory' : ''}`;
}

async function runExtraction(){
  const item = getActive();
  if(!item || item.type !== 'video') return;
  if(!item.width || !item.height){
    toast("This file's dimensions haven't finished loading yet — give it a moment and try again.", 'error');
    return;
  }
  extractBtn.disabled = true;
  progressWrap.hidden = false;
  setProgress(0);

  const unsub = onStatus((s) => { if(s && typeof s === 'object' && 'progress' in s) setProgress(s.progress); });

  try{
    if(selectedMode() === 'every' && !item._sourceFps){
      await probeVideoInfo(item); // needed once for an accurate native frame rate
    }
    const ffmpeg = await getFFmpeg();
    const ext = guessExtension(item.file);
    const inputName = `fx_${item.id}.${ext}`;
    await writeInputFile(ffmpeg, item.file, inputName);

    const { in: tIn, out: tOut } = item.edits.trim;
    const duration = Math.max(0.05, tOut - tIn);
    const mode = selectedMode();
    const interval = Math.max(0.1, parseFloat(intervalNumber.value) || 1);
    const fpsArg = mode === 'every' ? (item._sourceFps || 30) : (1 / interval);

    const crop = getCropPixelRect(item);
    const isFullFrame = crop.x === 0 && crop.y === 0 && crop.w === item.width && crop.h === item.height;
    const filters = [];
    if(!isFullFrame) filters.push(`crop=${crop.w}:${crop.h}:${crop.x}:${crop.y}`);
    filters.push(`fps=${fpsArg}`);

    await ffmpeg.exec(['-ss', String(tIn), '-i', inputName, '-t', String(duration), '-vf', filters.join(','), '-vsync', '0', 'frame_%05d.png']);
    await ffmpeg.deleteFile(inputName).catch(() => {});

    // Read sequential outputs until one is missing — avoids depending on a
    // directory-listing API and works with any ffmpeg.wasm 0.12.x build.
    const frames = [];
    galleryEl.innerHTML = '';
    let i = 1;
    const stepSeconds = mode === 'every' ? 1 / (item._sourceFps || 30) : interval;
    while(i <= 5000){
      const fname = `frame_${String(i).padStart(5, '0')}.png`;
      let data;
      try{ data = await ffmpeg.readFile(fname); }
      catch(e){ break; }
      const blob = new Blob([data.buffer], { type: 'image/png' });
      const url = URL.createObjectURL(blob);
      const time = tIn + (i - 1) * stepSeconds;
      const frameObj = { name: `frame_${String(i).padStart(5, '0')}.png`, url, blob, time };
      frames.push(frameObj);
      appendFrameCard(frameObj);
      await ffmpeg.deleteFile(fname).catch(() => {});
      i++;
    }

    item.frames = frames;
    galleryActions.hidden = frames.length === 0;
    toast(`Extracted ${frames.length} frame${frames.length === 1 ? '' : 's'}.`, 'success');
  }catch(err){
    console.error(err);
    toast('Frame extraction failed. Check the processing log for details.', 'error');
  }finally{
    unsub();
    extractBtn.disabled = false;
    progressWrap.hidden = true;
  }
}

function appendFrameCard(frameObj){
  const el = document.createElement('div');
  el.className = 'frame-item';
  el.innerHTML = `
    <img src="${frameObj.url}" alt="Frame at ${formatTime(frameObj.time)}" loading="lazy">
    <input type="checkbox" class="frame-check" aria-label="Select this frame">
    <button type="button" class="frame-download" aria-label="Download this frame">⭳</button>
    <span class="frame-label">${formatTime(frameObj.time).slice(0, 8)}</span>`;
  el.querySelector('.frame-download').addEventListener('click', (e) => {
    e.stopPropagation();
    downloadBlob(frameObj.blob, frameObj.name);
  });
  galleryEl.appendChild(el);
}

async function downloadSelected(){
  const item = getActive(); if(!item) return;
  const checks = Array.from(galleryEl.querySelectorAll('.frame-check'));
  const selected = checks.map((c, i) => (c.checked ? item.frames[i] : null)).filter(Boolean);
  if(!selected.length){ toast('Select at least one frame first.', 'error'); return; }
  await zipAndDownload(selected, `${baseName(item.name)}_frames_selected.zip`);
}

async function downloadAllZip(){
  const item = getActive();
  if(!item || !item.frames.length) return;
  await zipAndDownload(item.frames, `${baseName(item.name)}_frames.zip`);
}

async function zipAndDownload(frames, filename){
  if(!window.JSZip){ toast('The zip library failed to load — check your connection.', 'error'); return; }
  const zip = new window.JSZip();
  frames.forEach(f => zip.file(f.name, f.blob));
  const blob = await zip.generateAsync({ type: 'blob' });
  downloadBlob(blob, filename);
}

function setProgress(p){
  if(progressFill) progressFill.style.width = `${Math.round(Math.max(0, Math.min(1, p)) * 100)}%`;
}
