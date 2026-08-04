// trimTool.js — a real waveform timeline (decoded via Web Audio API, not a
// placeholder image) with drag handles for in/out points. Trim state is
// always stored in absolute seconds; only rendering passes through a
// "view window" so zoom can narrow the visible range without touching the
// underlying trim.in / trim.out values.

import { getActive, touch } from './state.js';
import { clamp, formatTime, parseTimeToSeconds } from './utils.js';

let timelineEl, waveformCanvas, inHandle, outHandle, playhead, dimL, dimR;
let currentTimeEl, durationEl, playPauseBtn, zoomSlider, zoomWrap, previewControls;
let inTimeInput, outTimeInput, durationReadout;

let dragging = null;
let viewWindow = { start: 0, end: 1 };
let previewingSelection = false;

const ICON_PLAY = '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M4 2.8v10.4c0 .8.9 1.3 1.6.9l8.4-5.2a1 1 0 0 0 0-1.8L5.6 1.9C4.9 1.5 4 2 4 2.8Z"/></svg>';
const ICON_PAUSE = '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><rect x="3.5" y="2.5" width="3.2" height="11" rx="1"/><rect x="9.3" y="2.5" width="3.2" height="11" rx="1"/></svg>';

export function init(){
  timelineEl = document.getElementById('timeline');
  waveformCanvas = document.getElementById('waveformCanvas');
  inHandle = document.getElementById('trimIn');
  outHandle = document.getElementById('trimOut');
  playhead = document.getElementById('playhead');
  dimL = document.getElementById('timelineDimL');
  dimR = document.getElementById('timelineDimR');
  currentTimeEl = document.getElementById('currentTimeReadout');
  durationEl = document.getElementById('durationReadout');
  playPauseBtn = document.getElementById('playPause');
  zoomSlider = document.getElementById('timelineZoom');
  zoomWrap = document.getElementById('timelineZoomWrap');
  previewControls = document.getElementById('previewControls');
  inTimeInput = document.getElementById('trimInTime');
  outTimeInput = document.getElementById('trimOutTime');
  durationReadout = document.getElementById('trimDurationReadout');

  inHandle?.addEventListener('pointerdown', (e) => startDrag(e, 'in'));
  outHandle?.addEventListener('pointerdown', (e) => startDrag(e, 'out'));
  timelineEl?.addEventListener('pointerdown', onTimelineScrub);
  playPauseBtn?.addEventListener('click', togglePlay);
  document.getElementById('previewSelection')?.addEventListener('click', previewSelection);
  document.getElementById('trimReset')?.addEventListener('click', resetTrim);
  inTimeInput?.addEventListener('change', () => setInFromText(inTimeInput.value));
  outTimeInput?.addEventListener('change', () => setOutFromText(outTimeInput.value));
  zoomSlider?.addEventListener('input', applyZoom);

  document.addEventListener('ff:trimchanged', () => { const item = getActive(); if(item) renderTrimUI(item); });

  requestAnimationFrame(updatePlayheadLoop);
}

export function onMediaReady(item){
  const isVideo = item.type === 'video';
  if(previewControls) previewControls.hidden = !isVideo;
  if(zoomWrap) zoomWrap.hidden = !isVideo;
  if(!isVideo) return;

  viewWindow = { start: 0, end: Math.max(item.duration, 0.1) };
  if(zoomSlider) zoomSlider.value = 1;
  durationEl.textContent = formatTime(item.duration);
  renderTrimUI(item);
  if(playPauseBtn) playPauseBtn.innerHTML = ICON_PLAY;

  if(item._mediaEl && !item._trimListenersBound){
    item._mediaEl.addEventListener('play', () => { if(playPauseBtn) playPauseBtn.innerHTML = ICON_PAUSE; });
    item._mediaEl.addEventListener('pause', () => {
      if(playPauseBtn) playPauseBtn.innerHTML = ICON_PLAY;
      previewingSelection = false;
    });
    item._trimListenersBound = true;
  }

  if(item._waveformPeaks === undefined) computeWaveform(item);
  else drawWaveform(item);
}

function resetTrim(){
  const item = getActive(); if(!item) return;
  item.edits.trim = { in: 0, out: item.duration };
  renderTrimUI(item);
  touch('trim');
}

/* ---------------- dragging & scrubbing ---------------- */

function startDrag(e, which){
  const item = getActive(); if(!item) return;
  e.currentTarget.setPointerCapture(e.pointerId);
  dragging = { which, rect: timelineEl.getBoundingClientRect() };
  window.addEventListener('pointermove', onDragMove);
  window.addEventListener('pointerup', onDragEnd);
  e.preventDefault();
  e.stopPropagation();
}

function onDragMove(e){
  if(!dragging) return;
  const item = getActive(); if(!item) return;
  const t = pxToTime(e.clientX, dragging.rect);
  const MIN_GAP = 0.05;
  if(dragging.which === 'in'){
    item.edits.trim.in = clamp(t, 0, item.edits.trim.out - MIN_GAP);
    seekPreview(item.edits.trim.in);
  }else{
    item.edits.trim.out = clamp(t, item.edits.trim.in + MIN_GAP, item.duration);
    seekPreview(item.edits.trim.out);
  }
  renderTrimUI(item);
  touch('trim');
}

function onDragEnd(){
  window.removeEventListener('pointermove', onDragMove);
  window.removeEventListener('pointerup', onDragEnd);
  dragging = null;
}

function onTimelineScrub(e){
  if(e.target === inHandle || e.target === outHandle || inHandle.contains(e.target) || outHandle.contains(e.target)) return;
  const item = getActive(); if(!item || item.type !== 'video') return;
  const rect = timelineEl.getBoundingClientRect();
  seekPreview(pxToTime(e.clientX, rect));
  const move = (ev) => seekPreview(pxToTime(ev.clientX, rect));
  const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

function seekPreview(t){
  const item = getActive();
  if(item && item._mediaEl && item.type === 'video'){
    try{ item._mediaEl.currentTime = clamp(t, 0, item.duration); }catch(e){ /* not seekable yet */ }
  }
}

/* ---------------- playback ---------------- */

function togglePlay(){
  const item = getActive();
  if(!item || !item._mediaEl || item.type !== 'video') return;
  if(item._mediaEl.paused) item._mediaEl.play(); else item._mediaEl.pause();
}

function previewSelection(){
  const item = getActive();
  if(!item || !item._mediaEl || item.type !== 'video') return;
  previewingSelection = true;
  try{ item._mediaEl.currentTime = item.edits.trim.in; }catch(e){}
  item._mediaEl.play();
}

function updatePlayheadLoop(){
  const item = getActive();
  if(item && item._mediaEl && item.type === 'video' && timelineEl){
    const t = item._mediaEl.currentTime;
    timelineEl.style.setProperty('--playhead', timeToPercent(t) + '%');
    if(currentTimeEl) currentTimeEl.textContent = formatTime(t);
    if(previewingSelection && t >= item.edits.trim.out - 0.02){
      try{ item._mediaEl.currentTime = item.edits.trim.in; }catch(e){}
    }
  }
  requestAnimationFrame(updatePlayheadLoop);
}

/* ---------------- text inputs ---------------- */

function setInFromText(str){
  const item = getActive(); if(!item) return;
  item.edits.trim.in = clamp(parseTimeToSeconds(str), 0, item.edits.trim.out - 0.05);
  renderTrimUI(item);
  seekPreview(item.edits.trim.in);
  touch('trim');
}
function setOutFromText(str){
  const item = getActive(); if(!item) return;
  item.edits.trim.out = clamp(parseTimeToSeconds(str), item.edits.trim.in + 0.05, item.duration);
  renderTrimUI(item);
  seekPreview(item.edits.trim.out);
  touch('trim');
}

/* ---------------- zoom / view window ---------------- */

function applyZoom(){
  const item = getActive(); if(!item) return;
  const factor = parseFloat(zoomSlider.value) || 1;
  const windowWidth = Math.max(item.duration / factor, 0.5);
  const center = item._mediaEl ? item._mediaEl.currentTime : item.edits.trim.in;
  const start = clamp(center - windowWidth / 2, 0, Math.max(0, item.duration - windowWidth));
  viewWindow = { start, end: start + windowWidth };
  drawWaveform(item);
  renderTrimUI(item);
}

function pxToTime(clientX, rect){
  const pct = clamp(((clientX - rect.left) / rect.width) * 100, 0, 100);
  return percentToTime(pct);
}
function percentToTime(pct){
  const { start, end } = viewWindow;
  return start + (pct / 100) * (end - start);
}
function timeToPercent(t){
  const { start, end } = viewWindow;
  if(end - start <= 0) return 0;
  return clamp(((t - start) / (end - start)) * 100, 0, 100);
}

/* ---------------- rendering ---------------- */

function renderTrimUI(item){
  const inPct = timeToPercent(item.edits.trim.in);
  const outPct = timeToPercent(item.edits.trim.out);
  timelineEl.style.setProperty('--in', inPct + '%');
  timelineEl.style.setProperty('--out', outPct + '%');
  if(inTimeInput) inTimeInput.value = formatTime(item.edits.trim.in);
  if(outTimeInput) outTimeInput.value = formatTime(item.edits.trim.out);
  if(durationReadout) durationReadout.textContent = `Selected duration: ${formatTime(item.edits.trim.out - item.edits.trim.in)}`;
}

async function computeWaveform(item){
  if(item.type !== 'video'){
    item._waveformPeaks = null;
    return;
  }
  try{
    const arrayBuffer = await item.file.arrayBuffer();
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const audioCtx = new AudioCtx();
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    const raw = audioBuffer.getChannelData(0);
    const samples = 800;
    const blockSize = Math.max(1, Math.floor(raw.length / samples));
    const peaks = new Float32Array(samples);
    for(let i = 0; i < samples; i++){
      let sum = 0;
      const startIdx = i * blockSize;
      for(let j = 0; j < blockSize; j++){ const v = raw[startIdx + j] || 0; sum += v * v; }
      peaks[i] = Math.sqrt(sum / blockSize);
    }
    item._waveformPeaks = peaks;
    item._waveformDuration = audioBuffer.duration;
    item.hasAudio = true;
    audioCtx.close();
  }catch(e){
    // Decoding failed — genuinely no audio track, or a codec the browser
    // can't decode via Web Audio. Either way, treat it as "no usable audio".
    item._waveformPeaks = null;
    item.hasAudio = false;
  }
  drawWaveform(item);
  document.dispatchEvent(new CustomEvent('ff:audioinfo', { detail: { id: item.id } }));
}

function drawWaveform(item){
  if(!waveformCanvas) return;
  const dpr = window.devicePixelRatio || 1;
  const rectW = waveformCanvas.clientWidth || 300;
  const rectH = waveformCanvas.clientHeight || 40;
  waveformCanvas.width = rectW * dpr;
  waveformCanvas.height = rectH * dpr;
  const ctx = waveformCanvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, rectW, rectH);
  const midY = rectH / 2;
  const peaks = item._waveformPeaks;

  if(!peaks){
    ctx.strokeStyle = 'rgba(138,143,152,.35)';
    ctx.beginPath(); ctx.moveTo(0, midY); ctx.lineTo(rectW, midY); ctx.stroke();
    return;
  }
  const duration = item.duration || item._waveformDuration || 1;
  const startIdx = Math.max(0, Math.floor((viewWindow.start / duration) * peaks.length));
  const endIdx = Math.min(peaks.length, Math.ceil((viewWindow.end / duration) * peaks.length));
  const visible = peaks.slice(startIdx, endIdx);
  if(!visible.length) return;
  const barW = rectW / visible.length;
  let maxPeak = 0;
  for(let i = 0; i < visible.length; i++) maxPeak = Math.max(maxPeak, visible[i]);
  maxPeak = maxPeak || 1;
  ctx.fillStyle = 'rgba(47,216,196,.55)';
  for(let i = 0; i < visible.length; i++){
    const norm = visible[i] / maxPeak;
    const h = Math.max(1, norm * (rectH * 0.42));
    ctx.fillRect(i * barW, midY - h, Math.max(1, barW - 1), h * 2);
  }
}
