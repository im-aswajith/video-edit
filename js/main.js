// main.js — module entry point (loaded via <script type="module">).
// Owns page-level orchestration only: booting each feature module, building
// the preview <video>/<img> element when the active file changes, and the
// tab/console/engine-badge chrome. All editing logic lives in its own module.

import * as Theme from './theme.js';
import * as Animations from './animations.js';
import * as Upload from './upload.js';
import * as CropTool from './cropTool.js';
import * as TrimTool from './trimTool.js';
import * as AudioTool from './audioTool.js';
import * as FrameExtractor from './frameExtractor.js';
import * as MetadataTool from './metadataTool.js';
import * as ExportPanel from './exportPanel.js';
import * as KeyboardShortcuts from './keyboardShortcuts.js';
import { store, getActive } from './state.js';
import { formatBytes, formatTime } from './utils.js';
import { onStatus as engineOnStatus, onLog as engineOnLog } from './mediaEngine.js';

document.addEventListener('DOMContentLoaded', boot);

function boot(){
  Theme.initTheme();
  Animations.initAnimations();
  Upload.initUpload();

  CropTool.init();
  TrimTool.init();
  AudioTool.init();
  FrameExtractor.init();
  MetadataTool.init();
  ExportPanel.init();
  KeyboardShortcuts.init();

  initTabs();
  initEditorChrome();

  store.addEventListener('activechange', onActiveChange);
  store.addEventListener('edited', () => ExportPanel.refreshSummary());

  engineOnStatus(updateEngineBadge);
}

function onActiveChange(){
  const item = getActive();
  const editor = document.getElementById('editor');
  if(!item){
    if(editor) editor.hidden = true;
    return;
  }

  editor.hidden = false;
  buildStage(item);
  document.getElementById('editorFileName').textContent = item.name;
  document.getElementById('editorFileMeta').textContent = item.type === 'video'
    ? `${item.width}×${item.height} · ${formatTime(item.duration).slice(0, 8)} · ${formatBytes(item.size)}`
    : `${item.width}×${item.height} · ${formatBytes(item.size)}`;
  const stageEmpty = document.getElementById('stageEmpty');
  if(stageEmpty) stageEmpty.hidden = true;

  CropTool.onMediaReady(item);
  TrimTool.onMediaReady(item);
  AudioTool.onMediaReady(item);
  FrameExtractor.onMediaReady(item);
  MetadataTool.onMediaReady(item);
  ExportPanel.onMediaReady(item);

  editor.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function buildStage(item){
  const wrap = document.getElementById('previewMediaWrap');
  // Re-selecting the file that's already mounted (e.g. a redundant
  // activechange) should keep the existing element — recreating it would
  // reset playback position for no reason.
  if(item._mediaEl && wrap.firstElementChild === item._mediaEl) return;

  wrap.innerHTML = '';
  let el;
  if(item.type === 'video'){
    el = document.createElement('video');
    el.playsInline = true;
    el.controls = false;
    el.preload = 'auto';
    el.muted = !!item.edits.previewMuted;
  }else{
    el = document.createElement('img');
    el.alt = item.name;
  }
  el.src = item.url;
  wrap.appendChild(el);
  item._mediaEl = el;
  // A fresh element needs fresh listeners — reset the "already bound" guards
  // that cropTool/trimTool use so they re-attach to *this* element.
  item._cropListenersBound = false;
  item._trimListenersBound = false;
}

function initTabs(){
  const tabs = document.getElementById('editorTabs');
  const indicator = document.getElementById('tabIndicator');
  if(!tabs) return;
  const buttons = Array.from(tabs.querySelectorAll('.tab-btn'));

  function activate(btn){
    buttons.forEach(b => {
      b.classList.toggle('is-active', b === btn);
      b.setAttribute('aria-selected', b === btn ? 'true' : 'false');
    });
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('is-active', p.dataset.panel === btn.dataset.tab));
    positionIndicator(btn);
  }
  function positionIndicator(btn){
    if(!indicator) return;
    indicator.style.left = btn.offsetLeft + 'px';
    indicator.style.width = btn.offsetWidth + 'px';
  }
  buttons.forEach(btn => btn.addEventListener('click', () => activate(btn)));
  window.addEventListener('resize', () => {
    const active = buttons.find(b => b.classList.contains('is-active'));
    if(active) positionIndicator(active);
  });
  const initial = buttons.find(b => b.classList.contains('is-active')) || buttons[0];
  if(initial) requestAnimationFrame(() => positionIndicator(initial));
}

function initEditorChrome(){
  document.getElementById('backToLibrary')?.addEventListener('click', () => {
    document.getElementById('editor').hidden = true;
    document.getElementById('upload')?.scrollIntoView({ behavior: 'smooth' });
  });

  const logToggle = document.getElementById('logToggle');
  const logConsole = document.getElementById('logConsole');
  logToggle?.addEventListener('click', () => {
    const willShow = logConsole.hidden;
    logConsole.hidden = !willShow;
    logToggle.setAttribute('aria-expanded', String(willShow));
    logToggle.classList.toggle('is-active', willShow);
  });
  document.getElementById('logClear')?.addEventListener('click', () => {
    document.getElementById('logOutput').textContent = '';
  });

  const logOutput = document.getElementById('logOutput');
  engineOnLog((msg) => {
    if(!logOutput) return;
    logOutput.textContent += msg + '\n';
    logOutput.scrollTop = logOutput.scrollHeight;
  });
}

let idleTimer = null;
function updateEngineBadge(status){
  const badge = document.getElementById('engineStatus');
  if(!badge) return;
  clearTimeout(idleTimer);
  badge.classList.remove('is-loading', 'is-ready', 'is-busy');

  if(status === 'loading'){ badge.classList.add('is-loading'); setBadgeText(badge, 'Loading engine…'); }
  else if(status === 'ready'){ badge.classList.add('is-ready'); setBadgeText(badge, 'Engine ready'); }
  else if(status === 'error'){ setBadgeText(badge, 'Engine failed to load'); }
  else if(status && typeof status === 'object' && 'progress' in status){
    badge.classList.add('is-busy');
    setBadgeText(badge, `Processing ${Math.round(status.progress * 100)}%`);
    idleTimer = setTimeout(() => {
      badge.classList.remove('is-busy');
      badge.classList.add('is-ready');
      setBadgeText(badge, 'Engine ready');
    }, 1200);
  }
}
function setBadgeText(badge, text){
  if(badge.lastChild && badge.lastChild.nodeType === Node.TEXT_NODE){
    badge.lastChild.textContent = ' ' + text;
  }
}
