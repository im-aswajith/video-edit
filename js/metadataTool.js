// metadataTool.js — shows what's actually embedded in a file before it gets
// scrubbed. Images are read with exifr (a well-tested parser covering EXIF/
// GPS/IPTC/XMP); video is probed with a real FFmpeg `-i` analysis pass,
// parsing the same info FFmpeg prints to its own log. Stripping itself
// happens at export time (canvas re-encode for images, -map_metadata -1 /
// full re-encode for video) — this module's job is just to show and choose.

import { getActive } from './state.js';
import { getFFmpeg, writeInputFile, onLog } from './mediaEngine.js';
import { formatBytes, guessExtension, escapeHtml, toast } from './utils.js';

const EXIFR_URL = 'https://cdn.jsdelivr.net/npm/exifr@7.1.3/dist/full.esm.mjs';

let tableEl, scanBtn, stripModeWrap;

export function init(){
  tableEl = document.getElementById('metadataTable');
  scanBtn = document.getElementById('scanMetadataBtn');
  stripModeWrap = document.getElementById('stripModeWrap');

  scanBtn?.addEventListener('click', runScan);
  document.querySelectorAll('input[name="stripMode"]').forEach(r => {
    r.addEventListener('change', () => {
      const item = getActive(); if(!item) return;
      item.edits.metadataStripMode = r.value;
    });
  });
}

export function onMediaReady(item){
  tableEl.innerHTML = item.metadata
    ? renderRows(item.metadata.rows)
    : `<div class="meta-empty">Not scanned yet — click "Scan metadata" to inspect this file.</div>`;
  stripModeWrap.hidden = false;
  const radio = document.querySelector(`input[name="stripMode"][value="${item.edits.metadataStripMode}"]`);
  if(radio) radio.checked = true;
}

async function runScan(){
  const item = getActive(); if(!item) return;
  scanBtn.disabled = true;
  const originalLabel = scanBtn.textContent;
  scanBtn.textContent = 'Scanning…';
  try{
    if(item.type === 'image') await scanImage(item);
    else await probeVideoInfo(item, true);
    tableEl.innerHTML = renderRows(item.metadata.rows);
  }catch(err){
    console.error(err);
    toast('Could not read metadata for this file.', 'error');
  }finally{
    scanBtn.disabled = false;
    scanBtn.textContent = originalLabel;
  }
}

async function scanImage(item){
  let parsed = null;
  try{
    const exifr = await import(EXIFR_URL);
    parsed = await exifr.parse(item.file, true);
  }catch(e){ /* no EXIF, or an unreadable/corrupt segment — treat as none found */ }

  const rows = [
    { key: 'Dimensions', val: `${item.width}×${item.height}` },
    { key: 'File size', val: formatBytes(item.size) },
  ];
  if(parsed){
    if(parsed.Make || parsed.Model) rows.push({ key: 'Camera', val: [parsed.Make, parsed.Model].filter(Boolean).join(' ') });
    if(parsed.Software) rows.push({ key: 'Software', val: String(parsed.Software) });
    if(parsed.DateTimeOriginal) rows.push({ key: 'Date taken', val: String(parsed.DateTimeOriginal) });
    if(typeof parsed.latitude === 'number' && typeof parsed.longitude === 'number'){
      rows.push({ key: 'GPS location', val: `${parsed.latitude.toFixed(5)}, ${parsed.longitude.toFixed(5)}`, flag: true });
    }
    if(parsed.ImageDescription) rows.push({ key: 'Description', val: String(parsed.ImageDescription) });
  }
  if(rows.length <= 2) rows.push({ key: 'EXIF data', val: 'None found' });
  item.metadata = { rows, hasSensitive: rows.some(r => r.flag) };
}

export async function probeVideoInfo(item, force = false){
  if(item._probed && !force) return;
  const ffmpeg = await getFFmpeg();
  const ext = guessExtension(item.file);
  const inputName = `probe_${item.id}.${ext}`;
  await writeInputFile(ffmpeg, item.file, inputName);

  const logLines = [];
  const unsub = onLog((msg) => logLines.push(msg));
  try{
    // Running ffmpeg with an input and no output is expected to "fail" —
    // it still prints the full stream/metadata analysis before erroring,
    // which is exactly the info we want, without needing a separate probe binary.
    await ffmpeg.exec(['-i', inputName]);
  }catch(e){ /* expected — no output file was requested */ }
  unsub();
  await ffmpeg.deleteFile(inputName).catch(() => {});

  const fullLog = logLines.join('\n');
  const fpsMatch = fullLog.match(/(\d+(?:\.\d+)?)\s*fps/);
  if(fpsMatch) item._sourceFps = parseFloat(fpsMatch[1]);

  const rows = [{ key: 'Dimensions', val: `${item.width}×${item.height}` }];
  const durMatch = fullLog.match(/Duration:\s*([^,]+)/);
  rows.push({ key: 'Duration', val: durMatch ? durMatch[1].trim() : '—' });
  if(item._sourceFps) rows.push({ key: 'Frame rate', val: `${item._sourceFps} fps` });
  const vCodec = fullLog.match(/Video:\s*([a-zA-Z0-9_]+)/);
  if(vCodec) rows.push({ key: 'Video codec', val: vCodec[1] });
  const aCodec = fullLog.match(/Audio:\s*([a-zA-Z0-9_]+)/);
  if(aCodec) rows.push({ key: 'Audio codec', val: aCodec[1] });
  const bitrateMatch = fullLog.match(/bitrate:\s*([^\n]+)/);
  if(bitrateMatch) rows.push({ key: 'Bitrate', val: bitrateMatch[1].trim() });
  rows.push({ key: 'File size', val: formatBytes(item.size) });

  const tagMatches = [...fullLog.matchAll(/^ {4,6}([a-zA-Z0-9_-]+)\s*:\s*(.+)$/gm)];
  const seen = new Set();
  let hasSensitive = false;
  tagMatches.forEach(([, k, v]) => {
    const key = k.trim(), val = v.trim();
    const dedupeKey = key + '::' + val;
    if(seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    const flag = /gps|location|latitude|longitude/i.test(key);
    if(flag) hasSensitive = true;
    rows.push({ key: `Tag: ${key}`, val, flag });
  });

  item.metadata = { rows, hasSensitive };
  item._probed = true;
}

function renderRows(rows){
  if(!rows || !rows.length) return `<div class="meta-empty">No metadata found.</div>`;
  return rows.map(r => `
    <div class="meta-row">
      <span class="meta-key">${escapeHtml(r.key)}</span>
      <span class="meta-val${r.flag ? ' meta-flag' : ''}">${escapeHtml(r.val)}${r.flag ? ' ⚠' : ''}</span>
    </div>`).join('');
}
