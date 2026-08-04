// animations.js — all decorative motion for the marketing page. Everything
// here is additive: if GSAP fails to load from the CDN for any reason, the
// page still works, just without the entrance/scroll choreography.

export function initAnimations(){
  const gsap = window.gsap;
  if(!gsap){
    document.querySelectorAll('[data-reveal]').forEach(el => { el.style.opacity = 1; el.style.transform = 'none'; });
  }else{
    if(window.ScrollTrigger) gsap.registerPlugin(window.ScrollTrigger);
    if(window.SplitText) gsap.registerPlugin(window.SplitText);
    heroEntrance(gsap);
    scrollReveals(gsap);
    navScrollState(gsap);
  }
  populateDemoViewfinder();

  document.getElementById('scrollCue')?.addEventListener('click', () => {
    document.getElementById('features')?.scrollIntoView({ behavior: 'smooth' });
  });
}

function heroEntrance(gsap){
  const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
  const titleEl = document.getElementById('heroTitle');

  try{
    if(titleEl && window.SplitText){
      const split = new window.SplitText(titleEl, { type: 'chars', charsClass: 'char' });
      tl.from(split.chars, { opacity: 0, yPercent: 120, rotate: 6, stagger: 0.018, duration: 0.85 }, 0.1);
    }else if(titleEl){
      tl.from(titleEl, { opacity: 0, y: 30, duration: 0.8 }, 0.1);
    }
  }catch(e){
    if(titleEl) tl.from(titleEl, { opacity: 0, y: 30, duration: 0.8 }, 0.1);
  }

  tl.to('.hero-copy [data-reveal]', { opacity: 1, y: 0, duration: 0.8, stagger: 0.12 }, 0.45);
  tl.from('.hero-frame', { opacity: 0, scale: 0.92, duration: 1 }, 0.3);
}

function scrollReveals(gsap){
  const ScrollTrigger = window.ScrollTrigger;
  if(!ScrollTrigger){
    document.querySelectorAll('[data-reveal]').forEach(el => { el.style.opacity = 1; el.style.transform = 'none'; });
    return;
  }

  document.querySelectorAll('.feature-grid, .how-steps').forEach(container => {
    const kids = container.querySelectorAll('[data-reveal]');
    if(!kids.length) return;
    gsap.to(kids, {
      opacity: 1, y: 0, duration: 0.7, ease: 'power3.out', stagger: 0.08,
      scrollTrigger: { trigger: container, start: 'top 85%', once: true },
    });
  });

  document.querySelectorAll('[data-reveal]').forEach(el => {
    if(el.closest('.hero-copy') || el.closest('.feature-grid') || el.closest('.how-steps')) return;
    gsap.to(el, {
      opacity: 1, y: 0, duration: 0.75, ease: 'power3.out',
      scrollTrigger: { trigger: el, start: 'top 88%', once: true },
    });
  });
}

function navScrollState(gsap){
  const ScrollTrigger = window.ScrollTrigger;
  if(!ScrollTrigger) return;
  ScrollTrigger.create({
    start: 'top -80', end: 999999,
    toggleClass: { targets: '.site-nav', className: 'is-scrolled' },
  });
}

// Purely decorative hero flourishes: a fake waveform and a ticking timecode.
function populateDemoViewfinder(){
  const waveHost = document.getElementById('demoWave');
  if(waveHost){
    const barCount = 28;
    for(let i = 0; i < barCount; i++){
      const bar = document.createElement('span');
      bar.className = 'wave-bar';
      bar.style.animationDelay = `${(i * 0.05).toFixed(2)}s`;
      bar.style.height = `${20 + Math.round(Math.sin(i * 0.7) * 40 + 40)}%`;
      waveHost.appendChild(bar);
    }
  }

  const tcEl = document.getElementById('demoTimecode');
  if(tcEl){
    const fps = 30;
    let frame = 0;
    setInterval(() => {
      frame++;
      const f = frame % fps;
      const totalSeconds = Math.floor(frame / fps);
      const s = totalSeconds % 60;
      const m = Math.floor(totalSeconds / 60) % 60;
      const h = Math.floor(totalSeconds / 3600);
      const pad = n => String(n).padStart(2, '0');
      tcEl.textContent = `${pad(h)}:${pad(m)}:${pad(s)}:${pad(f)}`;
    }, 1000 / fps);
  }
}
