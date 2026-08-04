// mediaEngine.js — thin wrapper around a real FFmpeg WebAssembly build.
//
// Deliberately lazy: importing this module costs almost nothing. The actual
// ~30MB core + wasm binary is only fetched the first time getFFmpeg() is
// called (i.e. the first time the person opens Export, Frames, or scans a
// video's metadata). The single-threaded core is used on purpose — it needs
// no COOP/COEP response headers, so this site works unmodified on GitHub
// Pages, Netlify's defaults, or literally `python3 -m http.server`.

const FFMPEG_MODULE_URL = 'https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.15/dist/esm/index.js';
const UTIL_MODULE_URL = 'https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.2/dist/esm/index.js';
const CORE_BASE = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm';

let ffmpegInstance = null;
let loadingPromise = null;
const logListeners = new Set();
const statusListeners = new Set();

export function onLog(cb){ logListeners.add(cb); return () => logListeners.delete(cb); }
export function onStatus(cb){ statusListeners.add(cb); return () => statusListeners.delete(cb); }
function emitLog(message){ logListeners.forEach(cb => { try{ cb(message); }catch(e){ /* listener error, ignore */ } }); }
function emitStatus(status){ statusListeners.forEach(cb => { try{ cb(status); }catch(e){ /* listener error, ignore */ } }); }

export function isReady(){ return !!(ffmpegInstance && ffmpegInstance.loaded); }

export async function getFFmpeg(){
  if(ffmpegInstance && ffmpegInstance.loaded) return ffmpegInstance;
  if(loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    emitStatus('loading');
    let FFmpeg, toBlobURL;
    try{
      [{ FFmpeg }, { toBlobURL }] = await Promise.all([
        import(FFMPEG_MODULE_URL),
        import(UTIL_MODULE_URL),
      ]);
    }catch(err){
      emitStatus('error');
      loadingPromise = null;
      throw new Error('Could not load the FFmpeg module from the CDN. Check your internet connection.');
    }

    const ffmpeg = new FFmpeg();
    ffmpeg.on('log', ({ message }) => emitLog(message));
    ffmpeg.on('progress', ({ progress }) => emitStatus({ progress: isFinite(progress) ? progress : 0 }));

    try{
      const coreURL = await toBlobURL(`${CORE_BASE}/ffmpeg-core.js`, 'text/javascript');
      const wasmURL = await toBlobURL(`${CORE_BASE}/ffmpeg-core.wasm`, 'application/wasm');
      await ffmpeg.load({ coreURL, wasmURL });
    }catch(err){
      emitStatus('error');
      loadingPromise = null;
      throw new Error('Could not load the processing engine. Check your internet connection and try again.');
    }

    ffmpegInstance = ffmpeg;
    emitStatus('ready');
    return ffmpeg;
  })();

  return loadingPromise;
}

export async function fetchFileUtil(fileOrBlob){
  const { fetchFile } = await import(UTIL_MODULE_URL);
  return fetchFile(fileOrBlob);
}

export async function writeInputFile(ffmpeg, file, name){
  const data = await fetchFileUtil(file);
  await ffmpeg.writeFile(name, data);
}
