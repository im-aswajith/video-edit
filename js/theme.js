// theme.js — cycles the accent colour pair via the nav's dot button.
// Persisted in localStorage since this is a real deployed site (not a
// sandboxed artifact), where localStorage is the normal, expected tool.

const ACCENTS = ['cine', 'crimson', 'violet', 'mono'];
const STORAGE_KEY = 'frameforge_accent';

export function initTheme(){
  try{
    const saved = localStorage.getItem(STORAGE_KEY);
    if(saved && ACCENTS.includes(saved) && saved !== 'cine'){
      document.documentElement.setAttribute('data-accent', saved);
    }
  }catch(e){ /* localStorage unavailable (e.g. private mode) — fine, just skip persistence */ }

  const btn = document.getElementById('accentToggle');
  if(!btn) return;
  btn.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-accent') || 'cine';
    const next = ACCENTS[(ACCENTS.indexOf(current) + 1) % ACCENTS.length];
    if(next === 'cine') document.documentElement.removeAttribute('data-accent');
    else document.documentElement.setAttribute('data-accent', next);
    try{ localStorage.setItem(STORAGE_KEY, next); }catch(e){ /* ignore */ }
  });
}
