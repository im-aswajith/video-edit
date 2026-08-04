// utils.js — small, dependency-free helpers shared across the app.

export function formatBytes(bytes){
  if(!bytes || bytes <= 0) return '0 B';
  const units = ['B','KB','MB','GB','TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, i);
  return `${val.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatTime(totalSeconds){
  if(!isFinite(totalSeconds) || totalSeconds < 0) totalSeconds = 0;
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = Math.floor(totalSeconds % 60);
  const ms = Math.floor((totalSeconds - Math.floor(totalSeconds)) * 1000);
  const pad = (n, len = 2) => String(Math.floor(n)).padStart(len, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(ms, 3)}`;
}

export function parseTimeToSeconds(str){
  if(typeof str !== 'string') return 0;
  const parts = str.trim().split(':').map(p => p.trim());
  let seconds = 0;
  if(parts.length === 3) seconds = (+parts[0] || 0) * 3600 + (+parts[1] || 0) * 60 + (parseFloat(parts[2]) || 0);
  else if(parts.length === 2) seconds = (+parts[0] || 0) * 60 + (parseFloat(parts[1]) || 0);
  else seconds = parseFloat(parts[0]) || 0;
  return isFinite(seconds) && seconds >= 0 ? seconds : 0;
}

export function clamp(value, min, max){
  return Math.max(min, Math.min(max, value));
}

export function evenize(n){
  n = Math.round(n);
  if(n % 2 !== 0) n -= 1;
  return Math.max(2, n);
}

export function debounce(fn, wait = 150){
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), wait); };
}

export function throttleRAF(fn){
  let ticking = false;
  let lastArgs = null;
  return (...args) => {
    lastArgs = args;
    if(!ticking){
      ticking = true;
      requestAnimationFrame(() => { fn(...lastArgs); ticking = false; });
    }
  };
}

let toastHost = null;
export function toast(message, type = 'info', duration = 4200){
  if(!toastHost) toastHost = document.getElementById('toastStack');
  if(!toastHost) return;
  const el = document.createElement('div');
  el.className = `toast${type === 'error' ? ' is-error' : type === 'success' ? ' is-success' : ''}`;
  el.textContent = message;
  toastHost.appendChild(el);
  setTimeout(() => {
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 320);
  }, duration);
}

export function downloadBlob(blob, filename){
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function escapeHtml(str){
  const div = document.createElement('div');
  div.textContent = str == null ? '' : String(str);
  return div.innerHTML;
}

export function baseName(name){
  return (name || 'media').replace(/\.[^.]+$/, '').replace(/[^a-z0-9_-]+/gi, '_');
}

const EXT_BY_MIME = {
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov',
  'video/x-matroska': 'mkv', 'video/x-msvideo': 'avi', 'video/ogg': 'ogv',
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp',
  'image/gif': 'gif', 'image/bmp': 'bmp', 'image/avif': 'avif',
};
export function guessExtension(file){
  const nameExt = (file.name.split('.').pop() || '').toLowerCase();
  if(nameExt && nameExt.length <= 4 && /^[a-z0-9]+$/.test(nameExt)) return nameExt;
  return EXT_BY_MIME[file.type] || (file.type.startsWith('video/') ? 'mp4' : 'png');
}

// Lightweight, advisory-only magic-byte check. Never blocks a file — only
// flags a mismatch between the declared type and the file's actual header,
// which can indicate a mislabeled or disguised file.
export async function sniffSignature(file){
  try{
    const buf = await file.slice(0, 16).arrayBuffer();
    const b = new Uint8Array(buf);
    if(b[0]===0x89 && b[1]===0x50 && b[2]===0x4E && b[3]===0x47) return 'PNG';
    if(b[0]===0xFF && b[1]===0xD8 && b[2]===0xFF) return 'JPEG';
    if(b[0]===0x47 && b[1]===0x49 && b[2]===0x46) return 'GIF';
    if(b[0]===0x52 && b[1]===0x49 && b[2]===0x46 && b[3]===0x46) return 'RIFF (WEBP/AVI)';
    if(b[0]===0x1A && b[1]===0x45 && b[2]===0xDF && b[3]===0xA3) return 'WEBM/MKV';
    const ftyp = String.fromCharCode(b[4]||0, b[5]||0, b[6]||0, b[7]||0);
    if(ftyp === 'ftyp') return 'MP4/MOV';
  }catch(e){ /* ignore — advisory only */ }
  return null;
}
