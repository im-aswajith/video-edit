// cropTool.js — drag-to-crop with a live preview, shared by both video and
// image sources. All crop geometry is stored as PERCENTAGES of the media's
// natural width/height (item.edits.crop), so it stays correct at any
// display size and any output resolution.

import { getActive, touch } from './state.js';
import { clamp, evenize, throttleRAF } from './utils.js';

let overlayEl, rectEl, previewCanvas, cropReadout;
let dragging = null;
let currentAspect = null; // numeric ratio (w/h), or null for free

const drawPreviewThrottled = throttleRAF(() => drawPreview());

export function init(){
  overlayEl = document.getElementById('cropOverlay');
  rectEl = document.getElementById('cropRect');
  previewCanvas = document.getElementById('cropPreviewCanvas');
  cropReadout = document.getElementById('cropReadout');

  document.querySelectorAll('.crop-handle').forEach(handle => {
    handle.addEventListener('pointerdown', onHandleDown);
  });
  bindMirroredPair('cropX', 'cropXSlider', v => updateCropField('x', v));
  bindMirroredPair('cropY', 'cropYSlider', v => updateCropField('y', v));
  bindMirroredPair('cropW', 'cropWSlider', v => updateCropField('w', v));
  bindMirroredPair('cropH', 'cropHSlider', v => updateCropField('h', v));
  bindMirroredPair('outW', 'outWSlider', v => updateOutputField('outW', v));
  bindMirroredPair('outH', 'outHSlider', v => updateOutputField('outH', v));

  document.getElementById('lockAspect')?.addEventListener('change', (e) => {
    const item = getActive(); if(!item) return;
    item.edits.lockAspect = e.target.checked;
    if(item.edits.lockAspect) syncOutputFromCrop(item);
  });

  document.querySelectorAll('#aspectChips .chip').forEach(chip => {
    chip.addEventListener('click', () => onAspectChip(chip));
  });

  document.getElementById('cropReset')?.addEventListener('click', resetCrop);
  window.addEventListener('resize', () => drawPreviewThrottled());
}

export function onMediaReady(item){
  currentAspect = null;
  document.querySelectorAll('#aspectChips .chip').forEach(c => {
    c.classList.toggle('is-active', c.dataset.ratio === (item.edits.aspectRatio || 'free'));
  });
  if(item.edits.aspectRatio && item.edits.aspectRatio !== 'free'){
    const [a, b] = item.edits.aspectRatio.split(':').map(Number);
    currentAspect = a / b;
  }
  if(!item.edits.outW) item.edits.outW = item.width || 1920;
  if(!item.edits.outH) item.edits.outH = item.height || 1080;

  overlayEl.hidden = false;
  syncOverlayFromCrop(item);
  updateNumericInputs(item);
  drawPreview();

  if(item._mediaEl && item.type === 'video' && !item._cropListenersBound){
    item._mediaEl.addEventListener('timeupdate', drawPreviewThrottled);
    item._mediaEl.addEventListener('seeked', () => drawPreview());
    item._cropListenersBound = true;
  }
}

export function getCropPixelRect(item){
  const { x, y, w, h } = item.edits.crop;
  const px = Math.round((x / 100) * item.width);
  const py = Math.round((y / 100) * item.height);
  let pw = evenize((w / 100) * item.width);
  let ph = evenize((h / 100) * item.height);
  pw = Math.min(pw, item.width - (item.width % 2));
  ph = Math.min(ph, item.height - (item.height % 2));
  const cx = Math.max(0, Math.min(px, item.width - pw));
  const cy = Math.max(0, Math.min(py, item.height - ph));
  return { x: cx, y: cy, w: Math.max(2, pw), h: Math.max(2, ph) };
}

export function resetCrop(){
  const item = getActive(); if(!item) return;
  item.edits.crop = { x: 0, y: 0, w: 100, h: 100 };
  item.edits.outW = item.width;
  item.edits.outH = item.height;
  item.edits.aspectRatio = 'free';
  currentAspect = null;
  document.querySelectorAll('#aspectChips .chip').forEach(c => c.classList.toggle('is-active', c.dataset.ratio === 'free'));
  syncOverlayFromCrop(item);
  updateNumericInputs(item);
  drawPreview();
  touch('crop');
}

/* ---------------- pointer dragging ---------------- */

function onHandleDown(e){
  const item = getActive(); if(!item) return;
  const handle = e.currentTarget.dataset.handle;
  e.currentTarget.setPointerCapture(e.pointerId);
  rectEl.classList.add('is-dragging');
  dragging = {
    handle,
    startX: e.clientX, startY: e.clientY,
    startCrop: { ...item.edits.crop },
    rect: overlayEl.getBoundingClientRect(),
  };
  window.addEventListener('pointermove', onHandleMove);
  window.addEventListener('pointerup', onHandleUp);
  e.preventDefault();
}

function onHandleMove(e){
  if(!dragging) return;
  const item = getActive(); if(!item) return;
  const dxPct = ((e.clientX - dragging.startX) / dragging.rect.width) * 100;
  const dyPct = ((e.clientY - dragging.startY) / dragging.rect.height) * 100;
  const { x, y, w, h } = dragging.startCrop;
  const MIN = 4;

  const apply = (nx, ny, nw, nh) => {
    nx = clamp(nx, 0, 100 - MIN);
    ny = clamp(ny, 0, 100 - MIN);
    nw = clamp(nw, MIN, 100 - nx);
    nh = clamp(nh, MIN, 100 - ny);
    item.edits.crop = { x: nx, y: ny, w: nw, h: nh };
  };
  const applyAspectAware = (nx, ny, nw, nh) => {
    if(currentAspect) nh = heightPercentForAspect(nw, item, currentAspect);
    apply(nx, ny, nw, nh);
  };

  switch(dragging.handle){
    case 'move': {
      const nx = clamp(x + dxPct, 0, 100 - w);
      const ny = clamp(y + dyPct, 0, 100 - h);
      item.edits.crop = { x: nx, y: ny, w, h };
      break;
    }
    case 'e': apply(x, y, w + dxPct, h); break;
    case 'w': { const nx = clamp(x + dxPct, 0, x + w - MIN); apply(nx, y, w + (x - nx), h); break; }
    case 's': apply(x, y, w, h + dyPct); break;
    case 'n': { const ny = clamp(y + dyPct, 0, y + h - MIN); apply(x, ny, w, h + (y - ny)); break; }
    case 'se': applyAspectAware(x, y, w + dxPct, h + dyPct); break;
    case 'ne': { const ny = clamp(y + dyPct, 0, y + h - MIN); applyAspectAware(x, ny, w + dxPct, h + (y - ny)); break; }
    case 'sw': { const nx = clamp(x + dxPct, 0, x + w - MIN); applyAspectAware(nx, y, w + (x - nx), h + dyPct); break; }
    case 'nw': {
      const nx = clamp(x + dxPct, 0, x + w - MIN);
      const ny = clamp(y + dyPct, 0, y + h - MIN);
      applyAspectAware(nx, ny, w + (x - nx), h + (y - ny));
      break;
    }
  }

  syncOverlayFromCrop(item);
  syncOutputFromCrop(item);
  drawPreviewThrottled();
  updateNumericInputs(item);
}

function onHandleUp(){
  window.removeEventListener('pointermove', onHandleMove);
  window.removeEventListener('pointerup', onHandleUp);
  if(rectEl) rectEl.classList.remove('is-dragging');
  dragging = null;
  drawPreview();
  touch('crop');
}

/* ---------------- aspect ratio ---------------- */

function heightPercentForAspect(wPercent, item, ratio){
  return (wPercent * item.width) / (ratio * item.height);
}
function widthPercentForAspect(hPercent, item, ratio){
  return (hPercent * ratio * item.height) / item.width;
}

function onAspectChip(chip){
  const item = getActive(); if(!item) return;
  document.querySelectorAll('#aspectChips .chip').forEach(c => c.classList.remove('is-active'));
  chip.classList.add('is-active');
  const val = chip.dataset.ratio;
  item.edits.aspectRatio = val;

  if(val === 'free'){
    currentAspect = null;
  }else{
    const [a, b] = val.split(':').map(Number);
    currentAspect = a / b;
    const { x, y, w, h } = item.edits.crop;
    const cx = x + w / 2, cy = y + h / 2;
    let nw = w;
    let nh = heightPercentForAspect(nw, item, currentAspect);
    if(nh > 100){ nh = 100; nw = widthPercentForAspect(nh, item, currentAspect); }
    const nx = clamp(cx - nw / 2, 0, 100 - nw);
    const ny = clamp(cy - nh / 2, 0, 100 - nh);
    item.edits.crop = { x: nx, y: ny, w: nw, h: nh };
  }

  syncOverlayFromCrop(item);
  syncOutputFromCrop(item);
  drawPreview();
  updateNumericInputs(item);
  touch('crop');
}

/* ---------------- numeric fields ---------------- */

function bindMirroredPair(numId, sliderId, onChange){
  const num = document.getElementById(numId);
  const slider = document.getElementById(sliderId);
  if(!num || !slider) return;
  const handler = (e) => {
    const v = parseFloat(e.target.value);
    if(isNaN(v)) return;
    num.value = v; slider.value = v;
    onChange(v);
  };
  num.addEventListener('input', handler);
  slider.addEventListener('input', handler);
}

function updateCropField(key, value){
  const item = getActive(); if(!item) return;
  const crop = { ...item.edits.crop };
  if(key === 'x') crop.x = clamp(value, 0, 100 - crop.w);
  if(key === 'y') crop.y = clamp(value, 0, 100 - crop.h);
  if(key === 'w') crop.w = clamp(value, 1, 100 - crop.x);
  if(key === 'h') crop.h = clamp(value, 1, 100 - crop.y);
  if(currentAspect){
    if(key === 'w') crop.h = clamp(heightPercentForAspect(crop.w, item, currentAspect), 1, 100 - crop.y);
    if(key === 'h') crop.w = clamp(widthPercentForAspect(crop.h, item, currentAspect), 1, 100 - crop.x);
  }
  item.edits.crop = crop;
  syncOverlayFromCrop(item);
  syncOutputFromCrop(item);
  drawPreviewThrottled();
  touch('crop');
}

function updateOutputField(which, rawValue){
  const item = getActive(); if(!item) return;
  const value = Math.max(2, Math.round(rawValue));
  const { w, h } = item.edits.crop;
  const cropAspect = ((w / 100) * item.width) / (((h / 100) * item.height) || 1);

  if(which === 'outW'){
    item.edits.outW = value;
    if(item.edits.lockAspect) item.edits.outH = evenize(value / cropAspect);
  }else{
    item.edits.outH = value;
    if(item.edits.lockAspect) item.edits.outW = evenize(value * cropAspect);
  }
  updateNumericInputs(item);
  drawPreview();
  touch('crop');
}

function syncOutputFromCrop(item){
  if(!item.edits.lockAspect || !item.edits.outW) return;
  const { w, h } = item.edits.crop;
  const cropPxW = (w / 100) * item.width;
  const cropPxH = (h / 100) * item.height;
  if(cropPxH <= 0) return;
  item.edits.outH = evenize(item.edits.outW / (cropPxW / cropPxH));
}

function updateNumericInputs(item){
  const { x, y, w, h } = item.edits.crop;
  setPair('cropX', x); setPair('cropY', y); setPair('cropW', w); setPair('cropH', h);
  setPair('outW', item.edits.outW); setPair('outH', item.edits.outH);
}
function setPair(baseId, value){
  const num = document.getElementById(baseId);
  const slider = document.getElementById(baseId + 'Slider');
  const rounded = Math.round(value * 10) / 10;
  if(num) num.value = rounded;
  if(slider) slider.value = rounded;
}

/* ---------------- rendering ---------------- */

function syncOverlayFromCrop(item){
  if(!overlayEl) return;
  const { x, y, w, h } = item.edits.crop;
  overlayEl.style.setProperty('--cx', x + '%');
  overlayEl.style.setProperty('--cy', y + '%');
  overlayEl.style.setProperty('--cw', w + '%');
  overlayEl.style.setProperty('--ch', h + '%');
}

function drawPreview(){
  const item = getActive();
  if(!item || !item._mediaEl || !previewCanvas || !item.width) return;
  const { x, y, w, h } = item.edits.crop;
  const sx = (x / 100) * item.width;
  const sy = (y / 100) * item.height;
  const sw = (w / 100) * item.width;
  const sh = (h / 100) * item.height;
  const maxW = 360;
  const aspect = sw / sh || 1;
  previewCanvas.width = maxW;
  previewCanvas.height = Math.max(1, Math.round(maxW / aspect));
  const ctx = previewCanvas.getContext('2d');
  ctx.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
  try{
    ctx.drawImage(item._mediaEl, sx, sy, sw, sh, 0, 0, previewCanvas.width, previewCanvas.height);
  }catch(e){ /* media not yet seekable/decodable — skip this frame */ }

  if(cropReadout){
    const outW = item.edits.outW || Math.round(sw);
    const outH = item.edits.outH || Math.round(sh);
    cropReadout.textContent = `${Math.round(x)}%, ${Math.round(y)}% · ${Math.round(w)}%×${Math.round(h)}% → ${outW}×${outH}px`;
  }
}
