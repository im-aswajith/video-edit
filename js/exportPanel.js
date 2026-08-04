// exportPanel.js — where every other tab's edits actually get applied.
// Video always goes through FFmpeg; images go through a plain canvas
// re-encode (crop is just drawImage with a source rect — no engine needed).
// In both cases the output is freshly built from decoded pixels/audio only,
// which is what makes the metadata-sanitizing guarantee real rather than
// cosmetic: nothing from the original file's raw bytes is copied forward
// except when the "fast clean" remux path is used with zero other edits,
// where only the container-level metadata is stripped from an unmodified
// audio/video stream.

import { getActive } from './state.js';
import { getFFmpeg, writeInputFile, onStatus } from './mediaEngine.js';
import { getCropPixelRect } from './cropTool.js';
import { formatBytes, formatTime, guessExtension, downloadBlob, toast, evenize, escapeHtml, baseName } from './utils.js';

let summaryEl, applyBtn, progressWrap, progressFill, statusLine, resultEl, imageFormatWrap, qualityWrap, qualitySlider;

export function init(){
  summaryEl = document.getElementById('exportSummary');
  applyBtn = document.getElementById('applyExportBtn');
  progressWrap = document.getElementById('exportProgress');
  progressFill = progressWrap?.querySelector('.progress-fill');
  statusLine = document.getElementById('exportStatusLine');
  resultEl = document.getElementById('exportResult');
  imageFormatWrap = document.getElementById('imageFormatWrap');
  qualityWrap = document.getElementById('qualityWrap');
  qualitySlider = document.getElementById('qualitySlider');

  applyBtn?.addEventListener('click', runExport);
  document.querySelectorAll('input[name="imageFormat"]').forEach(r => {
    r.addEventListener('change', () => {
      const item = getActive(); if(!item) return;
      item.edits.imageFormat = r.value;
      if(qualityWrap) qualityWrap.hidden = r.value === 'png';
    });
  });
  qualitySlider?.addEventListener('input', () => {
    const item = getActive(); if(!item) return;
    item.edits.quality = parseFloat(qualitySlider.value);
  });
}

export function onMediaReady(item){
  resultEl.hidden = true;
  progressWrap.hidden = true;
  statusLine.textContent = '';
  imageFormatWrap.hidden = item.type !== 'image';
  if(qualityWrap) qualityWrap.hidden = item.edits.imageFormat === 'png';
  refreshSummary();
}

export function refreshSummary(){
  const item = getActive();
  if(!item || !summaryEl){ if(summaryEl) summaryEl.innerHTML = ''; return; }
  const rows = [];
  const crop = item.edits.crop;
  const isFullCrop = crop.x === 0 && crop.y === 0 && crop.w === 100 && crop.h === 100;
  rows.push(['Crop', isFullCrop ? 'Full frame' : `${Math.round(crop.x)}%, ${Math.round(crop.y)}% · ${Math.round(crop.w)}%×${Math.round(crop.h)}%`]);
  rows.push(['Output size', `${item.edits.outW || item.width}×${item.edits.outH || item.height}px`]);
  if(item.type === 'video'){
    const dur = item.edits.trim.out - item.edits.trim.in;
    const isFullTrim = item.edits.trim.in <= 0.001 && Math.abs(item.edits.trim.out - item.duration) < 0.05;
    rows.push(['Trim', isFullTrim ? 'Full length' : `${formatTime(item.edits.trim.in).slice(0,8)} → ${formatTime(item.edits.trim.out).slice(0,8)} (${formatTime(dur).slice(0,8)})`]);
    rows.push(['Audio', item.edits.removeAudioExport ? 'Removed' : (item.hasAudio === false ? 'None in source' : 'Kept')]);
    rows.push(['Metadata', item.edits.metadataStripMode === 'deep' ? 'Deep clean (bit-exact re-encode)' : 'Fast clean (stripped)']);
  }else{
    rows.push(['Format', item.edits.imageFormat.toUpperCase()]);
  }
  summaryEl.innerHTML = rows.map(([k, v]) => `<div class="summary-row"><span>${escapeHtml(k)}</span><span>${escapeHtml(String(v))}</span></div>`).join('');
}

async function runExport(){
  const item = getActive();
  if(!item) return;
  if(!item.width || !item.height){
    toast("This file's dimensions haven't finished loading yet — give it a moment and try again.", 'error');
    return;
  }
  applyBtn.disabled = true;
  resultEl.hidden = true;
  progressWrap.hidden = false;
  setProgress(0);
  statusLine.textContent = item.type === 'video' ? 'Preparing…' : 'Processing…';

  try{
    if(item.type === 'image') await exportImage(item);
    else await exportVideo(item);
  }catch(err){
    console.error(err);
    toast('Export failed. Check the processing log for details.', 'error');
    statusLine.textContent = 'Export failed.';
  }finally{
    applyBtn.disabled = false;
    progressWrap.hidden = true;
  }
}

async function exportImage(item){
  const crop = getCropPixelRect(item);
  const outW = item.edits.outW || crop.w;
  const outH = item.edits.outH || crop.h;

  const canvas = document.createElement('canvas');
  canvas.width = outW; canvas.height = outH;
  const ctx = canvas.getContext('2d');
  const sourceEl = item._mediaEl || await loadImageEl(item.url);
  ctx.drawImage(sourceEl, crop.x, crop.y, crop.w, crop.h, 0, 0, outW, outH);

  const mime = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' }[item.edits.imageFormat] || 'image/png';
  const quality = item.edits.imageFormat === 'png' ? undefined : item.edits.quality;

  statusLine.textContent = 'Re-encoding pixels — this is what strips any hidden metadata.';
  const blob = await new Promise(resolve => canvas.toBlob(resolve, mime, quality));
  if(!blob) throw new Error('Canvas export failed');

  setProgress(1);
  const ext = item.edits.imageFormat === 'jpeg' ? 'jpg' : item.edits.imageFormat;
  showResult(item, blob, `${baseName(item.name)}_edited.${ext}`);
}

function loadImageEl(url){
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

async function exportVideo(item){
  const ffmpeg = await getFFmpeg();
  const unsub = onStatus((s) => { if(s && typeof s === 'object' && 'progress' in s) setProgress(s.progress); });
  statusLine.textContent = 'Preparing file…';

  const ext = guessExtension(item.file);
  const inputName = `src_${item.id}.${ext}`;
  await writeInputFile(ffmpeg, item.file, inputName);

  const crop = getCropPixelRect(item);
  const isFullCrop = crop.x === 0 && crop.y === 0 && crop.w === item.width && crop.h === item.height;
  const outW = evenize(item.edits.outW || item.width);
  const outH = evenize(item.edits.outH || item.height);
  const isFullSize = outW === evenize(item.width) && outH === evenize(item.height);
  const { in: tIn, out: tOut } = item.edits.trim;
  const duration = Math.max(0.05, tOut - tIn);
  const isFullTrim = tIn <= 0.001 && Math.abs(tOut - item.duration) < 0.05;
  const removeAudio = item.edits.removeAudioExport || item.hasAudio === false;
  const wantsDeep = item.edits.metadataStripMode === 'deep';

  // If nothing but metadata needs to change, remux (stream copy) instead of
  // re-encoding — same container as the source, genuinely fast, and still
  // strips every container-level metadata field.
  const canRemux = isFullCrop && isFullSize && isFullTrim && !removeAudio && !wantsDeep;

  let args, outExt, mimeType;
  if(canRemux){
    statusLine.textContent = 'Stripping metadata (no re-encode needed)…';
    setProgress(0.5);
    outExt = ext;
    mimeType = item.file.type || 'video/mp4';
  }else{
    statusLine.textContent = 'Encoding…';
    outExt = 'mp4';
    mimeType = 'video/mp4';
  }
  const outName = `out_${item.id}.${outExt}`;

  if(canRemux){
    args = ['-i', inputName, '-map_metadata', '-1', '-map_chapters', '-1', '-c', 'copy', outName];
  }else{
    const filters = [];
    if(!isFullCrop) filters.push(`crop=${crop.w}:${crop.h}:${crop.x}:${crop.y}`);
    filters.push(`scale=${outW}:${outH}`);
    args = ['-ss', String(tIn), '-i', inputName, '-t', String(duration), '-vf', filters.join(',')];
    args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p');
    if(removeAudio) args.push('-an');
    else args.push('-c:a', 'aac', '-b:a', '160k');
    args.push('-map_metadata', '-1', '-map_chapters', '-1');
    if(wantsDeep) args.push('-fflags', '+bitexact');
    args.push(outName);
  }

  await ffmpeg.exec(args);
  unsub();

  const data = await ffmpeg.readFile(outName);
  const blob = new Blob([data.buffer], { type: mimeType });
  await ffmpeg.deleteFile(inputName).catch(() => {});
  await ffmpeg.deleteFile(outName).catch(() => {});

  setProgress(1);
  showResult(item, blob, `${baseName(item.name)}_edited.${outExt}`);
}

function showResult(item, blob, filename){
  resultEl.hidden = false;
  const before = item.size, after = blob.size;
  const delta = after < before ? `${Math.round((1 - after / before) * 100)}% smaller` : `${Math.round((after / before - 1) * 100)}% larger`;
  resultEl.innerHTML = `
    <p>Export ready — ${escapeHtml(filename)}</p>
    <p class="size-compare">${formatBytes(before)} → ${formatBytes(after)} (${delta})</p>
    <button class="btn btn-primary" id="downloadExportBtn" type="button">Download</button>`;
  document.getElementById('downloadExportBtn').addEventListener('click', () => downloadBlob(blob, filename));
  statusLine.textContent = 'Done.';
}

function setProgress(p){ if(progressFill) progressFill.style.width = `${Math.round(Math.max(0, Math.min(1, p)) * 100)}%`; }
