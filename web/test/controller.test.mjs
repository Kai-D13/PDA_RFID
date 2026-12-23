import { test } from "node:test";
import assert from "node:assert/strict";
import { createController, createTagScreen } from "../js/controller.js";
import {
  LookupResult, TEM_THUONG, TEM_GAP, ERROR, CONFIG, TAG_UNKNOWN, UNCONFIGURED, NO_TAG,
} from "../js/result.js";
import { createSettings } from "../js/settings.js";
import * as R from "../js/resolver.js";
import * as C from "../js/circa.js";

// Any rejection that escapes the controller fails the run.
process.on("unhandledRejection", (e) => { throw e; });

const tick = () => new Promise((r) => setImmediate(r));
async function flush(n = 12) { for (let i = 0; i < n; i++) await tick(); }

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}

function target() {
  const handlers = {};
  return {
    handlers,
    opts: {},
    addEventListener(type, fn, opts) { (handlers[type] = handlers[type] || []).push(fn); this.opts[type] = opts; },
    fire(type, ev) { for (const fn of (handlers[type] || []).slice()) fn(ev || {}); },
    visibilityState: "visible",
  };
}

function makeEnv() {
  const hashWrites = [];
  const replaced = [];
  const state = { hash: "", reloads: 0, replaceStates: [] };
  const loc = {
    pathname: "/app/", search: "?x=1", protocol: "https:", hostname: "example.test",
    replace(u) { replaced.push(u); },
    reload() { state.reloads++; },
    get hash() { return state.hash; },
    set hash(v) { hashWrites.push(v); },
  };
  const hist = { replaceState(a, b, u) { state.replaceStates.push(u); } };
  const doc = target();
  const win = target();
  const wake = { requests: 0, released: 0 };
  const nav = {
    onLine: true,
    vibes: [],
    vibrate(p) { this.vibes.push(p); return true; },
    wakeLock: { request: async () => { wake.requests++; return { release: async () => { wake.released++; } }; } },
  };
  const env = {
    location: loc, document: doc, window: win, navigator: nav, history: hist,
    setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h), now: () => 1000,
  };
  return { env, hashWrites, replaced, wake, doc, win, nav, loc, envState: state };
}

function makeSettings(over) {
  const s = {
    key: true, store: true, storeIdV: "s1", nwWh: "wh1", prefs: {}, persistentV: true, clears: 0, saved: [], applied: [],
    persistent() { return this.persistentV; },
    clientIdV: 1,
    circaClientId() { return this.clientIdV; },
    hasCircaKey() { return this.key; },
    circaKeyHint() { return "Basic …abcd"; },
    hasNwKey() { return true; },
    nwKeyHint() { return "Basic …wxyz"; },
    storeId() { return this.storeIdV; },
    hasStore() { return this.store; },
    storeLabel() { return "CIRCA LUMINA (POS0012)"; },
    canCallCirca() { return this.key && this.store; },
    nwWarehouseId() { return this.nwWh; },
    nwWarehouseLabel() { return "LUMINA"; },
    saveStore(id, code, name, clientId) { this.saved.push([id, code, name, clientId]); this.store = true; this.storeIdV = id; },
    applyConfig(text) { this.applied.push(text); if (this.throwOnApply) throw new Error("Mã cài đặt không đúng"); this.key = true; return 2; },
    pref(name, fallback) { return Object.prototype.hasOwnProperty.call(this.prefs, name) ? this.prefs[name] : fallback; },
    setPref(name, v) { this.prefs[name] = v; },
    clear() { this.clears++; this.key = false; this.store = false; },
  };
  return Object.assign(s, over || {});
}

function makeUi() {
  const calls = [];
  const rec = (name) => (...a) => { calls.push([name, ...a]); };
  const ui = {
    calls,
    video: { id: "video" },
    guide: { id: "guide" },
    detail: null,
    history: null,
    settingsSheet: null,
    closers: [],
    findOn: false,
    of(name) { return calls.filter((c) => c[0] === name); },
    last(name) { const l = calls.filter((c) => c[0] === name); return l[l.length - 1]; },
  };
  for (const n of ["renderHeader", "showSetupNeeded", "showSetupDone", "showStorePicker", "showMain", "renderResult",
    "refreshResult", "renderLoading", "renderHistory", "renderCounters", "setScanHint", "showCameraError",
    "showCameraNote", "hideCameraError", "setZoomControl", "toast", "updateDetail", "updateStockHistory", "updateSettings"]) {
    ui[n] = rec(n);
  }
  ui.openDetail = (r, h) => { calls.push(["openDetail", r, h]); ui.detail = { r, h }; ui.closers.push(() => { ui.detail = null; if (h.onClose) h.onClose(); }); };
  ui.isDetailOpen = () => !!ui.detail;
  ui.detailResult = () => (ui.detail ? ui.detail.r : null);
  ui.openStockHistory = (vm, h) => { calls.push(["openStockHistory", vm, h]); ui.history = { vm, h }; ui.closers.push(() => { ui.history = null; if (h.onClose) h.onClose(); }); };
  ui.tag = null;
  ui.tagVm = null;
  ui.openTagConfig = (vm, h) => {
    calls.push(["openTagConfig", vm, h]);
    ui.tag = { vm, h };
    ui.tagVm = vm;
    ui.closers.push(() => { ui.tag = null; if (h.onClosed) h.onClosed(); });
  };
  ui.updateTagConfig = (vm) => { calls.push(["updateTagConfig", vm]); ui.tagVm = vm; };
  ui.closeTagConfig = () => { calls.push(["closeTagConfig"]); const c = ui.closers.splice(0); c.forEach((fn) => fn()); };
  ui.setFindMode = (on) => { calls.push(["setFindMode", on]); ui.findOn = !!on; };
  ui.isFindMode = () => ui.findOn;
  ui.isSheetOpen = () => ui.closers.length > 0;
  ui.openSettings = (vm, h) => { calls.push(["openSettings", vm, h]); ui.settingsSheet = { vm, h }; ui.closers.push(() => { ui.settingsSheet = null; }); };
  ui.closePopups = () => { calls.push(["closePopups"]); const c = ui.closers.splice(0); c.forEach((f) => f()); };
  return ui;
}

function makeScanner(zoom, slowZoom) {
  const sc = {
    order: [], starts: [], stops: 0, zooms: [], failNext: null, zoomGate: null,
    decoderSupported: () => true,
    initDecoder: async () => { sc.order.push("init"); return { ms: 1 }; },
    startCamera(args, deps) {
      sc.order.push("start");
      sc.starts.push({ args, deps });
      if (sc.failNext) {
        const e = sc.failNext;
        sc.failNext = null;
        const p = Promise.resolve().then(() => { args.onError(e); return { stop() {}, zoom: null }; });
        p.stop = () => {};
        return p;
      }
      const handle = {
        stop() { sc.stops++; }, openedMs: 1, zoom: zoom ? Object.assign({ current: zoom.min }, zoom) : null,
        setZoom: async (v) => { sc.zooms.push(v); if (slowZoom) { sc.zoomGate = deferred(); await sc.zoomGate.promise; } return v; },
      };
      const p = Promise.resolve(handle);
      p.stop = handle.stop;
      return p;
    },
  };
  return sc;
}

function makeResolver() {
  const rs = {
    pending: { resolve: [], extra: [], nw: [], parent: [], history: [] },
    calls: { resolve: [], extra: [], nw: [], parent: [], history: [], stores: 0, clear: 0 },
    storesReply: null,
    resolve(raw) { const d = deferred(); rs.calls.resolve.push(raw); rs.pending.resolve.push(d); return d.promise; },
    fetchExtra(id, force) { const d = deferred(); rs.calls.extra.push([id, force]); rs.pending.extra.push(d); return d.promise; },
    fetchNw(id, force) { const d = deferred(); rs.calls.nw.push([id, force]); rs.pending.nw.push(d); return d.promise; },
    fetchParent(code, force) { const d = deferred(); rs.calls.parent.push([code, force]); rs.pending.parent.push(d); return d.promise; },
    fetchHistory(id, force) { const d = deferred(); rs.calls.history.push([id, force]); rs.pending.history.push(d); return d.promise; },
    tagCalls: { lookup: [], load: [], save: [] },
    tagPending: { lookup: [], load: [], save: [] },
    tagLookup(raw) { const d = deferred(); rs.tagCalls.lookup.push(raw); rs.tagPending.lookup.push(d); return d.promise; },
    loadTagConfig(pid, global, known) { const d = deferred(); rs.tagCalls.load.push([pid, global, known]); rs.tagPending.load.push(d); return d.promise; },
    saveTagConfig(pid, global, type, unit, ctx) { const d = deferred(); rs.tagCalls.save.push([pid, global, type, unit, ctx]); rs.tagPending.save.push(d); return d.promise; },
    ctxOk: true,
    tagContextCurrent() { return rs.ctxOk; },
    async fetchStores() { rs.calls.stores++; return rs.storesReply || { ok: true, value: [] }; },
    clearStockCache() { rs.calls.clear++; },
  };
  return rs;
}

const logic = {
  applyExtra(r, x) { r.stockLoading = false; if (x.stock) r.stock = x.stock; if (x.detail) r.detail = x.detail; return !!x.tag; },
  applyNw(r, x) { r.nwLoading = false; if (x.stock) r.nw = x.stock; },
  applyParent(r, x) { r.parentLoading = false; if (x.run) r.run = x.run; },
  wantsParent(r) { return r.code != null && !r.parentSelf && r.status !== CONFIG && !r.parentLoading; },
  isSetupCode(raw) { return /^RFIDCFG:/i.test(String(raw)); },
};

function setup(opts) {
  const o = opts || {};
  const e = makeEnv();
  const ui = makeUi();
  const settings = o.realSettings ? createSettings(null) : makeSettings(o.settings);
  const resolver = makeResolver();
  const scanner = makeScanner(o.zoom, o.slowZoom);
  const plays = [];
  const feedback = {
    unlocks: 0, audio: "chưa bật",
    unlock() { this.unlocks++; this.audio = "running"; },
    audioState() { return this.audio; },
    play(k) { plays.push(k); },
  };
  const readSetupFragment = o.readSetupFragment || (() => null);
  const c = createController({ ui, settings, resolver, scanner, feedback, env: e.env, logic: o.logic || logic, circa: H, readSetupFragment, version: "web test", noTag: o.noTag });
  return { c, ui, settings, resolver, scanner, feedback, plays, readSetupFragment, ...e };
}

function res(over) {
  const r = LookupResult(1000);
  r.status = TEM_THUONG;
  r.tagType = "temthuong";
  return Object.assign(r, over || {});
}

function stockOf(storeId) {
  return { productId: 5, baseUnit: "viên", onHand: 10, available: 10, skus: [{ sku: "A", onHand: 10, locations: [] }], fetchedAt: 1, storeId, storeName: "S" };
}

async function started(opts) {
  const t = setup(opts);
  await t.c.start();
  await flush();
  return t;
}

// Tag-config helpers: the real circa.js ones when they exist, else the same ports injected.
function fakeSameUnit(a, b) {
  if (a == null || b == null) return a === b;
  if (a.id != null && b.id != null) return a.id === b.id;
  return a.name != null && String(a.name).toLowerCase() === String(b.name).toLowerCase();
}
function fakeChangeSummary(c, typeTag, unit) {
  let b = "";
  const oldTag = c == null ? null : c.typeTag;
  if (typeTag != null && String(typeTag).toLowerCase() !== String(oldTag).toLowerCase()) b += C.tagLabel(oldTag) + " → " + C.tagLabel(typeTag);
  const old = c == null ? null : C.selectedUnit(c);
  if (unit != null && !fakeSameUnit(old, unit)) {
    if (b) b += " · ";
    b += (old != null ? old.name : c != null && c.unitName != null ? c.unitName : "chưa chọn") + " → " + unit.name;
  }
  return b;
}
const H = Object.assign({}, C, { sameUnit: C.sameUnit || fakeSameUnit, changeSummary: C.changeSummary || fakeChangeSummary });

// ---- boot

test("boot: setup fragment is applied, URL replaced only after the button", async () => {
  const t = setup({ readSetupFragment: () => '{"circaKey":"x"}' });
  await t.c.start();
  await flush();
  assert.deepEqual(t.settings.applied, ['{"circaKey":"x"}']);
  assert.equal(t.resolver.calls.clear, 1);
  const done = t.ui.last("showSetupDone");
  assert.ok(done, "setup-done screen shown");
  assert.equal(done[1].title, "Đã cài đặt xong");
  assert.equal(done[1].button, "BẮT ĐẦU QUÉT");
  assert.equal(done[1].warning, null);
  assert.equal(t.replaced.length, 0);
  assert.equal(t.scanner.starts.length, 0, "no camera before the button");
  done[2].onStart();
  assert.deepEqual(t.replaced, ["/app/?x=1"]);
  assert.ok(!JSON.stringify(done[1]).includes("circaKey"), "no key material displayed");
});

test("boot: setup fragment on a browser that cannot store warns clearly", async () => {
  const t = setup({ readSetupFragment: () => "{}", settings: { persistentV: false } });
  await t.c.start();
  await flush();
  assert.ok(t.ui.last("showSetupDone")[1].warning.includes("không nhớ"));
});

test("boot: unreadable setup fragment shows the message and the setup guidance", async () => {
  const t = setup({ readSetupFragment: () => { throw new Error("Link cài đặt không hợp lệ"); } });
  await t.c.start();
  await flush();
  const s = t.ui.last("showSetupNeeded");
  assert.ok(s[1].includes("Link cài đặt không hợp lệ"));
  assert.ok(s[1].includes("Chưa cài đặt. Mở link cài đặt do quản lý gửi để dùng."));
  assert.equal(t.settings.applied.length, 0);
});

test("boot: applyConfig error is shown, nothing else starts", async () => {
  const t = setup({ readSetupFragment: () => "{bad", settings: { throwOnApply: true, key: false } });
  await t.c.start();
  await flush();
  assert.ok(t.ui.last("showSetupNeeded")[1].includes("Mã cài đặt không đúng"));
  assert.equal(t.ui.of("showSetupDone").length, 0);
  assert.equal(t.scanner.starts.length, 0);
});

test("boot: no Circa key shows setup-needed with a scan button that opens the camera", async () => {
  const t = await started({ settings: { key: false, store: false } });
  const s = t.ui.last("showSetupNeeded");
  assert.equal(s[1], "Chưa cài đặt. Mở link cài đặt do quản lý gửi để dùng.");
  assert.equal(t.scanner.starts.length, 0);
  s[2].onScan();
  await flush();
  assert.equal(t.ui.of("showMain").length, 1);
  assert.equal(t.scanner.starts.length, 1);
});

test("boot: key without store loads the store list; picking saves it and starts scanning", async () => {
  const stores = [{ id: "s9", code: "POS9", name: "KHO 9", clientId: 4 }];
  const t = setup({ settings: { store: false } });
  t.resolver.storesReply = { ok: true, value: stores };
  await t.c.start();
  await flush();
  const picks = t.ui.of("showStorePicker");
  assert.equal(picks[0][1], null);
  assert.equal(picks[0][3].loading, true);
  const list = picks[picks.length - 1];
  assert.equal(list[1], stores);
  assert.equal(t.scanner.starts.length, 0);
  list[2](stores[0]);
  await flush();
  assert.deepEqual(t.settings.saved, [["s9", "POS9", "KHO 9", 4]]);
  assert.ok(t.resolver.calls.clear >= 1);
  assert.equal(t.scanner.starts.length, 1);
  assert.ok(t.ui.of("showMain").length >= 1);
});

test("boot: store list error offers retry", async () => {
  const t = setup({ settings: { store: false } });
  t.resolver.storesReply = { ok: false, message: "Khóa API Circa sai" };
  await t.c.start();
  await flush();
  const last = t.ui.last("showStorePicker");
  assert.equal(last[3].error, "Khóa API Circa sai");
  t.resolver.storesReply = { ok: true, value: [{ id: "a", code: "", name: "A", clientId: 1 }] };
  last[3].onRetry();
  await flush();
  assert.equal(t.resolver.calls.stores, 2);
  assert.equal(t.ui.last("showStorePicker")[1].length, 1);
});

test("boot: main screen, decoder initialised before the camera, no URL change", async () => {
  const t = await started();
  assert.deepEqual(t.scanner.order, ["init", "start"]);
  assert.equal(t.scanner.starts[0].args.video, t.ui.video);
  assert.equal(t.scanner.starts[0].args.quality, "1080");
  assert.equal(t.ui.of("showMain").length, 1);
  assert.equal(t.ui.last("setScanHint")[1], "Giữ máy cách tem khoảng 20 cm");
  assert.equal(t.hashWrites.length, 0);
  assert.equal(t.replaced.length, 0);
  assert.equal(t.wake.requests, 1);
});

test("camera: no WebAssembly shows the Lockdown sentence", async () => {
  const t = setup();
  t.scanner.decoderSupported = () => false;
  await t.c.start();
  await flush();
  assert.ok(t.ui.last("showCameraNote")[1].startsWith("iPhone đang bật Chế độ Phong tỏa"));
});

test("camera: blocked camera shows the red box with a retry button", async () => {
  const t = setup();
  t.scanner.failNext = { name: "NotAllowedError", message: "denied" };
  await t.c.start();
  await flush();
  const e = t.ui.last("showCameraError");
  assert.equal(e[1].text, "Không mở được camera: NotAllowedError: denied");
  assert.deepEqual(e[1].hints, [
    "iPhone: Cài đặt > Safari > Camera, chọn Cho phép",
    "Android: chạm biểu tượng ổ khóa cạnh địa chỉ trang, bật quyền Camera",
  ]);
  e[2].onRetry();
  await flush();
  assert.equal(t.scanner.starts.length, 2);
});

test("camera: restarts when the page is visible again; a failed restart shows the button", async () => {
  const t = await started();
  t.doc.visibilityState = "hidden";
  t.doc.fire("visibilitychange");
  await flush();
  assert.equal(t.scanner.stops, 1);
  assert.equal(t.wake.released, 1);
  t.scanner.failNext = { name: "NotReadableError", message: "busy" };
  t.doc.visibilityState = "visible";
  t.doc.fire("visibilitychange");
  await flush();
  assert.equal(t.scanner.starts.length, 2);
  const e = t.ui.last("showCameraError");
  assert.ok(e[1].text.includes("NotReadableError"));
  e[2].onRetry();
  await flush();
  assert.equal(t.scanner.starts.length, 3);
  assert.equal(t.ui.last("hideCameraError") != null, true);
});

test("camera: a camera that ends by itself shows the button", async () => {
  const t = await started();
  t.scanner.starts[0].args.onEnded();
  await flush();
  const e = t.ui.last("showCameraError");
  assert.equal(e[1].text, "Camera bị ngắt.");
  assert.equal(typeof e[2].onRetry, "function");
});

// ---- zoom

test("zoom: stays at 1x unless chosen, toggle remembers the choice", async () => {
  const t = await started({ zoom: { min: 1, max: 4 } });
  assert.deepEqual(t.scanner.zooms, [], "the camera is already at 1x: nothing is asked of it");
  const z = t.ui.last("setZoomControl");
  assert.equal(z[1].value, 1);
  await z[1].onChange(2);
  assert.deepEqual(t.scanner.zooms, [2]);
  assert.equal(t.settings.prefs.zoom, "2");
  assert.equal(t.ui.last("setZoomControl")[1].value, 2);
  await t.ui.last("setZoomControl")[1].onChange(1);
  assert.deepEqual(t.scanner.zooms, [2, 1]);
  assert.equal(t.settings.prefs.zoom, "1");
});

test("zoom: a remembered 2x is applied; a camera that starts elsewhere is brought to 1x", async () => {
  const two = await started({ zoom: { min: 1, max: 4 }, settings: { prefs: { zoom: "2" } } });
  assert.deepEqual(two.scanner.zooms, [2]);
  assert.equal(two.ui.last("setZoomControl")[1].value, 2);
  // A camera whose own zoom is not 1 (the fake starts at its minimum, 0.5 here).
  const wide = await started({ zoom: { min: 0.5, max: 4 } });
  assert.deepEqual(wide.scanner.zooms, [1]);
  assert.equal(wide.ui.last("setZoomControl")[1].value, 1);
});

test("zoom: a remembered 1x is kept; unsupported or max below 2 shows no toggle", async () => {
  const a = await started({ zoom: { min: 1, max: 4 }, settings: { prefs: { zoom: "1" } } });
  assert.deepEqual(a.scanner.zooms, []);
  const b = await started({});
  assert.deepEqual(b.scanner.zooms, []);
  assert.equal(b.ui.last("setZoomControl")[1], null);
  const c = await started({ zoom: { min: 1, max: 1.5 } });
  assert.deepEqual(c.scanner.zooms, []);
  assert.equal(c.ui.last("setZoomControl")[1], null);
  assert.equal(c.settings.prefs.zoom, undefined);
});

// ---- scanning

test("scan: loading card, result, beep, vibrate, history and counters", async () => {
  const t = await started();
  t.scanner.starts[0].args.onCode({ text: "  1794363702000C11 \n" });
  await flush();
  assert.deepEqual(t.ui.last("renderLoading"), ["renderLoading", "1794363702000C11"]);
  assert.deepEqual(t.resolver.calls.resolve, ["  1794363702000C11 \n"]);
  assert.ok(t.ui.of("closePopups").length >= 1);
  const r = res({ code: "1794363702000C11", rfidUnit: "hộp" });
  t.resolver.pending.resolve[0].resolve(r);
  await flush();
  assert.equal(t.ui.last("renderResult")[1], r);
  assert.deepEqual(t.plays, ["single"]);
  const hist = t.ui.last("renderHistory");
  assert.deepEqual(hist[1], [r]);
  assert.deepEqual(hist[2], { thuong: 1, gap: 0, none: 0, other: 0 });
  const err = res({ status: ERROR, error: "x" });
  t.scanner.starts[0].args.onCode({ text: "BAD" });
  await flush();
  t.resolver.pending.resolve[1].resolve(err);
  await flush();
  assert.deepEqual(t.plays, ["single", "error"]);
  assert.equal(t.nav.vibes.length, 1);
  assert.deepEqual(t.ui.last("renderHistory")[1], [err, r]);
  assert.deepEqual(t.ui.last("renderHistory")[2], { thuong: 1, gap: 0, none: 0, other: 1 });
});

test("scan: empty code after cleaning is ignored", async () => {
  const t = await started();
  t.scanner.starts[0].args.onCode({ text: " ​\n" });
  await flush();
  assert.equal(t.resolver.calls.resolve.length, 0);
  assert.equal(t.ui.of("renderLoading").length, 0);
});

test("scan: two scans back to back are resolved and shown strictly in order", async () => {
  const t = await started();
  const { onCode } = t.scanner.starts[0].args;
  onCode({ text: "AAA" });
  onCode({ text: "BBB" });
  await flush();
  assert.deepEqual(t.resolver.calls.resolve, ["AAA"], "second waits for the first");
  const r1 = res({ code: "AAA" });
  const r2 = res({ code: "BBB", status: TEM_GAP });
  t.resolver.pending.resolve[0].resolve(r1);
  await flush();
  assert.deepEqual(t.resolver.calls.resolve, ["AAA", "BBB"]);
  t.resolver.pending.resolve[1].resolve(r2);
  await flush();
  // A was answered while B was already queued: it goes to history only, never onto the card.
  assert.deepEqual(t.ui.of("renderResult").filter((c) => c[1]).map((c) => c[1]), [r2]);
  assert.deepEqual(t.plays, ["double"]);
  assert.deepEqual(t.ui.last("renderHistory")[1], [r2, r1], "history keeps scan order");
  assert.deepEqual(t.ui.last("renderHistory")[2], { thuong: 1, gap: 1, none: 0, other: 0 });
});

test("scan: a resolver rejection becomes an error result", async () => {
  const t = await started();
  t.scanner.starts[0].args.onCode({ text: "Q" });
  await flush();
  t.resolver.pending.resolve[0].reject(new Error("boom"));
  await flush();
  const r = t.ui.last("renderResult")[1];
  assert.equal(r.status, ERROR);
  assert.equal(r.error, "Lỗi xử lý: Error: boom");
  assert.equal(r.input, "Q");
});

test("scan: a throwing hook in the camera callback never escapes", async () => {
  const t = await started();
  t.ui.renderLoading = () => { throw new Error("ui broke"); };
  assert.doesNotThrow(() => t.scanner.starts[0].args.onCode({ text: "Z" }));
  await flush();
});

test("TÌM ID passes the typed text through the same path", async () => {
  const t = await started();
  t.ui.onFindId("4751");
  await flush();
  assert.deepEqual(t.resolver.calls.resolve, ["4751"]);
  assert.deepEqual(t.ui.last("setFindMode").slice(1), [false]);
  assert.deepEqual(t.ui.last("renderLoading"), ["renderLoading", "4751"]);
});

test("CONFIG result re-runs the boot checks (key arrived, store missing)", async () => {
  const t = await started({ settings: { key: false, store: false } });
  t.ui.last("showSetupNeeded")[2].onScan();
  await flush();
  t.scanner.starts[0].args.onCode({ text: "RFIDCFG:xyz" });
  await flush();
  t.settings.key = true;
  t.resolver.storesReply = { ok: true, value: [{ id: "a", code: "A", name: "A", clientId: 1 }] };
  t.resolver.pending.resolve[0].resolve(res({ status: CONFIG, source: "Đã lưu" }));
  await flush();
  assert.equal(t.plays.at(-1), "ack");
  assert.equal(t.resolver.calls.stores, 1);
  assert.equal(t.ui.last("showStorePicker")[1].length, 1);
  assert.deepEqual(t.ui.of("renderHistory").at(-1)[2], { thuong: 0, gap: 0, none: 0, other: 0 }, "settings QR not counted");
});

// ---- extras

async function settleAll(t) {
  for (let i = 0; i < 4; i++) {
    t.resolver.pending.extra.forEach((d) => d.resolve({ stock: null, detail: null, error: null, tag: null }));
    t.resolver.pending.nw.forEach((d) => d.resolve({ stock: null, error: null, setup: false }));
    t.resolver.pending.parent.forEach((d) => d.resolve({ run: null, error: null }));
    await flush();
  }
}

async function scanProduct(t, over, text) {
  t.scanner.starts[0].args.onCode({ text: text || "CODE1" });
  await flush();
  const r = res(Object.assign({ productId: 5, code: text || "CODE1", rfidUnit: "hộp", productName: "SP" }, over || {}));
  t.resolver.pending.resolve[t.resolver.calls.resolve.length - 1].resolve(r);
  await flush();
  return r;
}

test("extras: stock, NW and parent start together, are applied and refresh the views", async () => {
  const t = await started();
  const r = await scanProduct(t);
  assert.deepEqual(t.resolver.calls.extra, [[5, false]]);
  assert.deepEqual(t.resolver.calls.nw, [[5, false]]);
  assert.deepEqual(t.resolver.calls.parent, [["CODE1", false]]);
  assert.equal(r.stockLoading, true);
  assert.equal(r.nwLoading, true);
  assert.equal(r.parentLoading, true);
  const before = t.ui.of("refreshResult").length;
  t.resolver.pending.nw[0].resolve({ stock: { found: true, warehouseId: "wh1", epcCount: 1, epcs: [] }, error: null, setup: false });
  await flush();
  assert.equal(r.nwLoading, false);
  assert.equal(r.nw.epcCount, 1);
  t.resolver.pending.extra[0].resolve({ stock: stockOf("s1"), detail: null, error: null, tag: null });
  t.resolver.pending.parent[0].resolve({ run: { found: true, parentQr: "PQ" }, error: null });
  await flush();
  assert.equal(r.stockLoading, false);
  assert.equal(r.stock.onHand, 10);
  assert.equal(r.parentLoading, false);
  assert.equal(r.parentQr, "PQ");
  assert.ok(t.ui.of("refreshResult").length > before);
});

test("extras: stock of another store is dropped; error text is kept", async () => {
  const t = await started();
  const r = await scanProduct(t);
  t.resolver.pending.extra[0].resolve({ stock: stockOf("OTHER"), detail: null, error: "Làm mới lỗi", tag: null });
  t.resolver.pending.nw[0].resolve({ stock: { found: true, warehouseId: "elsewhere", epcCount: 1, epcs: [] }, error: null });
  await flush();
  assert.equal(r.stock, null);
  assert.equal(r.stockError, "Làm mới lỗi");
  assert.equal(r.nw, null);
});

test("extras: rejections become the Java error strings", async () => {
  const t = await started();
  const r = await scanProduct(t);
  t.resolver.pending.extra[0].reject(new Error("e1"));
  t.resolver.pending.nw[0].reject(new Error("e2"));
  t.resolver.pending.parent[0].reject(new Error("e3"));
  await flush();
  assert.equal(r.stockError, "Lỗi khi lấy tồn kho: Error: e1");
  assert.equal(r.nwError, "Lỗi khi đếm thẻ Nextwaves: Error: e2");
  assert.equal(r.parentError, "lỗi khi tra Nextwaves: Error: e3");
  assert.equal(r.stockLoading || r.nwLoading || r.parentLoading, false);
});

test("extras: a superseded result starts no call but its loading flags are cleared", async () => {
  const t = await started();
  const r1 = await scanProduct(t, { productId: 1 }, "ONE");
  const r2 = await scanProduct(t, { productId: 2 }, "TWO");
  const r3 = await scanProduct(t, { productId: 3 }, "THREE");
  // r1 holds the stock lane; r2's job starts only after it, when r3 is current.
  assert.deepEqual(t.resolver.calls.extra, [[1, false]]);
  t.resolver.pending.extra[0].resolve({ stock: null, detail: null, error: null, tag: null });
  t.resolver.pending.nw[0].resolve({ stock: null, error: null, setup: false });
  t.resolver.pending.parent[0].resolve({ run: null, error: null });
  await flush();
  assert.deepEqual(t.resolver.calls.extra.map((c) => c[0]), [1, 3], "r2 skipped, r3 fetched");
  assert.equal(r2.stockLoading, false);
  assert.equal(r2.nwLoading, false);
  assert.equal(r3.stockLoading, true);
  assert.equal(r1.stockLoading, false);
});

test("extras: a tag change from the stock fetch redraws the card", async () => {
  const t = await started();
  const r = await scanProduct(t, { status: TEM_THUONG });
  const cardCalls = t.ui.of("refreshResult").length;
  t.resolver.pending.extra[0].resolve({ stock: stockOf("s1"), detail: null, error: null, tag: { typeTag: "temgap" } });
  await flush();
  assert.ok(t.ui.of("refreshResult").length > cardCalls);
  assert.equal(r.stock.storeId, "s1");
});

// ---- popups

test("detail popup: tap opens it, LÀM MỚI forces everything", async () => {
  const t = await started();
  const r = await scanProduct(t);
  t.resolver.pending.extra[0].resolve({ stock: stockOf("s1"), detail: null, error: null, tag: null });
  t.resolver.pending.nw[0].resolve({ stock: { found: true, warehouseId: "wh1", epcCount: 0, epcs: [], fetchedAt: 1 }, error: null });
  t.resolver.pending.parent[0].resolve({ run: { found: false }, error: null });
  await flush();
  t.ui.onHistoryTap(0);
  await flush();
  const open = t.ui.last("openDetail");
  assert.equal(open[1], r);
  open[2].onRefresh(r);
  await flush();
  assert.deepEqual(t.resolver.calls.extra.at(-1), [5, true]);
  assert.deepEqual(t.resolver.calls.nw.at(-1), [5, true]);
  assert.deepEqual(t.resolver.calls.parent.at(-1), ["CODE1", true]);
});

test("detail popup: an old scan opened from history loads missing stock, not forced", async () => {
  const t = await started();
  const old = res({ productId: 7, code: "OLD" });
  t.scanner.starts[0].args.onCode({ text: "OLD" });
  await flush();
  t.resolver.pending.resolve[0].resolve(old);
  await flush();
  const newer = await scanProduct(t, { productId: 8 }, "NEW");
  await settleAll(t);
  const n = t.resolver.calls.extra.length;
  t.ui.onHistoryTap(1);
  await flush();
  assert.equal(t.ui.last("openDetail")[1], old);
  assert.ok(t.resolver.calls.extra.length > n, "missing stock is loaded on open");
  assert.equal(t.resolver.calls.extra.at(-1)[1], false);
  assert.ok(newer);
});

test("detail popup: updates in place when the shown result changes", async () => {
  const t = await started();
  const r = await scanProduct(t);
  t.ui.onPanelTap(r);
  await flush();
  assert.ok(t.ui.isDetailOpen());
  t.resolver.pending.extra.at(-1).resolve({ stock: stockOf("s1"), detail: null, error: null, tag: null });
  await flush();
  assert.ok(t.ui.of("updateDetail").some((c) => c[1] === r));
});

test("stock history popup: loading, data, error, forced refresh", async () => {
  const t = await started();
  const r = await scanProduct(t);
  t.ui.onStockHistoryTap(r);
  await flush();
  const open = t.ui.last("openStockHistory");
  assert.equal(open[1].status.text, "Đang tải lịch sử từ Circa…");
  assert.deepEqual(t.resolver.calls.history, [[5, false]]);
  const h = { moves: [], onHandNow: 4, baseUnit: "viên", fetchedAt: 5000, storeId: "s1", storeName: "S" };
  t.resolver.pending.history[0].resolve({ history: h, error: null });
  await flush();
  const upd = t.ui.last("updateStockHistory")[1];
  assert.ok(upd.summary, "summary shown");
  assert.equal(upd.status.tone, "muted");
  open[2].onRefresh();
  await flush();
  assert.deepEqual(t.resolver.calls.history.at(-1), [5, true]);
  assert.equal(t.ui.last("updateStockHistory")[1].status.text.includes("đang làm mới"), true);
  t.resolver.pending.history[1].resolve({ history: null, error: "Circa lỗi HTTP 500" });
  await flush();
  const e = t.ui.last("updateStockHistory")[1];
  assert.ok(e.status.text.includes("Làm mới lỗi: Circa lỗi HTTP 500"), "old data kept, error noted");
});

test("stock history popup: error without data, and a rejection", async () => {
  const t = await started();
  const r = await scanProduct(t);
  t.ui.onStockHistoryTap(r);
  await flush();
  t.resolver.pending.history[0].reject(new Error("net"));
  await flush();
  const e = t.ui.last("updateStockHistory")[1];
  assert.equal(e.status.text, "Lỗi khi lấy lịch sử tồn kho: Error: net");
  assert.equal(e.status.tone, "bad");
});

test("stock history is not opened for a result without product", async () => {
  const t = await started();
  const r = await scanProduct(t, { productId: -1 });
  t.ui.onStockHistoryTap(r);
  await flush();
  assert.equal(t.ui.of("openStockHistory").length, 0);
});

// ---- store and settings

test("store change: caches cleared, shown result reloaded for the new store", async () => {
  const t = await started();
  const r = await scanProduct(t);
  t.resolver.pending.extra[0].resolve({ stock: stockOf("s1"), detail: null, error: null, tag: null });
  await flush();
  const clearsBefore = t.resolver.calls.clear;
  t.resolver.storesReply = { ok: true, value: [{ id: "s2", code: "P2", name: "KHO 2", clientId: 1 }] };
  t.ui.onChangeStore();
  await flush();
  const picker = t.ui.last("showStorePicker");
  assert.equal(picker[3].currentId, "s1");
  assert.equal(typeof picker[3].onBack, "function");
  picker[2](picker[1][0]);
  await flush();
  assert.equal(t.resolver.calls.clear, clearsBefore + 1);
  assert.equal(r.stock, null, "stock of the old store is gone");
  assert.deepEqual(t.resolver.calls.extra.at(-1), [5, true]);
  assert.equal(t.scanner.starts.length >= 2, true, "camera back after the picker");
});

test("store picker: picking the same store changes nothing", async () => {
  const t = await started();
  t.resolver.storesReply = { ok: true, value: [{ id: "s1", code: "P1", name: "KHO 1", clientId: 1 }] };
  t.ui.onChangeStore();
  await flush();
  const clears = t.resolver.calls.clear;
  const picker = t.ui.last("showStorePicker");
  picker[2](picker[1][0]);
  await flush();
  assert.equal(t.resolver.calls.clear, clears);
});

test("settings sheet: key hints only, two-step clear, then back to setup-needed", async () => {
  const t = await started();
  t.ui.onOpenSettings();
  await flush();
  const open = t.ui.last("openSettings");
  const text = JSON.stringify(open[1]);
  assert.ok(text.includes("Basic …abcd"));
  assert.ok(text.includes("web test"));
  assert.ok(text.includes("CIRCA LUMINA (POS0012)"));
  assert.ok(text.includes("LUMINA"));
  assert.equal(open[1].clearConfirm, false);
  open[2].onClear();
  assert.equal(t.settings.clears, 0, "first press only asks");
  assert.equal(t.ui.last("updateSettings")[1].clearConfirm, true);
  open[2].onClearCancel();
  assert.equal(t.ui.last("updateSettings")[1].clearConfirm, false);
  open[2].onClear();
  open[2].onClear();
  await flush();
  assert.equal(t.settings.clears, 1);
  assert.ok(t.resolver.calls.clear >= 1);
  assert.ok(t.ui.last("showSetupNeeded"));
  assert.equal(t.scanner.stops >= 1, true);
  assert.deepEqual(t.ui.last("renderHistory")[1], []);
});

test("settings sheet: ĐỔI KHO opens the picker", async () => {
  const t = await started();
  t.resolver.storesReply = { ok: true, value: [] };
  t.ui.onOpenSettings();
  await flush();
  t.ui.last("openSettings")[2].onChangeStore();
  await flush();
  assert.ok(t.ui.of("closePopups").length >= 1);
  assert.equal(t.resolver.calls.stores, 1);
});

test("history: clear empties the list and the counters", async () => {
  const t = await started();
  await scanProduct(t, { productId: -1 });
  t.ui.onClearHistory();
  const h = t.ui.last("renderHistory");
  assert.deepEqual(h[1], []);
  assert.deepEqual(h[2], { thuong: 0, gap: 0, none: 0, other: 0 });
});

// ---- network badge

test("offline: MẤT MẠNG badge follows the online and offline events", async () => {
  const t = await started();
  assert.equal(t.ui.last("renderHeader")[1].badge, "ONLINE");
  t.nav.onLine = false;
  t.win.fire("offline");
  assert.equal(t.ui.last("renderHeader")[1].badge, "MẤT MẠNG");
  t.nav.onLine = true;
  t.win.fire("online");
  assert.equal(t.ui.last("renderHeader")[1].badge, "ONLINE");
});

test("no hash write and no URL replace during a whole scanning session", async () => {
  const t = await started();
  await scanProduct(t);
  t.ui.onPanelTap(t.ui.last("renderResult")[1]);
  await flush();
  assert.equal(t.hashWrites.length, 0);
  assert.equal(t.replaced.length, 0);
});

// ---- fix round

test("#1 a late answer for an older scan never takes the card, beeps or loads extras", async () => {
  const t = await started();
  const { onCode } = t.scanner.starts[0].args;
  onCode({ text: "AAA" });
  await flush();
  onCode({ text: "BBB" });
  await flush();
  const a = res({ productId: 5, code: "AAA" });
  t.resolver.pending.resolve[0].resolve(a);
  await flush();
  assert.equal(t.ui.of("renderResult").filter((c) => c[1]).length, 0, "card stays on ĐANG TRA… for B");
  assert.deepEqual(t.plays, []);
  assert.equal(t.resolver.calls.extra.length, 0);
  assert.equal(a.stockLoading, false);
  assert.deepEqual(t.ui.last("renderHistory")[1], [a]);
  const b = res({ productId: 6, code: "BBB", status: TEM_GAP });
  t.resolver.pending.resolve[1].resolve(b);
  await flush();
  assert.equal(t.ui.last("renderResult")[1], b);
  assert.deepEqual(t.plays, ["double"]);
  assert.deepEqual(t.resolver.calls.extra, [[6, false]]);
  assert.deepEqual(t.ui.last("renderHistory")[1], [b, a]);
});

test("#2 storage that cannot persist: BẮT ĐẦU QUÉT continues in the page, no reload", async () => {
  const t = setup({ readSetupFragment: () => '{"circaKey":"Basic abc","storeId":"s1","storeName":"K"}', realSettings: true });
  await t.c.start();
  await flush();
  const done = t.ui.last("showSetupDone");
  assert.ok(done[1].warning.includes("không nhớ"), "real createSettings(null) reports persistent() false");
  done[2].onStart();
  await flush();
  assert.deepEqual(t.envState.replaceStates, ["/app/?x=1"]);
  assert.equal(t.replaced.length, 0);
  assert.equal(t.envState.reloads, 0);
  assert.equal(t.scanner.starts.length, 1, "scanning goes on in the same page");
  assert.equal(t.hashWrites.length, 0);
});

test("#2 persistent storage keeps the location.replace reload", async () => {
  const t = setup({ readSetupFragment: () => "{}" });
  await t.c.start();
  await flush();
  t.ui.last("showSetupDone")[2].onStart();
  assert.deepEqual(t.replaced, ["/app/?x=1"]);
  assert.deepEqual(t.envState.replaceStates, []);
});

test("#3 no key: header tap goes to the setup screen, never the store picker", async () => {
  const t = await started({ settings: { key: false, store: false } });
  t.ui.last("showSetupNeeded")[2].onScan();
  await flush();
  const pickers = t.ui.of("showStorePicker").length;
  t.ui.onChangeStore();
  await flush();
  assert.equal(t.ui.of("showStorePicker").length, pickers);
  assert.equal(t.ui.calls.at(-1)[0], "showSetupNeeded");
  assert.equal(typeof t.ui.last("showSetupNeeded")[2].onScan, "function", "and back to scanning from there");
  assert.equal(t.scanner.stops, 1, "camera stopped on the setup screen");
});

test("#3 store picker always has a way out, in every state", async () => {
  const t = setup({ settings: { store: false } });
  t.resolver.storesReply = { ok: false, message: "Khóa API Circa sai" };
  await t.c.start();
  await flush();
  const states = t.ui.of("showStorePicker");
  assert.ok(states.length >= 2);
  for (const s of states) {
    assert.equal(typeof s[3].onSettings, "function", "CÀI ĐẶT button in every state");
    assert.equal(typeof s[3].onBack, "function", "back button even without a store");
  }
  const last = t.ui.last("showStorePicker");
  last[3].onSettings();
  assert.equal(t.ui.of("openSettings").length, 1);
  last[3].onBack();
  assert.equal(t.ui.last("showSetupNeeded")[1].includes("Chưa cài đặt"), true);
});

test("#4 audio is unlocked on pointerup, touchend and click whenever it is not running", async () => {
  const t = await started();
  for (const type of ["pointerup", "touchend", "click"]) {
    assert.deepEqual(t.doc.opts[type], { capture: true, passive: true }, type);
  }
  t.doc.fire("pointerup");
  assert.equal(t.feedback.unlocks, 1);
  t.doc.fire("click");
  t.doc.fire("touchend");
  assert.equal(t.feedback.unlocks, 1, "running: nothing to do");
  t.feedback.audio = "interrupted";
  t.doc.fire("touchend");
  assert.equal(t.feedback.unlocks, 2, "an interrupted context is resumed on the next touch");
  t.feedback.audio = "suspended";
  t.doc.visibilityState = "hidden";
  t.doc.fire("visibilitychange");
  t.doc.visibilityState = "visible";
  t.doc.fire("visibilitychange");
  await flush();
  assert.equal(t.feedback.unlocks, 3, "tried again on return to visible");
});

test("#5 codes read behind a sheet or the TÌM ID form are ignored", async () => {
  const t = await started();
  const r = await scanProduct(t);
  t.ui.onPanelTap(r);
  await flush();
  assert.ok(t.ui.isDetailOpen());
  t.scanner.starts[0].args.onCode({ text: "OTHER" });
  await flush();
  assert.equal(t.resolver.calls.resolve.length, 1);
  assert.ok(t.ui.isDetailOpen(), "sheet not closed by a stray read");
  t.ui.closePopups();
  t.ui.setFindMode(true);
  t.scanner.starts[0].args.onCode({ text: "OTHER" });
  await flush();
  assert.equal(t.resolver.calls.resolve.length, 1);
  assert.equal(t.ui.findOn, true, "typed digits are not discarded");
  t.ui.onFindId("4751");
  await flush();
  assert.deepEqual(t.resolver.calls.resolve.at(-1), "4751");
  assert.equal(t.ui.findOn, false);
});

test("#6 a settings QR never reaches the screen", async () => {
  const t = await started();
  t.scanner.starts[0].args.onCode({ text: "RFIDCFG:SECRETKEY123" });
  await flush();
  assert.deepEqual(t.ui.last("renderLoading"), ["renderLoading", "QR cài đặt"]);
  t.resolver.pending.resolve[0].reject(new Error("net down"));
  await flush();
  const r = t.ui.last("renderResult")[1];
  assert.equal(r.input, "QR cài đặt");
  t.scanner.starts[0].args.onCode({ text: "RFIDCFG:SECRETKEY456" });
  await flush();
  t.resolver.pending.resolve[1].resolve(res({ status: CONFIG, source: "Đã lưu", input: "RFIDCFG:SECRETKEY456", code: "RFIDCFG:SECRETKEY456" }));
  await flush();
  assert.equal(JSON.stringify(t.ui.calls).includes("SECRETKEY"), false);
});

test("#7 a settings QR that switches store drops other-store numbers everywhere", async () => {
  const t = await started();
  const r = await scanProduct(t);
  t.resolver.pending.extra[0].resolve({ stock: stockOf("s1"), detail: null, error: null, tag: null });
  t.resolver.pending.nw[0].resolve({ stock: { found: true, warehouseId: "wh1", epcCount: 1, epcs: [] }, error: null });
  await flush();
  assert.equal(r.stock.storeId, "s1");
  const clears = t.resolver.calls.clear;
  t.scanner.starts[0].args.onCode({ text: "RFIDCFG:x" });
  await flush();
  t.settings.storeIdV = "s2";
  t.settings.nwWh = "wh2";
  t.resolver.pending.resolve.at(-1).resolve(res({ status: CONFIG, source: "Đã lưu" }));
  await flush();
  assert.equal(r.stock, null);
  assert.equal(r.nw, null);
  assert.ok(t.resolver.calls.clear > clears);
});

test("#8 clearing the settings drops lookups and extras still in flight", async () => {
  const t = await started();
  const r = await scanProduct(t);
  t.scanner.starts[0].args.onCode({ text: "LATE" });
  await flush();
  t.ui.onOpenSettings();
  const h = t.ui.last("openSettings")[2];
  h.onClear();
  h.onClear();
  await flush();
  const playsBefore = t.plays.length;
  t.resolver.pending.resolve.at(-1).resolve(res({ code: "LATE" }));
  t.resolver.pending.extra[0].resolve({ stock: stockOf("s1"), detail: null, error: null, tag: null });
  await flush();
  assert.equal(t.plays.length, playsBefore, "no beep on the setup screen");
  assert.deepEqual(t.ui.last("renderHistory")[1], []);
  assert.deepEqual(t.ui.last("renderHistory")[2], { thuong: 0, gap: 0, none: 0, other: 0 });
  assert.equal(t.ui.last("renderResult")[1], null);
  assert.equal(r.stockLoading, false);
  assert.equal(r.stock, null, "extras from before the clear are not applied");
});

test("#8 a queued scan that never started does not call the resolver after a clear", async () => {
  const t = await started();
  const { onCode } = t.scanner.starts[0].args;
  onCode({ text: "ONE" });
  onCode({ text: "TWO" });
  await flush();
  t.ui.onOpenSettings();
  const h = t.ui.last("openSettings")[2];
  h.onClear();
  h.onClear();
  await flush();
  t.resolver.pending.resolve[0].resolve(res({ code: "ONE" }));
  await flush();
  assert.deepEqual(t.resolver.calls.resolve, ["ONE"], "TWO is skipped");
});

test("#9 the zoom bar goes away with the camera and a late zoom answer does not bring it back", async () => {
  const t = await started({ zoom: { min: 1, max: 4 } });
  assert.equal(t.ui.last("setZoomControl")[1].value, 1);
  t.scanner.starts[0].args.onEnded();
  await flush();
  assert.equal(t.ui.last("setZoomControl")[1], null, "hidden when the camera ends");
  // A remembered 2x: the camera is asked to zoom when it starts, and answers late.
  const s = await started({ zoom: { min: 1, max: 4 }, slowZoom: true, settings: { prefs: { zoom: "2" } } });
  await flush();
  s.doc.visibilityState = "hidden";
  s.doc.fire("visibilitychange");
  await flush();
  s.scanner.zoomGate.resolve();
  await flush();
  const z = s.ui.of("setZoomControl");
  assert.equal(z.at(-1)[1], null, "stale setupZoom does not show the bar");
});

test("#11 a page restored from the back/forward cache restarts the camera", async () => {
  const t = await started();
  t.win.fire("pagehide");
  await flush();
  assert.equal(t.scanner.stops, 1);
  t.win.fire("pageshow", { persisted: false });
  await flush();
  assert.equal(t.scanner.starts.length, 1, "a normal load is not restarted twice");
  t.win.fire("pageshow", { persisted: true });
  await flush();
  assert.equal(t.scanner.starts.length, 2);
});

test("#11 a pasted setup link reloads the page; other hash changes are ignored", async () => {
  const hashes = { "#setup=abc": '{"circaKey":"x"}', "#other": null };
  const t = setup({ readSetupFragment: (h) => (h in hashes ? hashes[h] : null) });
  await t.c.start();
  await flush();
  t.envState.hash = "#other";
  t.win.fire("hashchange");
  assert.equal(t.envState.reloads, 0);
  t.envState.hash = "#setup=abc";
  t.win.fire("hashchange");
  assert.equal(t.envState.reloads, 1);
});

test("#11 an unreadable pasted link also reloads, so boot shows the message", async () => {
  const t = setup({ readSetupFragment: (h) => { if (h === "#bad") throw new Error("Link cài đặt không hợp lệ"); return null; } });
  await t.c.start();
  await flush();
  t.envState.hash = "#bad";
  t.win.fire("hashchange");
  assert.equal(t.envState.reloads, 1);
});

// ---- the real apply / wants functions of resolver.js, with real result objects

const realLogic = { applyExtra: R.applyExtra, applyNw: R.applyNw, applyParent: R.applyParent, wantsParent: R.wantsParent, isSetupCode: logic.isSetupCode };

test("real logic: stock of another store is dropped, store-less warehouses cleared, parent applied", async () => {
  const t = await started({ logic: realLogic });
  const r = await scanProduct(t);
  t.resolver.pending.extra[0].resolve({ stock: stockOf("OTHER"), detail: null, error: null, tag: null });
  t.resolver.pending.nw[0].resolve({ stock: null, error: "Kho này chưa có kho Nextwaves", setup: true });
  t.resolver.pending.parent[0].resolve({ run: { found: true, parentQr: "PQ" }, error: null });
  await flush();
  assert.equal(r.stock, null);
  assert.equal(r.stockLoading, false);
  assert.equal(r.nw, null);
  assert.equal(r.nwSetup, true);
  assert.equal(r.nwLoading, false);
  assert.equal(r.parentQr, "PQ");
  assert.equal(r.parentLoading, false);
});

test("real logic: wantsParent skips a misread, a thuocsi label and a product-id lookup", async () => {
  const t = await started({ logic: realLogic });
  await scanProduct(t, { status: ERROR, productId: -1, error: "x" }, "MISREAD");
  await scanProduct(t, { parentSelf: true, parentQr: "S" }, "SELF");
  await scanProduct(t, { code: null, byProductId: true }, "4751");
  assert.deepEqual(t.resolver.calls.parent, []);
});

test("real logic: a TAG_UNKNOWN result becomes a tag when the tag config arrives", async () => {
  const t = await started({ logic: realLogic });
  const r = await scanProduct(t, { status: TAG_UNKNOWN, tagType: null, rfidUnit: null, warning: "Chưa lấy được loại tem từ Circa, quét lại." });
  const cfg = Object.assign(C.TagConfig(), { productId: 5, typeTag: "temgap", configured: true, unitName: "lốc", global: true });
  t.resolver.pending.extra[0].resolve({ stock: stockOf("s1"), detail: null, error: null, tag: cfg });
  await flush();
  assert.equal(r.status, TEM_GAP);
  assert.equal(r.tagType, "temgap");
  assert.equal(r.warning, null);
  assert.equal(r.stock.storeId, "s1");
});

test("real logic: Circa answering without a tag type turns a tag into UNCONFIGURED", async () => {
  const t = await started({ logic: realLogic });
  const r = await scanProduct(t, { status: TEM_THUONG });
  const cfg = Object.assign(C.TagConfig(), { productId: 5, typeTag: null, configured: false });
  t.resolver.pending.extra[0].resolve({ stock: null, detail: null, error: null, tag: cfg });
  await flush();
  assert.equal(r.status, UNCONFIGURED);
  assert.ok(r.warning.startsWith("Product 5"));
});

// ---- tag configuration screen ("SỬA TEM")

const U_JSON = (id, name, master, code, rate, base, rfid) => '{"id":"' + id + '","unit":"' + name + '","base_unit":' + base
  + ',"convert_rate":' + rate.toFixed(1) + ',"code":"' + code + '","master_unit_code":"' + master + '","status":"ACTIVE","is_rfid_unit":' + rfid + "}";
const CFG_CLIENT = '{"success":true,"data":{"items":[{"product_id":2009922,"type_tag":"temthuong","configured":true,'
  + '"rfid_unit_code":"box","rfid_unit_name":"hộp","rfid_config_scope":"CUSTOMER","retail_units":['
  + U_JSON("d99933d6", "hộp", "box", "QwuBYMCJb", 1, true, true) + "," + U_JSON("657207f9", "lốc", "lot", "EBhVqLvUf", 4, false, false)
  + '],"rfid_unit_options":[]}]}}';
const CFG_SAVED = '{"success":true,"data":{"items":[{"product_id":2009922,"type_tag":"temgap","configured":true,'
  + '"rfid_unit_code":"lot","rfid_unit_name":"lốc","rfid_config_scope":"CUSTOMER","retail_units":['
  + U_JSON("d99933d6", "hộp", "box", "QwuBYMCJb", 1, true, false) + "," + U_JSON("657207f9", "lốc", "lot", "EBhVqLvUf", 4, false, true)
  + '],"rfid_unit_options":[]}]}}';
const CFG_GLOBAL = '{"success":true,"data":{"items":[{"product_id":2009922,"type_tag":"temgap","configured":true,'
  + '"rfid_unit_code":"lot","rfid_unit_name":"lốc","rfid_config_scope":"GLOBAL","retail_units":[],"rfid_unit_options":['
  + U_JSON("63adcb41", "lốc", "lot", "", 4, false, true) + "," + U_JSON("bcbf7663", "hộp", "box", "", 1, true, false) + "]}]}}";
const okReply = (value) => ({ ok: true, value, message: null, http: 200 });
const parsed = (json, global) => C.parseTagConfigs(json, global)[0];
const PID = 2009922;

function tagVm(t) { return t.ui.tagVm; }
function tagH(t) { return t.ui.tag.h; }

async function openTag(t, withResult) {
  const r = withResult === false ? null : await scanProduct(t, { productId: PID, productName: "Prospan", code: "TAGCODE" });
  t.c.openTagScreen(r);
  await flush();
  return r;
}

async function loaded(t, json) {
  t.resolver.tagPending.load.at(-1).resolve({ reply: okReply(parsed(json || CFG_CLIENT, false)), name: "Prospan", volumes: "Hộp 1 chai", ctx: { k: "ctx-1" } });
  await flush();
}

test("tag: opened from a result with a product it loads that product at once", async () => {
  const t = await started();
  const r = await openTag(t);
  assert.equal(t.ui.of("openTagConfig").length, 1);
  assert.deepEqual(t.resolver.tagCalls.load, [[PID, false, { name: "Prospan", volumes: null }]]);
  assert.equal(tagVm(t).status.text, "Đang tải cấu hình của sản phẩm " + PID + "…");
  assert.equal(tagVm(t).editor, null);
  await loaded(t);
  const e = tagVm(t).editor;
  assert.equal(e.pid, "Product ID " + PID);
  assert.equal(e.volumes, "Quy cách: Hộp 1 chai");
  assert.equal(e.current, "Hiện tại: Tem thường · hộp");
  assert.equal(tagVm(t).status.text, "");
  assert.ok(r);
});

test("tag: opened without a product it shows the search box only", async () => {
  const t = await started();
  await openTag(t, false);
  assert.equal(t.resolver.tagCalls.load.length, 0);
  assert.equal(tagVm(t).editor, null);
  assert.equal(tagVm(t).inputHint, "Product ID hoặc tên sản phẩm");
  const entry = await started();
  entry.ui.onEditTagTap();
  await flush();
  assert.equal(entry.ui.of("openTagConfig").length, 1, "SỬA TEM with nothing on the card");
  assert.equal(entry.resolver.tagCalls.load.length, 0);
});

test("tag: SỬA TEM and the detail popup open it for the shown product", async () => {
  const t = await started();
  await scanProduct(t, { productId: PID, productName: "Prospan", code: "C1" });
  t.ui.onEditTagTap();
  await flush();
  assert.equal(t.resolver.tagCalls.load.length, 1);
  t.ui.closePopups();
  const u = await started();
  const r = await scanProduct(u, { productId: PID, code: "C2" });
  u.ui.onPanelTap(r);
  await flush();
  assert.ok(u.ui.isDetailOpen());
  u.ui.last("openDetail")[2].onEditTag(r);
  await flush();
  assert.equal(u.ui.isDetailOpen(), false, "the detail popup is replaced");
  assert.equal(u.ui.of("openTagConfig").length, 1);
  assert.equal(u.resolver.tagCalls.load.length, 1);
});

test("tag: lookup kinds", async () => {
  const t = await started();
  await openTag(t, false);
  const h = tagH(t);
  h.onSubmit("  ");
  await flush();
  assert.equal(t.resolver.tagCalls.lookup.length, 0, "empty text is ignored");
  h.onSubmit("zzz");
  await flush();
  assert.deepEqual(t.resolver.tagCalls.lookup, ["zzz"]);
  assert.equal(tagVm(t).status.text, "Đang tìm “zzz”…");
  t.resolver.tagPending.lookup[0].resolve({ kind: "message", message: "Không tìm thấy sản phẩm nào cho “zzz”.", bad: true });
  await flush();
  assert.equal(tagVm(t).status.text, "Không tìm thấy sản phẩm nào cho “zzz”.");
  assert.equal(tagVm(t).status.bad, true);
  h.onSubmit("none");
  await flush();
  t.resolver.tagPending.lookup[1].resolve({ kind: "none" });
  await flush();
  assert.equal(tagVm(t).status.text, "");
  h.onSubmit("prospan");
  await flush();
  t.resolver.tagPending.lookup[2].resolve({ kind: "hits", text: "prospan", hits: [{ productId: 11, name: "A", volumes: "V1" }, { productId: 12, name: "B", volumes: null }] });
  await flush();
  assert.equal(tagVm(t).status.text, "2 sản phẩm. Chạm để chọn:");
  assert.equal(tagVm(t).hits.length, 2);
  h.onPickHit(1);
  await flush();
  assert.deepEqual(t.resolver.tagCalls.load.at(-1), [12, false, { name: "B", volumes: null }]);
  assert.equal(tagVm(t).hits, null);
  h.onSubmit("4751");
  await flush();
  t.resolver.tagPending.lookup[3].resolve({ kind: "product", productId: 4751, name: "N", volumes: "V" });
  await flush();
  assert.deepEqual(t.resolver.tagCalls.load.at(-1), [4751, false, { name: "N", volumes: "V" }]);
});

test("tag: a failed load can be repeated by touching the status", async () => {
  const t = await started();
  await openTag(t);
  t.resolver.tagPending.load[0].resolve({ reply: { ok: false, message: "Circa lỗi HTTP 500", http: 500 }, name: null, volumes: null });
  await flush();
  assert.equal(tagVm(t).status.text, "Circa lỗi HTTP 500\nBấm THỬ LẠI.");
  assert.equal(tagVm(t).status.retry, true);
  assert.equal(tagVm(t).status.bad, true);
  tagH(t).onRetry();
  await flush();
  assert.equal(t.resolver.tagCalls.load.length, 2);
  await loaded(t);
  assert.ok(tagVm(t).editor);
  t.resolver.tagPending.load.length = 0;
});

test("tag: a rejection from the resolver is shown, not thrown", async () => {
  const t = await started();
  await openTag(t);
  t.resolver.tagPending.load[0].reject(new Error("boom"));
  await flush();
  assert.ok(tagVm(t).status.text.includes("boom"));
  assert.equal(tagVm(t).status.retry, true);
});

test("tag: switching scope reloads the product in the other scope; Global is for CLIENT 1 only", async () => {
  const t = await started();
  await openTag(t);
  await loaded(t);
  tagH(t).onScope(true);
  await flush();
  assert.equal(t.resolver.tagCalls.load.at(-1)[1], true);
  assert.equal(tagVm(t).scope.global, true);
  assert.equal(tagVm(t).scope.band.text, "Đang sửa GLOBAL: mặc định cho mọi chuỗi");
  t.resolver.tagPending.load.at(-1).resolve({ reply: okReply(parsed(CFG_GLOBAL, true)), name: "Prospan", volumes: "Hộp 1 chai" });
  await flush();
  assert.equal(tagVm(t).editor.current, "Hiện tại: Tem gập · lốc");
  tagH(t).onScope(false);
  await flush();
  assert.equal(t.resolver.tagCalls.load.at(-1)[1], false);
  const o = await started({ settings: { clientId: 7 } });
  o.settings.circaClientId = () => 7;
  await openTag(o);
  assert.equal(tagVm(o).scope.showGlobal, false);
  const n = o.resolver.tagCalls.load.length;
  tagH(o).onScope(true);
  await flush();
  assert.equal(o.resolver.tagCalls.load.length, n, "no Global scope for another chain");
});

test("tag: type and unit picks make the screen dirty, LƯU follows, undo restores", async () => {
  const t = await started();
  await openTag(t);
  await loaded(t);
  assert.equal(tagVm(t).canSave, false);
  tagH(t).onPickType("temgap");
  assert.equal(tagVm(t).canSave, true);
  assert.equal(tagVm(t).editor.msg.text, "Sẽ đổi: Tem thường → Tem gập");
  tagH(t).onUndo();
  assert.equal(tagVm(t).canSave, false);
  assert.equal(tagVm(t).editor.msg, null);
  tagH(t).onPickUnit(1);
  assert.equal(tagVm(t).canSave, true);
  assert.deepEqual(tagVm(t).editor.units.map((u) => u.on), [false, true]);
  assert.equal(tagVm(t).editor.msg.text, "Sẽ đổi: hộp → lốc");
  tagH(t).onPickUnit(0);
  assert.equal(tagVm(t).canSave, false, "back to the stored unit: not dirty");
});

test("tag: LƯU stays off while the type or the unit is missing", async () => {
  const t = await started();
  await openTag(t);
  const none = C.parseTagConfigs('{"success":true,"data":{"items":[{"product_id":7,"type_tag":"","configured":false,"rfid_unit_code":"","rfid_unit_name":"","retail_units":['
    + U_JSON("u1", "hộp", "box", "", 1, true, false) + "]}]}}", false)[0];
  t.resolver.tagPending.load.at(-1).resolve({ reply: okReply(none), name: "N", volumes: null });
  await flush();
  tagH(t).onPickType("temgap");
  assert.equal(tagVm(t).editor.msg.text, "Chọn đơn vị RFID.");
  assert.equal(tagVm(t).canSave, false);
  tagH(t).onSave();
  await flush();
  assert.equal(t.resolver.tagCalls.save.length, 0);
  tagH(t).onPickUnit(0);
  assert.equal(tagVm(t).canSave, true);
});

test("tag: Client save goes straight through; the stored config is shown; closing refreshes the result", async () => {
  const t = await started();
  const r = await openTag(t);
  t.resolver.pending.extra.forEach((d) => d.resolve({ stock: null, detail: null, error: null, tag: null }));
  t.resolver.pending.nw.forEach((d) => d.resolve({ stock: null, error: null, setup: false }));
  t.resolver.pending.parent.forEach((d) => d.resolve({ run: null, error: null }));
  await flush();
  await loaded(t);
  tagH(t).onPickType("temgap");
  tagH(t).onPickUnit(1);
  const unit = t.ui.tag ? parsed(CFG_CLIENT, false).units[1] : null;
  tagH(t).onSave();
  await flush();
  assert.equal(t.ui.of("openTagConfig").length, 1);
  assert.deepEqual(t.resolver.tagCalls.save.map((c) => c.slice(0, 3)), [[PID, false, "temgap"]]);
  assert.equal(t.resolver.tagCalls.save[0][3].name, unit.name);
  assert.deepEqual(tagVm(t).editor.msg, { text: "Đang lưu…", kind: "info" });
  assert.equal(tagVm(t).canSave, false);
  t.resolver.tagPending.save[0].resolve(okReply(parsed(CFG_SAVED, false)));
  await flush();
  assert.deepEqual(tagVm(t).editor.msg, { text: "✓ Đã lưu Client 1: Tem gập · lốc.", kind: "ok" });
  assert.equal(tagVm(t).editor.current, "Hiện tại: Tem gập · lốc");
  assert.equal(tagVm(t).canSave, false);
  const before = t.resolver.calls.extra.length;
  tagH(t).onRequestClose();
  await flush();
  assert.equal(t.ui.tag, null, "sheet closed");
  assert.deepEqual(t.resolver.calls.extra.at(-1), [PID, true], "forced reload of the shown result");
  assert.ok(t.resolver.calls.extra.length > before);
  assert.ok(r);
});

test("tag: closing without any save does not reload the result", async () => {
  const t = await started();
  await openTag(t);
  await loaded(t);
  const n = t.resolver.calls.extra.length;
  tagH(t).onRequestClose();
  await flush();
  assert.equal(t.ui.tag, null);
  assert.equal(t.resolver.calls.extra.length, n);
});

test("tag: Global save asks first and passes global=true", async () => {
  const t = await started();
  await openTag(t);
  await loaded(t);
  tagH(t).onScope(true);
  await flush();
  t.resolver.tagPending.load.at(-1).resolve({ reply: okReply(parsed(CFG_GLOBAL, true)), name: "Prospan", volumes: null });
  await flush();
  tagH(t).onPickType("temthuong");
  tagH(t).onSave();
  await flush();
  assert.equal(t.resolver.tagCalls.save.length, 0, "not before the confirmation");
  assert.deepEqual(tagVm(t).confirm, {
    kind: "global", title: "Lưu cấu hình GLOBAL?",
    text: "Sản phẩm " + PID + ": Tem thường · lốc.\nÁp dụng cho mọi chuỗi chưa có cấu hình riêng.", ok: "Lưu Global", cancel: "Hủy",
  });
  tagH(t).onCancelConfirm();
  assert.equal(tagVm(t).confirm, null);
  assert.equal(t.resolver.tagCalls.save.length, 0);
  tagH(t).onSave();
  tagH(t).onConfirm();
  await flush();
  assert.equal(t.resolver.tagCalls.save.length, 1);
  assert.equal(t.resolver.tagCalls.save[0][1], true);
  assert.equal(tagVm(t).confirm, null);
  t.resolver.tagPending.save[0].resolve(okReply(parsed(CFG_GLOBAL, true)));
  await flush();
  assert.ok(tagVm(t).editor.msg.text.startsWith("✓ Đã lưu Global: "));
});

test("tag: a refused save (403) shows the key hint and keeps the selections", async () => {
  const t = await started();
  await openTag(t);
  await loaded(t);
  tagH(t).onPickType("temgap");
  tagH(t).onPickUnit(1);
  tagH(t).onSave();
  await flush();
  t.resolver.tagPending.save[0].resolve({ ok: false, http: 403, message: "Không có quyền.", value: null });
  await flush();
  const e = tagVm(t).editor;
  assert.deepEqual(e.msg, { text: "✗ CHƯA LƯU ĐƯỢC (HTTP 403): Không có quyền. Bấm LƯU để thử lại. Khóa trên máy này: Basic …abcd", kind: "bad" });
  assert.equal(e.thuongOn, false);
  assert.equal(e.gapOn, true);
  assert.deepEqual(e.units.map((u) => u.on), [false, true]);
  assert.equal(tagVm(t).canSave, true, "LƯU can be pressed again");
  tagH(t).onSave();
  await flush();
  assert.equal(t.resolver.tagCalls.save.length, 2);
  t.resolver.tagPending.save[1].resolve({ ok: false, http: 500, message: "Lỗi máy chủ.", value: null });
  await flush();
  assert.equal(tagVm(t).editor.msg.text, "✗ CHƯA LƯU ĐƯỢC (HTTP 500): Lỗi máy chủ. Bấm LƯU để thử lại.", "no key hint for other codes");
  tagH(t).onPickType("temthuong");
  assert.equal(tagVm(t).editor.msg.kind, "warn", "picking again clears the error");
});

test("tag: a save that throws never leaves the sheet stuck on Đang lưu", async () => {
  const t = await started();
  await openTag(t);
  await loaded(t);
  tagH(t).onPickType("temgap");
  tagH(t).onSave();
  await flush();
  t.resolver.tagPending.save[0].reject(new Error("kaboom"));
  await flush();
  assert.ok(tagVm(t).editor.msg.text.includes("kaboom"));
  assert.equal(tagVm(t).editor.saving, false);
});

test("tag: unsaved changes ask before closing, a new search and a scope switch", async () => {
  const t = await started();
  await openTag(t);
  await loaded(t);
  tagH(t).onPickType("temgap");
  tagH(t).onRequestClose();
  assert.deepEqual(tagVm(t).confirm, { kind: "discard", title: "", text: "Thay đổi của sản phẩm " + PID + " chưa lưu. Bỏ thay đổi?", ok: "Bỏ thay đổi", cancel: "Ở lại" });
  assert.ok(t.ui.tag, "still open");
  tagH(t).onCancelConfirm();
  assert.ok(t.ui.tag);
  assert.equal(tagVm(t).editor.gapOn, true, "selections kept after Ở lại");
  tagH(t).onSubmit("abc");
  await flush();
  assert.equal(t.resolver.tagCalls.lookup.length, 0);
  assert.equal(tagVm(t).confirm.kind, "discard");
  tagH(t).onConfirm();
  await flush();
  assert.deepEqual(t.resolver.tagCalls.lookup, ["abc"]);
  t.resolver.tagPending.lookup[0].resolve({ kind: "none" });
  await flush();
  // scope switch
  const u = await started();
  await openTag(u);
  await loaded(u);
  tagH(u).onPickUnit(1);
  tagH(u).onScope(true);
  await flush();
  assert.equal(tagVm(u).confirm.kind, "discard");
  assert.equal(u.resolver.tagCalls.load.length, 1);
  tagH(u).onConfirm();
  await flush();
  assert.equal(u.resolver.tagCalls.load.length, 2);
  assert.equal(u.resolver.tagCalls.load[1][1], true);
  // close with discard
  const w = await started();
  await openTag(w);
  await loaded(w);
  tagH(w).onPickType("temgap");
  tagH(w).onRequestClose();
  tagH(w).onConfirm();
  await flush();
  assert.equal(w.ui.tag, null);
});

test("tag: a slow load for a previous product never overwrites the current one", async () => {
  const t = await started();
  await openTag(t, false);
  const h = tagH(t);
  h.onSubmit("5");
  await flush();
  t.resolver.tagPending.lookup[0].resolve({ kind: "product", productId: 5, name: "Old", volumes: null });
  await flush();
  h.onSubmit("6");
  await flush();
  t.resolver.tagPending.lookup[1].resolve({ kind: "product", productId: 6, name: "New", volumes: null });
  await flush();
  assert.equal(t.resolver.tagCalls.load.length, 2);
  t.resolver.tagPending.load[1].resolve({ reply: okReply(parsed(CFG_CLIENT, false)), name: "New", volumes: null });
  await flush();
  assert.equal(tagVm(t).editor.pid, "Product ID 6");
  t.resolver.tagPending.load[0].resolve({ reply: okReply(parsed(CFG_GLOBAL, true)), name: "Old", volumes: null });
  await flush();
  assert.equal(tagVm(t).editor.pid, "Product ID 6", "stale answer ignored");
  assert.equal(tagVm(t).editor.name, "New");
});

test("tag: a slow search answer after a newer one is ignored", async () => {
  const t = await started();
  await openTag(t, false);
  const h = tagH(t);
  h.onSubmit("first");
  await flush();
  h.onSubmit("second");
  await flush();
  t.resolver.tagPending.lookup[1].resolve({ kind: "message", message: "second answer", bad: false });
  t.resolver.tagPending.lookup[0].resolve({ kind: "message", message: "first answer", bad: false });
  await flush();
  assert.equal(tagVm(t).status.text, "second answer");
});

test("tag: while saving, picks, scope, search and close are blocked", async () => {
  const t = await started();
  await openTag(t);
  await loaded(t);
  tagH(t).onPickType("temgap");
  tagH(t).onSave();
  await flush();
  const h = tagH(t);
  h.onPickType("temthuong");
  h.onPickUnit(1);
  h.onUndo();
  h.onScope(true);
  h.onSubmit("zzz");
  h.onRequestClose();
  h.onSave();
  await flush();
  assert.equal(t.resolver.tagCalls.save.length, 1);
  assert.equal(t.resolver.tagCalls.lookup.length, 0);
  assert.equal(t.resolver.tagCalls.load.length, 1);
  assert.equal(tagVm(t).editor.gapOn, true);
  assert.ok(t.ui.tag, "still open");
  t.resolver.tagPending.save[0].resolve(okReply(parsed(CFG_SAVED, false)));
  await flush();
  assert.equal(tagVm(t).editor.saving, false);
});

test("tag: without a key the sheet says so and offers nothing", async () => {
  const t = await started({ settings: { key: false, store: false } });
  t.ui.last("showSetupNeeded")[2].onScan();
  await flush();
  t.ui.onEditTagTap();
  await flush();
  assert.equal(t.ui.of("openTagConfig").length, 1);
  const vm = tagVm(t);
  assert.equal(vm.noKey, true);
  assert.equal(vm.status.text, "Chưa có khóa API Circa. Mở link cài đặt do quản lý gửi.");
  assert.equal(vm.editor, null);
  tagH(t).onSubmit("123");
  await flush();
  assert.equal(t.resolver.tagCalls.lookup.length, 0);
  assert.equal(t.resolver.tagCalls.load.length, 0);
});

test("tag: camera reads are ignored while the sheet is open", async () => {
  const t = await started();
  await openTag(t, false);
  t.scanner.starts[0].args.onCode({ text: "SOMETHING" });
  await flush();
  assert.equal(t.resolver.calls.resolve.length, 0);
});

// ---- tag screen: fix round

const CTX = { k: "ctx-1" };

async function tagReady(t, over) {
  const r = await openTag(t);
  t.resolver.tagPending.load.at(-1).resolve({ reply: okReply(parsed(CFG_CLIENT, false)), name: "Prospan", volumes: "Hộp 1 chai", ctx: CTX });
  await flush();
  return r;
}

async function settleExtras(t) {
  for (let i = 0; i < 3; i++) {
    t.resolver.pending.extra.forEach((d) => d.resolve({ stock: null, detail: null, error: null, tag: null }));
    t.resolver.pending.nw.forEach((d) => d.resolve({ stock: null, error: null, setup: false }));
    t.resolver.pending.parent.forEach((d) => d.resolve({ run: null, error: null }));
    await flush();
  }
}

test("tag #1: the save carries the ctx and the unit ids of both scopes", async () => {
  const t = await started();
  await tagReady(t);
  tagH(t).onPickType("temgap");
  tagH(t).onPickUnit(1);
  tagH(t).onSave();
  await flush();
  const [pid, global, type, unit, ctx] = t.resolver.tagCalls.save[0];
  assert.deepEqual([pid, global, type, unit.id, unit.name, ctx], [PID, false, "temgap", "657207f9", "lốc", CTX]);
  t.resolver.tagPending.save[0].resolve(okReply(parsed(CFG_SAVED, false)));
  await flush();
  tagH(t).onScope(true);
  await flush();
  t.resolver.tagPending.load.at(-1).resolve({ reply: okReply(parsed(CFG_GLOBAL, true)), name: "Prospan", volumes: null, ctx: { k: "ctx-2" } });
  await flush();
  tagH(t).onPickType("temthuong");
  tagH(t).onPickUnit(0);
  tagH(t).onSave();
  tagH(t).onConfirm();
  await flush();
  const g = t.resolver.tagCalls.save[1];
  assert.deepEqual([g[1], g[2], g[3].id, g[3].code, g[4]], [true, "temthuong", "bcbf7663", "box", { k: "ctx-2" }]);
});

test("tag #1: settings changed after the load: nothing is saved, the product is read again", async () => {
  const t = await started();
  await tagReady(t);
  tagH(t).onPickType("temgap");
  tagH(t).onPickUnit(1);
  t.resolver.ctxOk = false;
  tagH(t).onSave();
  await flush();
  assert.equal(t.resolver.tagCalls.save.length, 0);
  assert.equal(t.resolver.tagCalls.load.length, 2, "reloaded in the current settings");
  t.resolver.ctxOk = true;
  t.resolver.tagPending.load.at(-1).resolve({ reply: okReply(parsed(CFG_CLIENT, false)), name: "Prospan", volumes: null, ctx: { k: "new" } });
  await flush();
  assert.equal(tagVm(t).editor.msg.kind, "bad");
  assert.ok(tagVm(t).editor.msg.text.includes("Kho hoặc khóa trên máy đã đổi"));
  assert.equal(tagVm(t).canSave, false, "selections are Circa's again");
});

test("tag #1: settings changed: the Global card is not even raised", async () => {
  const t = await started();
  await tagReady(t);
  tagH(t).onScope(true);
  await flush();
  t.resolver.tagPending.load.at(-1).resolve({ reply: okReply(parsed(CFG_GLOBAL, true)), name: "Prospan", volumes: null, ctx: CTX });
  await flush();
  tagH(t).onPickType("temthuong");
  t.resolver.ctxOk = false;
  tagH(t).onSave();
  await flush();
  assert.equal(tagVm(t).confirm, null);
  assert.equal(t.resolver.tagCalls.save.length, 0);
  assert.equal(t.resolver.tagCalls.load.length, 3);
});

test("tag #1: SETTINGS_CHANGED from the save reply reloads and shows the resolver's message", async () => {
  const t = await started();
  await tagReady(t);
  tagH(t).onPickType("temgap");
  tagH(t).onPickUnit(1);
  tagH(t).onSave();
  await flush();
  t.resolver.tagPending.save[0].resolve({ ok: false, errorCode: "SETTINGS_CHANGED", message: "Cài đặt đổi giữa chừng, chưa gửi gì.", http: 0, value: null });
  await flush();
  assert.equal(t.resolver.tagCalls.load.length, 2);
  t.resolver.tagPending.load.at(-1).resolve({ reply: okReply(parsed(CFG_CLIENT, false)), name: "Prospan", volumes: null, ctx: { k: "new" } });
  await flush();
  assert.deepEqual(tagVm(t).editor.msg, { text: "Cài đặt đổi giữa chừng, chưa gửi gì.", kind: "bad" });
  assert.equal(tagVm(t).editor.msg.text.includes("CHƯA LƯU ĐƯỢC"), false);
});

test("tag #1: the client id is read live: GLOBAL goes away and a Global sheet falls back to Client", async () => {
  const t = await started();
  await tagReady(t);
  assert.equal(tagVm(t).scope.showGlobal, true);
  tagH(t).onScope(true);
  await flush();
  t.resolver.tagPending.load.at(-1).resolve({ reply: okReply(parsed(CFG_GLOBAL, true)), name: "Prospan", volumes: null, ctx: CTX });
  await flush();
  t.settings.clientIdV = 7;
  tagH(t).onPickType("temthuong");
  await flush();
  assert.equal(tagVm(t).scope.showGlobal, false);
  assert.equal(tagVm(t).scope.clientLabel, "CLIENT 7");
  assert.equal(tagVm(t).scope.global, false, "fell back to Client");
  assert.equal(t.resolver.tagCalls.load.at(-1)[1], false, "reloaded as Client");
  t.resolver.tagPending.load.at(-1).resolve({ reply: okReply(parsed(CFG_CLIENT, false)), name: "Prospan", volumes: null, ctx: CTX });
  await flush();
  tagH(t).onPickType("temgap");
  tagH(t).onPickUnit(1);
  tagH(t).onSave();
  await flush();
  t.resolver.tagPending.save.at(-1).resolve(okReply(parsed(CFG_SAVED, false)));
  await flush();
  assert.equal(tagVm(t).editor.msg.text, "✓ Đã lưu Client 7: Tem gập · lốc.");
});

test("tag #2: a queued scan answer while the sheet is open goes to history only, then shows after close", async () => {
  const t = await started();
  await scanProduct(t, { productId: 1, code: "FIRST" }, "FIRST");
  await settleExtras(t);
  t.scanner.starts[0].args.onCode({ text: "LATE" });
  await flush();
  t.c.openTagScreen(null);
  await flush();
  const late = res({ productId: 9, code: "LATE", productName: "Late" });
  t.resolver.pending.resolve.at(-1).resolve(late);
  await flush();
  assert.ok(t.ui.tag, "the sheet is still open");
  assert.equal(t.ui.of("renderResult").filter((c) => c[1] === late).length, 0, "no card behind the sheet");
  assert.deepEqual(t.plays, ["single"], "no beep");
  assert.equal(t.resolver.calls.extra.length, 1, "no loads for it yet");
  assert.equal(t.ui.last("renderHistory")[1][0], late, "but it is in the history");
  tagH(t).onRequestClose();
  await flush();
  assert.equal(t.ui.last("renderResult")[1], late, "the card shows it once the sheet is gone");
  assert.deepEqual(t.plays, ["single"]);
  assert.deepEqual(t.resolver.calls.extra.at(-1), [9, false]);
});

test("tag #2: a scan answer landing during a save does not close the sheet or hide the outcome", async () => {
  const t = await started();
  await scanProduct(t, { productId: 1, code: "FIRST" }, "FIRST");
  await settleExtras(t);
  t.scanner.starts[0].args.onCode({ text: "DURING" }); // read before the sheet opens
  await flush();
  const r = res({ productId: 1, code: "FIRST" });
  t.c.openTagScreen(r);
  await flush();
  t.resolver.tagPending.load.at(-1).resolve({ reply: okReply(parsed(CFG_CLIENT, false)), name: "N", volumes: null, ctx: CTX });
  await flush();
  tagH(t).onPickType("temgap");
  tagH(t).onPickUnit(1);
  tagH(t).onSave();
  await flush();
  const during = res({ productId: 2, code: "DURING", productName: "Other" });
  t.resolver.pending.resolve.at(-1).resolve(during);
  await flush();
  assert.ok(t.ui.tag, "sheet stays open while saving");
  assert.deepEqual(tagVm(t).editor.msg, { text: "Đang lưu…", kind: "info" });
  t.resolver.tagPending.save[0].resolve(okReply(parsed(CFG_SAVED, false)));
  await flush();
  assert.equal(tagVm(t).editor.msg.text, "✓ Đã lưu Client 1: Tem gập · lốc.", "the operator sees the outcome");
  assert.equal(t.ui.of("renderResult").filter((c) => c[1] === during).length, 0, "no card behind the sheet");
});

test("tag #2: closing is ignored while a save is in flight; reopening is refused", async () => {
  const t = await started();
  const r = await tagReady(t);
  tagH(t).onPickType("temgap");
  tagH(t).onPickUnit(1);
  tagH(t).onSave();
  await flush();
  tagH(t).onRequestClose();
  await flush();
  assert.ok(t.ui.tag, "close request ignored");
  assert.equal(tagVm(t).editor.msg.text, "Đang lưu…");
  const opens = t.ui.of("openTagConfig").length;
  t.c.openTagScreen(r);
  await flush();
  assert.equal(t.ui.of("openTagConfig").length, opens, "no second sheet during a pending save");
  assert.ok(t.ui.of("toast").length > 0);
  t.resolver.tagPending.save[0].resolve(okReply(parsed(CFG_SAVED, false)));
  await flush();
  t.c.openTagScreen(r);
  await flush();
  assert.equal(t.ui.of("openTagConfig").length, opens + 1, "allowed once the save settled");
  assert.equal(t.resolver.tagCalls.save.length, 1);
});

test("tag #2: a save that lands after the sheet was torn down still refreshes its product", async () => {
  const t = await started();
  await tagReady(t);
  await settleExtras(t);
  tagH(t).onPickType("temgap");
  tagH(t).onPickUnit(1);
  tagH(t).onSave();
  await flush();
  const before = t.resolver.calls.extra.length;
  t.ui.closePopups(); // e.g. the settings were cleared elsewhere
  await flush();
  t.resolver.tagPending.save[0].resolve(okReply(parsed(CFG_SAVED, false)));
  await flush();
  assert.deepEqual(t.resolver.calls.extra.at(-1), [PID, true]);
  assert.ok(t.resolver.calls.extra.length > before);
});

test("tag #2: the after-edit refresh runs after the late same-product scan became the card", async () => {
  const t = await started();
  await scanProduct(t, { productId: PID, code: "FIRST", productName: "Prospan" }, "FIRST");
  await settleExtras(t);
  t.scanner.starts[0].args.onCode({ text: "SAMEPRODUCT" }); // read before the sheet opens
  await flush();
  t.c.openTagScreen(null);
  await flush();
  tagH(t).onSubmit("5");
  await flush();
  t.resolver.tagPending.lookup.at(-1).resolve({ kind: "product", productId: PID, name: "Prospan", volumes: null });
  await flush();
  t.resolver.tagPending.load.at(-1).resolve({ reply: okReply(parsed(CFG_CLIENT, false)), name: "Prospan", volumes: null, ctx: CTX });
  await flush();
  const late = res({ productId: PID, code: "SAMEPRODUCT", productName: "Prospan", tagType: "temthuong" });
  t.resolver.pending.resolve.at(-1).resolve(late);
  await flush();
  tagH(t).onPickType("temgap");
  tagH(t).onPickUnit(1);
  tagH(t).onSave();
  await flush();
  t.resolver.tagPending.save.at(-1).resolve(okReply(parsed(CFG_SAVED, false)));
  await flush();
  tagH(t).onRequestClose();
  await flush();
  assert.equal(t.ui.last("renderResult")[1], late, "card is the newest result");
  assert.equal(late.stockLoading, true, "and it is the one being refreshed");
  assert.deepEqual(t.resolver.calls.extra.at(-1), [PID, true]);
  assert.equal(t.resolver.calls.extra.filter((c) => c[1] === false).length, 1, "no second, unforced read for the card");
});

test("tag #3: an uncertain save says so, reads the product again and reports what Circa holds", async () => {
  for (const received of [true, false]) {
    const t = await started();
    await tagReady(t);
    await settleExtras(t);
    tagH(t).onPickType("temgap");
    tagH(t).onPickUnit(1);
    tagH(t).onSave();
    await flush();
    t.resolver.tagPending.save[0].resolve({ ok: false, uncertain: true, http: 0, message: "Hết thời gian chờ", value: null });
    await flush();
    assert.equal(tagVm(t).status.text, "? CHƯA RÕ ĐÃ LƯU HAY CHƯA: Hết thời gian chờ. Đang đọc lại cấu hình trên Circa…");
    assert.equal(tagVm(t).status.warn, true);
    assert.equal(t.resolver.tagCalls.load.length, 2, "same scope reloaded");
    assert.equal(t.resolver.tagCalls.load[1][1], false);
    t.resolver.tagPending.load.at(-1).resolve({ reply: okReply(parsed(received ? CFG_SAVED : CFG_CLIENT, false)), name: "Prospan", volumes: null, ctx: CTX });
    await flush();
    const msg = tagVm(t).editor.msg;
    if (received) assert.deepEqual(msg, { text: "✓ Circa đã nhận: Tem gập · lốc.", kind: "ok" });
    else assert.deepEqual(msg, { text: "Circa chưa nhận thay đổi. Chọn lại rồi bấm LƯU.", kind: "warn" });
    assert.equal(tagVm(t).canSave, false, "selections are what Circa holds");
    assert.equal(JSON.stringify(tagVm(t)).includes("CHƯA LƯU ĐƯỢC"), false);
    const n = t.resolver.calls.extra.length;
    tagH(t).onRequestClose();
    await flush();
    assert.deepEqual(t.resolver.calls.extra.at(-1), [PID, true], "counts as edited either way");
    assert.ok(t.resolver.calls.extra.length > n);
  }
});

test("tag #4: behind a confirmation card every other handler is inert", async () => {
  const t = await started();
  await tagReady(t);
  tagH(t).onScope(true);
  await flush();
  t.resolver.tagPending.load.at(-1).resolve({ reply: okReply(parsed(CFG_GLOBAL, true)), name: "Prospan", volumes: null, ctx: CTX });
  await flush();
  tagH(t).onPickType("temthuong");
  tagH(t).onSave();
  assert.equal(tagVm(t).confirm.kind, "global");
  const loads = t.resolver.tagCalls.load.length;
  const h = tagH(t);
  h.onUndo();
  h.onPickType("temgap");
  h.onPickUnit(1);
  h.onScope(false);
  h.onSubmit("zzz");
  h.onRetry();
  h.onSave();
  await flush();
  assert.equal(tagVm(t).editor.thuongOn, true, "undo and picks did nothing");
  assert.equal(t.resolver.tagCalls.lookup.length, 0);
  assert.equal(t.resolver.tagCalls.load.length, loads);
  assert.equal(tagVm(t).scope.global, true);
  h.onRequestClose();
  assert.equal(tagVm(t).confirm, null, "Escape / close only dismisses the card");
  assert.ok(t.ui.tag, "the sheet stays");
  assert.equal(t.resolver.tagCalls.save.length, 0);
});

test("tag #4: the confirmation re-checks everything and otherwise saves nothing", async () => {
  const mutations = {
    "scope changed behind the card": (st) => { st.global = false; },
    "type no longer chosen": (st) => { st.selType = null; },
    "unit no longer chosen": (st) => { st.selUnit = null; },
    "other product": (st) => { st.pid = 99; },
    "not dirty any more": (st) => { st.selType = st.cfg.typeTag; st.selUnit = C.selectedUnit(st.cfg); },
    "context gone": () => { /* set below */ },
  };
  for (const [name, mutate] of Object.entries(mutations)) {
    const t = await started();
    await tagReady(t);
    tagH(t).onScope(true);
    await flush();
    t.resolver.tagPending.load.at(-1).resolve({ reply: okReply(parsed(CFG_GLOBAL, true)), name: "Prospan", volumes: null, ctx: CTX });
    await flush();
    tagH(t).onPickType("temthuong");
    tagH(t).onSave();
    assert.equal(tagVm(t).confirm.kind, "global", name);
    mutate(t.c.tagScreen.state());
    if (name === "context gone") t.resolver.ctxOk = false;
    tagH(t).onConfirm();
    await flush();
    assert.equal(t.resolver.tagCalls.save.length, 0, name);
    assert.equal(tagVm(t).confirm, null, name + ": card closed");
  }
});

test("tag #5: every history row of the product is refreshed with one forced tag read; unreadable tags become TAG_UNKNOWN", async () => {
  const t = await started({ logic: realLogic });
  const a = await scanProduct(t, { productId: PID, code: "A1", productName: "P" }, "A1");
  await settleExtras(t);
  const b = await scanProduct(t, { productId: PID, code: "A2", productName: "P" }, "A2");
  await settleExtras(t);
  const other = await scanProduct(t, { productId: 777, code: "O1", productName: "Other" }, "O1");
  await settleExtras(t);
  const c = await scanProduct(t, { productId: PID, code: "A3", productName: "P" }, "A3");
  await settleExtras(t);
  t.c.openTagScreen(c);
  await flush();
  t.resolver.tagPending.load.at(-1).resolve({ reply: okReply(parsed(CFG_CLIENT, false)), name: "P", volumes: null, ctx: CTX });
  await flush();
  tagH(t).onPickType("temgap");
  tagH(t).onPickUnit(1);
  tagH(t).onSave();
  await flush();
  t.resolver.tagPending.save[0].resolve(okReply(parsed(CFG_SAVED, false)));
  await flush();
  const calls = t.resolver.calls.extra.length;
  tagH(t).onRequestClose();
  await flush();
  assert.equal(t.resolver.calls.extra.length, calls + 1, "one read for all rows");
  assert.deepEqual(t.resolver.calls.extra.at(-1), [PID, true]);
  t.resolver.pending.extra.at(-1).resolve({ stock: null, detail: null, error: null, tag: parsed(CFG_SAVED, false) });
  await flush();
  for (const r of [a, b, c]) assert.equal(r.status, TEM_GAP, r.code);
  assert.equal(other.status, TEM_THUONG);
  // second round: the read fails
  t.c.openTagScreen(c);
  await flush();
  t.resolver.tagPending.load.at(-1).resolve({ reply: okReply(parsed(CFG_SAVED, false)), name: "P", volumes: null, ctx: CTX });
  await flush();
  tagH(t).onPickType("temthuong");
  tagH(t).onPickUnit(0);
  tagH(t).onSave();
  await flush();
  t.resolver.tagPending.save.at(-1).resolve(okReply(parsed(CFG_CLIENT, false)));
  await flush();
  tagH(t).onRequestClose();
  await flush();
  t.resolver.pending.extra.at(-1).resolve({ stock: null, detail: null, error: "Circa lỗi HTTP 500", tag: null });
  await flush();
  for (const r of [a, b, c]) {
    assert.equal(r.status, TAG_UNKNOWN, r.code);
    assert.equal(r.warning, "Chưa lấy được loại tem từ Circa, quét lại.");
  }
  assert.equal(other.status, TEM_THUONG);
});

test("tag #6: a pasted setup link never enters the view model", async () => {
  const t = await started();
  await openTag(t, false);
  tagH(t).onSubmit("RFIDCFG:SECRETLINK");
  await flush();
  assert.equal(t.resolver.tagCalls.lookup.length, 0);
  assert.equal(tagVm(t).status.text, "Đây là QR cài đặt. Quay về màn quét rồi quét lại mã này.");
  assert.equal(tagVm(t).status.bad, true);
  assert.equal(JSON.stringify(t.ui.calls.filter((c) => c[0].includes("TagConfig"))).includes("SECRETLINK"), false);
});

test("tag #7: the retry wording names the control that retries", async () => {
  const t = await started();
  await openTag(t);
  t.resolver.tagPending.load[0].resolve({ reply: { ok: false, message: "Mất mạng", http: 0 }, name: null, volumes: null });
  await flush();
  assert.equal(tagVm(t).status.text, "Mất mạng\nBấm THỬ LẠI.");
});

// ---- the screen through the real resolver and circa.js (fake fetch only)

const realReady = typeof R.createResolver(createSettings(null), { fetch: async () => { throw new Error("x"); } }).tagContextCurrent === "function";

test("tag #8: real resolver + circa.js: the PUT of a Client save and of a Global save", {
  todo: realReady ? false : "resolver.js has no tagContextCurrent / ctx yet (data side not landed); the test is complete and runs as soon as it does",
}, async () => {
  const settings = createSettings(null);
  settings.applyConfig('{"circaKey":"Basic abc","storeId":"s1","storeCode":"P1","storeName":"K","clientId":1}');
  const seen = [];
  const fetch = async (url, init) => {
    const u = String(url);
    seen.push({ url: u, method: (init && init.method) || "GET", headers: init && init.headers, body: init && init.body });
    const global = u.includes("/rfid-tag-type") && !u.includes("client-rfid") || u.includes("/rfid-tag-types/");
    const list = u.includes("/list");
    const json = list ? (global ? CFG_GLOBAL : CFG_CLIENT) : (global ? CFG_GLOBAL : CFG_SAVED);
    return new Response(json, { status: 200 });
  };
  const resolver = R.createResolver(settings, { fetch, sleep: async () => {} });
  const ui = makeUi();
  const screen = createTagScreen({ ui, settings, resolver, circa: C, onClosed: () => {} });
  screen.open({ productId: PID, name: "Prospan", volumes: "V" });
  await flush(30);
  screen.handlers.onPickType("temgap");
  screen.handlers.onPickUnit(1);
  screen.handlers.onSave();
  await flush(30);
  const put = seen.filter((s) => s.method === "PUT");
  assert.equal(put.length, 1);
  assert.ok(put[0].url.endsWith("/v1/product/admin/" + PID + "/client-rfid-tag-type"), put[0].url);
  assert.equal(put[0].headers["X-Client-Id"], "1");
  assert.equal(put[0].body, '{"product_id":' + PID + ',"type_tag":"temgap","rfid_unit_id":"657207f9"}');
  screen.handlers.onScope(true);
  await flush(30);
  screen.handlers.onPickType("temthuong");
  screen.handlers.onPickUnit(0);
  screen.handlers.onSave();
  screen.handlers.onConfirm();
  await flush(30);
  const puts = seen.filter((s) => s.method === "PUT");
  assert.equal(puts.length, 2);
  assert.ok(puts[1].url.endsWith("/v1/product/admin/" + PID + "/rfid-tag-type"), puts[1].url);
  assert.equal(puts[1].headers["X-Client-Id"], "1");
  assert.equal(puts[1].body, '{"product_id":' + PID + ',"type_tag":"temthuong","rfid_unit_code":"box","rfid_unit_name":"hộp"}');
});

// ---- products that get no RFID label

function listOf(ids) {
  return { contains: (id) => ids.indexOf(Number(id)) >= 0, infoLabel: () => ids.length + " SP · cập nhật 15/12/2026" };
}

test("no tag: its own beep, a buzz, its own counter; stock, NW and parent still load", async () => {
  const t = await started();
  const r = await scanProduct(t, { status: NO_TAG, tagType: null, rfidUnit: null, tagSource: "Danh sách không dán tem · cập nhật 15/12/2026" });
  assert.deepEqual(t.plays, ["triple"]);
  assert.equal(t.nav.vibes.length, 1);
  assert.deepEqual(t.ui.last("renderHistory")[2], { thuong: 0, gap: 0, none: 1, other: 0 });
  assert.equal(t.ui.last("renderResult")[1], r);
  assert.deepEqual(t.resolver.calls.extra, [[5, false]]);
  assert.deepEqual(t.resolver.calls.nw, [[5, false]]);
  assert.deepEqual(t.resolver.calls.parent, [["CODE1", false]]);
  t.ui.onClearHistory();
  assert.deepEqual(t.ui.last("renderHistory")[2], { thuong: 0, gap: 0, none: 0, other: 0 });
});

test("no tag: LÀM MỚI with the real logic keeps KHÔNG DÁN TEM whatever Circa's configuration says", async () => {
  const t = await started({ logic: realLogic });
  const r = await scanProduct(t, { status: NO_TAG, tagType: null, rfidUnit: null, tagSource: "Danh sách không dán tem" });
  const cfg = Object.assign(C.TagConfig(), { productId: 5, typeTag: "temgap", configured: true, unitName: "lốc", global: true });
  t.resolver.pending.extra[0].resolve({ stock: stockOf("s1"), detail: null, error: null, tag: cfg });
  await flush();
  assert.equal(r.status, NO_TAG);
  assert.equal(r.tagType, null);
  assert.equal(r.rfidUnit, null);
  assert.equal(r.stock.storeId, "s1", "the stock of the refresh is applied");
  t.ui.onRefresh(r);
  await flush();
  t.resolver.pending.extra.at(-1).resolve({ stock: stockOf("s1"), detail: null, error: null, tag: cfg });
  await flush();
  assert.equal(r.status, NO_TAG);
});

test("no tag: after a save on the tag screen the rows of that product are not marked CHƯA RÕ or re-tagged", async () => {
  const t = await started({ logic: realLogic });
  const r = await openTag(t);
  r.status = NO_TAG;
  r.tagType = null;
  r.rfidUnit = null;
  t.resolver.pending.extra.forEach((d) => d.resolve({ stock: null, detail: null, error: null, tag: null }));
  t.resolver.pending.nw.forEach((d) => d.resolve({ stock: null, error: null, setup: false }));
  t.resolver.pending.parent.forEach((d) => d.resolve({ run: null, error: null }));
  await flush();
  await loaded(t);
  tagH(t).onPickType("temgap");
  tagH(t).onPickUnit(1);
  tagH(t).onSave();
  await flush();
  t.resolver.tagPending.save[0].resolve(okReply(parsed(CFG_SAVED, false)));
  await flush();
  tagH(t).onRequestClose();
  await flush();
  assert.deepEqual(t.resolver.calls.extra.at(-1), [PID, true]);
  // Circa could not be read: a tag row would become CHƯA RÕ, this one stays as the list says.
  t.resolver.pending.extra.at(-1).resolve({ stock: null, detail: null, error: "Circa lỗi HTTP 500", tag: null });
  await flush();
  assert.equal(r.status, NO_TAG);
  assert.equal(r.warning, null);
  // And when Circa answers with the saved tag type it is not applied either.
  t.ui.onRefresh(r);
  await flush();
  t.resolver.pending.extra.at(-1).resolve({ stock: null, detail: null, error: null, tag: parsed(CFG_SAVED, false) });
  await flush();
  assert.equal(r.status, NO_TAG);
  assert.equal(r.tagType, null);
});

test("no tag: the tag screen says a product is on the list and still lets it be saved", async () => {
  const t = await started({ noTag: listOf([PID]) });
  await openTag(t);
  await loaded(t);
  const vm = tagVm(t);
  assert.equal(vm.status.text, "Sản phẩm này nằm trong danh sách không dán tem RFID. App vẫn báo KHÔNG DÁN TEM dù cấu hình ở đây là gì.");
  assert.equal(vm.status.warn, true);
  assert.equal(vm.status.bad, false);
  assert.equal(vm.status.retry, false);
  assert.notEqual(vm.editor, null);
  tagH(t).onPickType("temgap");
  tagH(t).onPickUnit(1);
  assert.equal(tagVm(t).canSave, true);
  const other = await started({ noTag: listOf([1]) });
  await openTag(other);
  await loaded(other);
  assert.equal(tagVm(other).status.text, "", "no note for a product that is not on the list");
});

test("no tag: the settings sheet shows how many products the list holds", async () => {
  const t = await started({ noTag: listOf([1, 2, 3]) });
  t.ui.onOpenSettings();
  await flush();
  const vm = t.ui.last("openSettings")[1];
  assert.deepEqual(vm.rows.find((x) => x.label === "DS không dán tem"), { label: "DS không dán tem", value: "3 SP · cập nhật 15/12/2026" });
  const plain = await started();
  plain.ui.onOpenSettings();
  await flush();
  assert.equal(plain.ui.last("openSettings")[1].rows.some((x) => x.label === "DS không dán tem"), false);
});
