# FrameForge

A local-first video & photo editing studio that runs entirely as static
files — no backend, no build step, no upload. Crop, trim, extract frames,
mute/remove audio, and sanitize metadata, all inside the browser tab.

Video processing is powered by a real WebAssembly build of **FFmpeg**
(`@ffmpeg/ffmpeg`), not a mock. Image editing uses plain `<canvas>`.

---

## Running it

Because the app uses ES modules (`<script type="module">`) and loads the
FFmpeg engine from a CDN, browsers will **not** run it correctly if you just
double-click `index.html` (the `file://` protocol blocks module imports and
some fetches). Serve the folder over HTTP instead — any of these work:

```bash
# Python (already installed almost everywhere)
python3 -m http.server 8000

# Node
npx serve .

# PHP
php -S localhost:8000
```

Then open `http://localhost:8000`. That's it — no `npm install`, no build.

To deploy, upload the folder as-is to GitHub Pages, Netlify, Vercel,
Cloudflare Pages, or any static host. No special server configuration is
required (see **Why it works without special headers**, below).

---

## What it does

| Tab | What it's actually doing |
|---|---|
| **Crop & Resize** | 8-point drag handles + a dimmed mask + rule-of-thirds grid over the real preview; ratio presets (1:1, 16:9, 9:16, 4:3, 3:2) or free-form; synced slider/number fields; a live canvas preview of the exact cropped result; independent output width/height with an aspect-lock toggle. |
| **Trim** | A timeline with a **real waveform**, decoded client-side via the Web Audio API (not a placeholder image). Drag in/out handles, click-to-scrub, a zoom slider for frame-level precision on long clips, and a loop-preview button. |
| **Frames** | Extracts frames via FFmpeg's `fps` filter — a real decode, not an approximate canvas-seek loop — either at a fixed interval or every native frame. Results land in a gallery with per-frame download, multi-select, and a "download all" ZIP (via JSZip). Extraction respects your current crop and trim range. |
| **Audio** | Instant mute/volume for preview, plus a "remove audio track" toggle that actually drops the stream (`-an`) on export. |
| **Metadata** | Images are read with `exifr` (EXIF/GPS/IPTC); video is probed with a real FFmpeg analysis pass. GPS/location fields are flagged. Two clean modes: **fast** (strip container metadata, remux — no re-encode) and **deep** (strip metadata *and* re-encode with bit-exact flags, for the strongest guarantee). |
| **Export** | Applies everything above in one pass. Images re-encode via canvas (PNG/JPEG/WEBP with a quality slider). Video re-encodes via `libx264`/`aac`, or takes a fast metadata-only remux path when no other edit needs a re-encode. Shows a live progress bar, a before/after file-size comparison, and a download button. |

**Keyboard shortcuts** (while a file is open): `Space` play/pause, `I` / `O`
set in/out at the playhead, `M` mute, `←` `→` step a frame (`Shift` for 1s).

**Bonus touches:** a magic-byte signature check that flags files whose
content doesn't match their extension (advisory only — it never blocks a
file), a live processing-log console showing FFmpeg's actual output, an
engine-status badge, and four accent-colour themes cycled from the nav dot.

---

## Architecture

```
index.html            structure only
css/style.css          the whole design system + every component style
js/
  state.js             central store: media items + their edit state (EventTarget pub-sub)
  utils.js              formatting, toasts, debounce/throttle, file-signature sniff
  theme.js               accent-theme cycling (localStorage)
  animations.js           GSAP hero/scroll choreography (fails gracefully without GSAP)
  upload.js                dropzone, validation, thumbnailing, the media library list
  mediaEngine.js            lazy FFmpeg.wasm loader + log/progress event bus
  cropTool.js                drag handles, sliders, live crop preview
  trimTool.js                 waveform, drag handles, zoom, playback sync
  audioTool.js                  mute/volume/remove-audio
  metadataTool.js                 EXIF read (images) + FFmpeg probe (video)
  frameExtractor.js                frame export + gallery + ZIP
  exportPanel.js                    assembles everything into the final FFmpeg/canvas call
  keyboardShortcuts.js               editor hotkeys
  main.js                             boots every module, owns tabs/stage/log console
```

Each tool module owns its own DOM and exports two functions: `init()` (bind
static listeners, once) and `onMediaReady(item)` (reset itself for a newly
selected file). `main.js` is the only place that orchestrates the order
those get called in, so there's no hidden dependency on event-registration
order.

## Why it works without special headers

FFmpeg.wasm ships in two builds: a multi-threaded core (fast, but requires
`Cross-Origin-Opener-Policy`/`Cross-Origin-Embedder-Policy` response headers
for `SharedArrayBuffer`) and a single-threaded core (slower, but needs
nothing special). This project intentionally uses the **single-threaded**
core so it runs unmodified on any static host's default configuration. If
you control your server/CDN and want to switch to the faster multi-threaded
core, swap the CDN URLs in `js/mediaEngine.js` to `@ffmpeg/core-mt` and add
the two COOP/COEP headers.

## Security & privacy notes

Nothing is uploaded anywhere — every operation runs in the browser tab, and
the FFmpeg engine itself is WebAssembly running locally, not a remote API.

On the metadata-sanitizing claim specifically: every export is *re-encoded*
from decoded pixels/audio (or, in the metadata-only fast path, remuxed with
`-map_metadata -1`), so the output cannot carry forward arbitrary bytes from
the original file. That's a real, meaningful reduction in risk — but as with
any tool that has to *decode* a file to preview or edit it, that decoding is
still done by the browser's own media pipeline. This tool minimizes what
survives into the output file; it isn't a formal guarantee against every
conceivable exploit in a browser's media decoder.

## Libraries used

- [FFmpeg (WebAssembly)](https://ffmpegwasm.netlify.app/) — LGPL — the real encoding/decoding engine
- [GSAP](https://gsap.com/) + ScrollTrigger + SplitText — free for this kind of use since April 2025
- [exifr](https://github.com/MikeKovarik/exifr) — image metadata parsing
- [JSZip](https://stuk.github.io/jszip/) — bundling frame downloads

## Browser support

Built on Pointer Events, the Web Audio API, `<canvas>`, ES modules, and
WebAssembly — current Chrome, Edge, Firefox, and Safari all support what's
used here. Very old browsers aren't a target.

## Ideas for extending it

- A true stream-copy trim path (no re-encode) when crop/resize aren't touched
- IndexedDB-backed session persistence, so a reload doesn't lose your library
- Multi-track waveform for stereo sources
- Batch export across the whole library in one pass
