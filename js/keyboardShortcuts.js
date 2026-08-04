// keyboardShortcuts.js — editor-only hotkeys. Mutates state directly, then
// dispatches small DOM events so trimTool/audioTool (which own the visible
// controls) can refresh themselves without this module needing to import
// their internals.

import { getActive, touch } from './state.js';

export function init(){
  document.addEventListener('keydown', (e) => {
    const editor = document.getElementById('editor');
    if(!editor || editor.hidden) return;
    const tag = (e.target.tagName || '').toLowerCase();
    if(tag === 'input' || tag === 'textarea') return;

    const item = getActive();
    if(!item || item.type !== 'video' || !item._mediaEl) return;

    switch(e.code){
      case 'Space':
        e.preventDefault();
        if(item._mediaEl.paused) item._mediaEl.play(); else item._mediaEl.pause();
        break;
      case 'KeyI':
        item.edits.trim.in = Math.min(item._mediaEl.currentTime, item.edits.trim.out - 0.05);
        document.dispatchEvent(new CustomEvent('ff:trimchanged'));
        touch('trim');
        break;
      case 'KeyO':
        item.edits.trim.out = Math.max(item._mediaEl.currentTime, item.edits.trim.in + 0.05);
        document.dispatchEvent(new CustomEvent('ff:trimchanged'));
        touch('trim');
        break;
      case 'KeyM':
        item.edits.previewMuted = !item.edits.previewMuted;
        item._mediaEl.muted = item.edits.previewMuted;
        document.dispatchEvent(new CustomEvent('ff:mutechanged'));
        touch('audio');
        break;
      case 'ArrowLeft':
        e.preventDefault();
        item._mediaEl.currentTime = Math.max(0, item._mediaEl.currentTime - (e.shiftKey ? 1 : 1 / 30));
        break;
      case 'ArrowRight':
        e.preventDefault();
        item._mediaEl.currentTime = Math.min(item.duration, item._mediaEl.currentTime + (e.shiftKey ? 1 : 1 / 30));
        break;
      default:
        return;
    }
  });
}
