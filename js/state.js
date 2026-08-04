// state.js — single source of truth for uploaded media + their edit state.
// A minimal EventTarget is used as a pub-sub bus: 'activechange' fires when
// the selected file changes, 'edited' fires whenever any tool mutates the
// active item's edits (used by panels — like Export — that summarize state
// they don't own).

export const store = new EventTarget();

const items = new Map();
let activeId = null;
let counter = 0;

function makeId(){ return 'm' + (++counter) + Date.now().toString(36); }

export function addMedia(file, type){
  const id = makeId();
  const url = URL.createObjectURL(file);
  const item = {
    id, file, type, url,
    name: file.name, size: file.size,
    duration: 0, width: 0, height: 0, hasAudio: null,
    thumbnailUrl: null,
    _mediaEl: null, _sigMismatch: false, _probed: false,
    _sourceFps: null, _waveformPeaks: undefined, _waveformDuration: 0,
    edits: {
      crop: { x: 0, y: 0, w: 100, h: 100 },
      aspectRatio: 'free',
      outW: 0, outH: 0, lockAspect: true,
      trim: { in: 0, out: 0 },
      previewMuted: false, previewVolume: 1, removeAudioExport: false,
      metadataStripMode: 'fast',
      imageFormat: 'png', quality: 0.92,
    },
    frames: [],
    metadata: null,
  };
  items.set(id, item);
  return item;
}

export function removeMedia(id){
  const item = items.get(id);
  if(!item) return;
  try{ URL.revokeObjectURL(item.url); }catch(e){}
  (item.frames || []).forEach(f => { try{ URL.revokeObjectURL(f.url); }catch(e){} });
  if(item.thumbnailUrl && item.thumbnailUrl !== item.url){
    try{ URL.revokeObjectURL(item.thumbnailUrl); }catch(e){}
  }
  items.delete(id);
  if(activeId === id){
    activeId = null;
    store.dispatchEvent(new CustomEvent('activechange', { detail: { id: null } }));
  }
}

export function getAll(){ return Array.from(items.values()); }
export function getItem(id){ return items.get(id); }
export function getActive(){ return activeId ? items.get(activeId) : null; }

export function setActive(id){
  activeId = id;
  store.dispatchEvent(new CustomEvent('activechange', { detail: { id } }));
}

export function touch(source){
  store.dispatchEvent(new CustomEvent('edited', { detail: { id: activeId, source } }));
}
