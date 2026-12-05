import { test } from "node:test";
import assert from "node:assert/strict";
import { startCamera, median, videoConstraints } from "../js/scanner.js";

function rig(opts = {}) {
  const queue = [];
  const state = { t: 0 };
  const tracks = [0, 1].map((i) => {
    const tr = { stopped: false, handlers: {}, stop() { tr.stopped = true; },
      applied: [], label: "Fake cam", getSettings: () => ({ width: 1920, height: 1080 }),
      getCapabilities: i === 0 && opts.caps ? () => opts.caps : undefined,
      applyConstraints: (c) => { tr.applied.push(c); return opts.applyFail ? Promise.reject(opts.applyFail) : Promise.resolve(); },
      addEventListener(n, f) { tr.handlers[n] = f; } };
    return tr;
  });
  const stream = { getTracks: () => tracks, getVideoTracks: () => tracks };
  const video = {
    videoWidth: 640, videoHeight: 480, readyState: 4, srcObject: null, muted: false,
    setAttribute() {},
    play: opts.play || (async () => {}),
    requestVideoFrameCallback(cb) { queue.push(cb); return queue.length; },
  };
  const draws = [];
  const canvases = [];
  const createCanvas = () => canvases.push(1) && ({
    width: 0, height: 0,
    toBlob: (cb, type) => cb({ fakeBlob: true, type }),
    getContext: () => ({
      drawImage: (...a) => draws.push(a),
      getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    }),
  });
  let gumResolve;
  const gumCalls = [];
  const getUserMedia = (c) => {
    gumCalls.push(c);
    if (opts.manualGum) return new Promise((r) => { gumResolve = () => r(stream); });
    state.t += opts.gumMs || 0;
    return Promise.resolve(stream);
  };
  const decodeImpl = opts.decode || (async () => null);
  const deps = { getUserMedia, createCanvas, now: () => state.t, decode: decodeImpl };
  return { queue, state, tracks, stream, video, draws, canvases, deps, gumCalls, resolveGum: () => gumResolve() };
}

async function step(r) {
  const cb = r.queue.shift();
  assert.ok(cb, "a frame callback must be pending");
  await cb();
}

test("median", () => {
  assert.equal(median([]), null);
  assert.equal(median([5]), 5);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
});

test("getUserMedia constraints, crop drawing, openedMs", async () => {
  const r = rig({ gumMs: 120 });
  const h = await startCamera({ video: r.video, onCode() {} }, r.deps);
  assert.equal(h.openedMs, 120);
  assert.deepEqual(r.gumCalls[0], { audio: false, video: videoConstraints("1080") });
  assert.equal(r.gumCalls[0].video.width.ideal, 1920);
  assert.equal(r.video.srcObject, r.stream);
  assert.equal(r.video.muted, true);
  await step(r);
  // 640x480: side 288, sx 176, sy 96
  assert.deepEqual(r.draws[0], [r.video, 176, 96, 288, 288, 0, 0, 288, 288]);
  h.stop();
});

test("stop() while getUserMedia is pending: tracks stopped, no loop", async () => {
  const r = rig({ manualGum: true });
  const p = startCamera({ video: r.video, onCode() {} }, r.deps);
  p.stop();
  r.resolveGum();
  await p;
  assert.ok(r.tracks.every((t) => t.stopped));
  assert.equal(r.queue.length, 0);
});

test("a decode error does not kill the loop nor count as a camera error", async () => {
  let n = 0;
  const r = rig({ decode: async () => { n++; if (n === 1) throw new Error("boom"); return null; } });
  const errors = [], frameErrors = [], stats = [];
  const h = await startCamera({ video: r.video, onCode() {}, onError: (e) => errors.push(e),
    onFrameError: (e, c) => frameErrors.push([e.message, c]), onStats: (s) => stats.push(s) }, r.deps);
  await step(r);
  await step(r);
  await step(r);
  assert.equal(errors.length, 0);
  assert.deepEqual(frameErrors, [["boom", 1]]);
  assert.equal(stats.length, 2);
  assert.equal(r.queue.length, 1);
  h.stop();
});

test("play() rejection goes to onError and stops the camera", async () => {
  const err = new Error("nope");
  err.name = "NotAllowedError";
  const r = rig({ play: () => Promise.reject(err) });
  const errors = [];
  await startCamera({ video: r.video, onCode() {}, onError: (e) => errors.push(e) }, r.deps);
  assert.deepEqual(errors, [err]);
  assert.ok(r.tracks.every((t) => t.stopped));
  assert.equal(r.queue.length, 0);
});

test("getUserMedia failure goes to onError", async () => {
  const r = rig();
  const err = new Error("denied");
  r.deps.getUserMedia = () => Promise.reject(err);
  const errors = [];
  await startCamera({ video: r.video, onCode() {}, onError: (e) => errors.push(e) }, r.deps);
  assert.deepEqual(errors, [err]);
});

test("track ended calls onEnded and stops", async () => {
  const r = rig();
  let ended = 0;
  await startCamera({ video: r.video, onCode() {}, onEnded: () => ended++ }, r.deps);
  r.tracks[0].handlers.ended();
  assert.equal(ended, 1);
  assert.ok(r.tracks.every((t) => t.stopped));
  await step(r); // pending callback is a no-op
  assert.equal(r.queue.length, 0);
});

test("steady code is reported once; onFirstFrame once; medianMs over last 30", async () => {
  let i = 0;
  const r = rig();
  r.deps.decode = async () => { i++; r.state.t += i; return { text: "A", ms: i }; };
  const codes = [], stats = [];
  let first = 0;
  const h = await startCamera({ video: r.video, onCode: (c) => codes.push(c), onStats: (s) => stats.push(s),
    onFirstFrame: () => first++ }, r.deps);
  for (let k = 0; k < 40; k++) { r.state.t += 5; await step(r); }
  assert.equal(codes.length, 1);
  assert.equal(first, 1);
  assert.equal(stats.length, 40);
  assert.equal(stats[39].frames, 40);
  assert.equal(stats[39].lastMs, 40);
  // last 30 durations are 11..40 -> median 25.5
  assert.equal(stats[39].medianMs, 25.5);
  h.stop();
});

test("quality option selects the capture constraints", async () => {
  const r = rig();
  const h = await startCamera({ video: r.video, quality: "2160" }, r.deps);
  assert.deepEqual(r.gumCalls[0].video, videoConstraints("2160"));
  h.stop();
  const r2 = rig();
  await startCamera({ video: r2.video, quality: "720" }, r2.deps);
  assert.equal(r2.gumCalls[0].video.height.ideal, 720);
});

test("onCode carries sizePx; onStats carries width, height, cropSide", async () => {
  const r = rig();
  r.deps.decode = async () => ({ text: "A", ms: 2, sizePx: 90 });
  const codes = [], stats = [];
  const h = await startCamera({ video: r.video, onCode: (c) => codes.push(c), onStats: (s) => stats.push(s) }, r.deps);
  await step(r);
  assert.deepEqual(codes[0], { text: "A", ms: 2, sizePx: 90 });
  assert.equal(stats[0].width, 640);
  assert.equal(stats[0].height, 480);
  assert.equal(stats[0].cropSide, 288);
  h.stop();
});

test("zoom: null and setZoom resolves null without capability", async () => {
  const r = rig();
  const h = await startCamera({ video: r.video }, r.deps);
  assert.equal(h.zoom, null);
  assert.equal(await h.setZoom(2), null);
  assert.equal(r.tracks[0].applied.length, 0);
  h.stop();
});

test("zoom: capability exposed, clamped, applied", async () => {
  const r = rig({ caps: { zoom: { min: 1, max: 4, step: 0.1 } } });
  const h = await startCamera({ video: r.video }, r.deps);
  assert.equal(h.zoom.min, 1);
  assert.equal(h.zoom.max, 4);
  assert.equal(h.zoom.current, 1);
  assert.equal(await h.setZoom(2), 2);
  assert.deepEqual(r.tracks[0].applied[0], { advanced: [{ zoom: 2 }] });
  assert.equal(await h.setZoom(10), 4);
  assert.equal(await h.setZoom(0.2), 1);
  h.stop();
});

test("zoom: applyConstraints rejection is passed through", async () => {
  const err = new Error("OverconstrainedError");
  const r = rig({ caps: { zoom: { min: 1, max: 3 } }, applyFail: err });
  const h = await startCamera({ video: r.video }, r.deps);
  await assert.rejects(() => h.setZoom(2), (e) => e === err);
  h.stop();
});

test("captureCrop draws the cropRect region on a dedicated canvas and returns the blob", async () => {
  const r = rig();
  const h = await startCamera({ video: r.video, quality: "720" }, r.deps);
  await step(r);
  const before = r.draws.length;
  const out = await h.captureCrop();
  assert.equal(r.canvases.length, 2); // decode canvas + dedicated capture canvas
  assert.deepEqual(r.draws[before], [r.video, 176, 96, 288, 288, 0, 0, 288, 288]);
  assert.deepEqual(out, { blob: { fakeBlob: true, type: "image/png" }, width: 288, height: 288 });
  h.stop();
  assert.equal(await h.captureCrop(), null);
});

test("captureCrop returns null before the video has a frame", async () => {
  const r = rig();
  r.video.readyState = 0;
  const h = await startCamera({ video: r.video }, r.deps);
  assert.equal(await h.captureCrop(), null);
  h.stop();
});

test("info reports size, crop side, quality, zoom, settings, label", async () => {
  const r = rig({ caps: { zoom: { min: 1, max: 4 } } });
  const h = await startCamera({ video: r.video, quality: "2160" }, r.deps);
  assert.deepEqual(h.info(), { width: 640, height: 480, cropSide: 288, quality: "2160", zoom: 1,
    settings: { width: 1920, height: 1080 }, label: "Fake cam" });
  await h.setZoom(2);
  assert.equal(h.info().zoom, 2);
  h.stop();
  const r2 = rig();
  const h2 = await startCamera({ video: r2.video }, r2.deps);
  assert.equal(h2.info().zoom, null);
  assert.equal(h2.info().quality, "1080");
  h2.stop();
});
