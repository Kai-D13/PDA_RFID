// QR decoding (zxing-wasm, bundled locally) and camera scan loop.
import {
  getZXingModule,
  purgeZXingModule,
  readBarcodes,
} from "../vendor/zxing-wasm/reader/index.js";

const READ_OPTIONS = { formats: ["QRCode"], tryHarder: true, maxNumberOfSymbols: 1 };
const CROP_FRACTION = 0.6;
const MAX_CROP_OUT = 1600;
const QUALITY_SIZES = { "720": [1280, 720], "1080": [1920, 1080], "2160": [3840, 2160] };
const MEDIAN_WINDOW = 30;

// Resolved local URL of the wasm binary (never a CDN).
export function wasmUrl() {
  return new URL("../vendor/zxing-wasm/reader/zxing_reader.wasm", import.meta.url).href;
}

let initPromise = null;
let ready = false;
let instantiations = 0;

export function decoderInfo() {
  return { ready, instantiations };
}

// Loads the wasm eagerly. Resolves to { ms } (load time). Memoized; a failure
// clears the memo so a later call can retry with our overrides re-applied.
export function decoderSupported() {
  return typeof WebAssembly === "object";
}

// Capture constraints for a quality key; unknown keys map to 1080.
export function videoConstraints(quality) {
  const sz = Object.prototype.hasOwnProperty.call(QUALITY_SIZES, quality) ? QUALITY_SIZES[quality] : QUALITY_SIZES["1080"];
  return { facingMode: { ideal: "environment" }, width: { ideal: sz[0] }, height: { ideal: sz[1] } };
}

export function initDecoder(options = {}) {
  if (initPromise) return initPromise;
  if (!decoderSupported()) {
    const err = new Error("WebAssembly is not available");
    err.name = "DecoderUnsupported";
    return Promise.reject(err);
  }
  const overrides = options.wasmBinary
    ? { wasmBinary: options.wasmBinary }
    : {
        locateFile: (path, prefix) => (path.endsWith(".wasm") ? wasmUrl() : prefix + path),
      };
  const t0 = performance.now();
  instantiations++;
  initPromise = (async () => {
    try {
      await getZXingModule(overrides);
      ready = true;
      return { ms: performance.now() - t0 };
    } catch (e) {
      ready = false;
      initPromise = null;
      // Purge also resets overrides to the CDN default; the next init passes ours again.
      try { purgeZXingModule(); } catch (e2) { /* ignore */ }
      throw e;
    }
  })();
  return initPromise;
}

// input: Blob or ImageData-like. Returns { text, ms } or null.
export async function decode(input) {
  await initDecoder(); // guarantees our overrides are in place before any read
  const t0 = performance.now();
  const results = await readBarcodes(input, READ_OPTIONS);
  const ms = performance.now() - t0;
  const first = results && results.find((r) => r && r.text);
  if (!first) return null;
  const p = first.position;
  const sizePx = p && p.topLeft && p.topRight
    ? Math.round(Math.hypot(p.topRight.x - p.topLeft.x, p.topRight.y - p.topLeft.y))
    : 0;
  return { text: first.text, ms, sizePx };
}

// Centered square crop: fraction of the shorter side, output never upscaled.
export function cropRect(videoWidth, videoHeight, { fraction = CROP_FRACTION, maxOut = MAX_CROP_OUT } = {}) {
  if (!(videoWidth > 0) || !(videoHeight > 0)) return null;
  const side = Math.floor(Math.min(videoWidth, videoHeight) * fraction + 1e-9);
  if (side < 1) return null;
  return {
    sx: Math.floor((videoWidth - side) / 2),
    sy: Math.floor((videoHeight - side) / 2),
    side,
    out: Math.min(side, maxOut),
  };
}

export function median(arr) {
  if (!arr || arr.length === 0) return null;
  const s = arr.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// accept(text) records "last seen" on every call; true only when the text was
// never seen or was last seen at least windowMs ago.
export function createDeduper({ windowMs = 2000, now = () => Date.now() } = {}) {
  const lastSeen = new Map();
  return {
    accept(text) {
      const t = now();
      const prev = lastSeen.get(text);
      lastSeen.set(text, t);
      return prev === undefined || t - prev >= windowMs;
    },
  };
}

// Returns a promise of { stop, openedMs }; the promise also carries .stop()
// so a caller can cancel while getUserMedia is still pending.
export function startCamera(args, deps = {}) {
  const { video, quality, onCode, onError, onStats, onFrameError, onEnded, onFirstFrame } = args;
  const now = deps.now || (() => performance.now());
  const decodeFn = deps.decode || decode;
  const getUserMedia =
    deps.getUserMedia || ((c) => navigator.mediaDevices.getUserMedia(c));
  const createCanvas = deps.createCanvas || (() => document.createElement("canvas"));

  let stopped = false;
  let stream = null;
  let openedMs = 0;
  let track = null;
  let zoom = null;
  const deduper = createDeduper();
  let canvas = null;
  let capCanvas = null;
  let g = null;
  let frames = 0;
  let frameErrors = 0;
  let firstDone = false;
  const times = [];

  function stop() {
    stopped = true;
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
    try { video.srcObject = null; } catch (e) { /* ignore */ }
  }

  function nextFrame(cb) {
    if (typeof video.requestVideoFrameCallback === "function") {
      video.requestVideoFrameCallback(() => cb());
    } else {
      requestAnimationFrame(() => cb());
    }
  }

  async function tick() {
    if (stopped) return;
    try {
      const crop = video.readyState >= 2 ? cropRect(video.videoWidth, video.videoHeight) : null;
      if (crop) {
        if (!canvas) {
          canvas = createCanvas();
          g = canvas.getContext("2d", { willReadFrequently: true });
        }
        if (canvas.width !== crop.out) canvas.width = crop.out;
        if (canvas.height !== crop.out) canvas.height = crop.out;
        g.drawImage(video, crop.sx, crop.sy, crop.side, crop.side, 0, 0, crop.out, crop.out);
        const img = g.getImageData(0, 0, crop.out, crop.out);
        const t0 = now();
        const r = await decodeFn(img); // never two decodes at once
        const dt = now() - t0;
        if (stopped) return;
        frames++;
        times.push(dt);
        if (times.length > MEDIAN_WINDOW) times.shift();
        if (!firstDone) {
          firstDone = true;
          if (onFirstFrame) onFirstFrame();
        }
        if (onStats) onStats({ frames, lastMs: dt, medianMs: median(times), width: video.videoWidth, height: video.videoHeight, cropSide: crop.side });
        if (r && deduper.accept(r.text) && onCode) onCode({ text: r.text, ms: r.ms, sizePx: r.sizePx });
      }
    } catch (e) {
      if (stopped) return;
      frameErrors++;
      if (onFrameError) onFrameError(e, frameErrors);
    }
    if (!stopped) nextFrame(tick);
  }

  async function setZoom(value) {
    if (!zoom || !track) return null;
    const v = Math.min(zoom.max, Math.max(zoom.min, value));
    await track.applyConstraints({ advanced: [{ zoom: v }] });
    zoom.current = v;
    return v;
  }

  // PNG of the exact crop region the decoder sees, drawn on its own canvas.
  async function captureCrop() {
    if (stopped) return null;
    const crop = video.readyState >= 2 ? cropRect(video.videoWidth, video.videoHeight) : null;
    if (!crop) return null;
    if (!capCanvas) capCanvas = createCanvas();
    capCanvas.width = crop.out;
    capCanvas.height = crop.out;
    const cg = capCanvas.getContext("2d");
    cg.drawImage(video, crop.sx, crop.sy, crop.side, crop.side, 0, 0, crop.out, crop.out);
    const blob = await new Promise((resolve) => capCanvas.toBlob(resolve, "image/png"));
    if (!blob) return null;
    return { blob, width: crop.out, height: crop.out };
  }

  function info() {
    const crop = cropRect(video.videoWidth, video.videoHeight);
    let settings = null;
    try {
      settings = track && track.getSettings ? Object.assign({}, track.getSettings()) : null;
    } catch (e) { settings = null; }
    return {
      width: video.videoWidth,
      height: video.videoHeight,
      cropSide: crop ? crop.side : null,
      quality: Object.prototype.hasOwnProperty.call(QUALITY_SIZES, quality) ? quality : "1080",
      zoom: zoom ? zoom.current : null,
      settings,
      label: track && track.label ? track.label : null,
    };
  }

  function result() {
    return { stop, openedMs, zoom, setZoom, captureCrop, info };
  }

  async function run() {
    const t0 = now();
    try {
      stream = await getUserMedia({
        audio: false,
        video: videoConstraints(quality),
      });
      openedMs = now() - t0;
      if (stopped) { // stop() was called while pending
        stop();
        return result();
      }
      track = (stream.getVideoTracks ? stream.getVideoTracks() : stream.getTracks())[0] || null;
      try {
        const caps = track && track.getCapabilities ? track.getCapabilities() : null;
        if (caps && caps.zoom && typeof caps.zoom.min === "number" && typeof caps.zoom.max === "number") {
          let cur = caps.zoom.min;
          try {
            const st = track.getSettings ? track.getSettings() : null;
            if (st && typeof st.zoom === "number") cur = st.zoom;
          } catch (e2) { /* ignore */ }
          zoom = { min: caps.zoom.min, max: caps.zoom.max, current: cur };
        }
      } catch (e) { zoom = null; }
      stream.getTracks().forEach((t) => {
        if (t.addEventListener) {
          t.addEventListener("ended", () => {
            if (stopped) return;
            stop();
            if (onEnded) onEnded();
          });
        }
      });
      video.srcObject = stream;
      video.muted = true;
      video.setAttribute("playsinline", "");
      await video.play();
      if (stopped) return result();
      nextFrame(tick);
    } catch (e) {
      const wasStopped = stopped;
      stop();
      if (!wasStopped && onError) onError(e);
    }
    return result();
  }

  const p = run();
  p.stop = stop;
  return p;
}
