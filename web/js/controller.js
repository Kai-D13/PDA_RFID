// App controller: wires the screens (dom.js ui) to the lookup logic (resolver), the camera
// (scanner.js) and the settings. Everything is injected so it can run in Node with fakes.
// The Java source of truth is MainActivity.java (handleScan, show, loadExtra, loadNw, loadParent).
import { clean as cleanCode } from "./qrparser.js";
import { LookupResult, ERROR, CONFIG, TAG_UNKNOWN, NO_TAG, hasProduct } from "./result.js";
import { label as storeLabelOf } from "./circa.js";
import * as circaModule from "./circa.js";
import {
  cardView, headerView, stockHistoryView, countScan, cameraErrorView, setupDoneView, settingsView,
  tagScreenView, tagDirty, displayName,
  SETUP_NEEDED, SCAN_HINT, LOCKDOWN_TEXT, MAX_HISTORY, NO_TAG_NOTE,
} from "./view.js";

/** Same as Resolver.STOCK_TTL_MS: stock younger than this is not reloaded when a popup opens. */
export const STOCK_TTL_MS = 60000;

function msg(e) {
  return e && e.message ? e.message : String(e);
}

/** Text of a result whose tag type could not be read (same as resolver.js). */
const TAG_UNKNOWN_TEXT = "Chưa lấy được loại tem từ Circa, quét lại.";
const SETTINGS_CHANGED_TEXT = "Kho hoặc khóa trên máy đã đổi từ lúc mở sản phẩm này. Đã tải lại cấu hình, kiểm tra rồi lưu lại.";

/**
 * The "Quản lý tem RFID" sheet (TagConfigActivity.java): state machine behind it. The state is one
 * plain object, tagScreenView() turns it into what dom.js draws, dom.js only forwards taps.
 * deps: { ui, settings, resolver, circa (module with sameUnit / selectedUnit / ...),
 *         isSetupCode(raw), onClosed(pids): the sheet is gone, pids = products saved meanwhile,
 *         noTag (optional, notag.js): products on its list get a note, saving stays possible }
 */
export function createTagScreen(deps) {
  const { ui, settings, resolver, circa } = deps;
  const isSetupCode = deps.isSetupCode || (() => false);
  const noTag = deps.noTag || null;
  let st = null;
  let generation = 0; // bumped by every load / search so a slow answer for something else is dropped
  let pendingThen = null; // what a discard confirmation runs when accepted
  const touched = new Set(); // products saved (or maybe saved): refreshed once the sheet is gone
  let isOpen = false;
  let pendingSave = null; // the state whose save is in flight

  function fresh() {
    return {
      hasKey: settings.hasCircaKey(),
      clientId: settings.circaClientId(),
      global: false,
      pid: -1,
      name: null,
      volumes: null,
      cfg: null,
      ctx: null,
      selType: null,
      selUnit: null,
      saving: false,
      saveError: null,
      savedMsg: null,
      notice: null,
      status: { text: "", bad: false, retry: false, warn: false },
      hits: null,
      confirm: null,
      closed: false,
    };
  }

  /** The key and the chain are read live: another tab or a settings QR may have changed them. */
  function sync(s) {
    s.clientId = settings.circaClientId();
    s.hasKey = settings.hasCircaKey();
  }

  const render = () => {
    if (!isOpen || !st) return;
    sync(st);
    ui.updateTagConfig(tagScreenView(st, circa));
  };
  const dirty = () => tagDirty(st, circa);
  const setStatus = (text, bad, retry, warn) => { st.status = { text: text || "", bad: !!bad, retry: !!retry, warn: !!warn }; };
  const hideMsg = () => { st.saveError = null; st.savedMsg = null; st.notice = null; };

  function clearProduct() {
    st.pid = -1;
    st.name = null;
    st.volumes = null;
    st.cfg = null;
    st.ctx = null;
    st.selType = null;
    st.selUnit = null;
    st.hits = null;
    st.confirm = null;
    pendingThen = null;
    hideMsg();
  }

  /** The device's chain changed under an open Global sheet: back to Client, read again. True if so. */
  function liveCheck() {
    sync(st);
    if (st.global && st.clientId !== 1 && !st.saving) {
      st.global = false;
      st.confirm = null;
      pendingThen = null;
      if (st.pid >= 0) load();
      else render();
      return true;
    }
    return false;
  }

  /** Runs `then` at once, or after the operator agrees to drop unsaved choices. */
  function confirmDiscard(then) {
    if (!dirty()) {
      then();
      return;
    }
    pendingThen = then;
    st.confirm = { kind: "discard" };
    render();
  }

  /** Reads the configuration of the product in the current scope. opts: { status, onLoaded(cfg) }. */
  async function load(opts) {
    const o = opts || {};
    const gen = ++generation;
    const pid = st.pid;
    const global = st.global;
    // Whatever card was open belongs to the configuration being replaced.
    st.confirm = null;
    pendingThen = null;
    st.cfg = null;
    st.ctx = null;
    st.selType = null;
    st.selUnit = null;
    if (o.status) setStatus(o.status, false, false, true);
    else setStatus("Đang tải cấu hình của sản phẩm " + pid + "…", false, false, false);
    render();
    const known = st.name != null || st.volumes != null ? { name: st.name, volumes: st.volumes } : null;
    let ans;
    try {
      ans = await resolver.loadTagConfig(pid, global, known);
    } catch (e) {
      ans = { reply: { ok: false, message: "Lỗi trong app: " + e + "." }, name: null, volumes: null };
    }
    if (gen !== generation) return;
    if (!ans.reply.ok) {
      setStatus(ans.reply.message + "\nBấm THỬ LẠI.", true, true, false);
      render();
      return;
    }
    if (st.name == null) st.name = ans.name == null ? null : ans.name;
    if (st.volumes == null) st.volumes = ans.volumes == null ? null : ans.volumes;
    st.cfg = ans.reply.value;
    st.ctx = ans.ctx === undefined ? null : ans.ctx;
    st.selType = st.cfg.typeTag;
    st.selUnit = circa.selectedUnit(st.cfg);
    // On the list of products without a label: say so, the scan screen will not follow this configuration.
    if (noTag !== null && noTag.contains(pid)) setStatus(NO_TAG_NOTE, false, false, true);
    else setStatus("", false, false, false);
    if (o.onLoaded) o.onLoaded(st.cfg);
    render();
  }

  function openProduct(pid, name, volumes) {
    clearProduct();
    st.pid = pid;
    st.name = name == null ? null : name;
    st.volumes = volumes == null ? null : volumes;
    return load();
  }

  async function lookup(raw) {
    const text = cleanCode(raw);
    const gen = ++generation;
    clearProduct();
    setStatus("Đang tìm “" + text + "”…", false, false, false);
    render();
    let ans;
    try {
      ans = await resolver.tagLookup(raw);
    } catch (e) {
      ans = { kind: "message", message: "Lỗi khi tìm: " + e, bad: true };
    }
    if (gen !== generation) return;
    if (ans.kind === "product") {
      await openProduct(ans.productId, ans.name, ans.volumes);
    } else if (ans.kind === "hits") {
      // Always a list, even with one hit: the scan could not be identified, so the operator picks.
      st.hits = ans.hits;
      setStatus(ans.hits.length + " sản phẩm. Chạm để chọn:", false, false, false);
      render();
    } else if (ans.kind === "message") {
      setStatus(ans.message, !!ans.bad, false, false);
      render();
    } else {
      setStatus("", false, false, false);
      render();
    }
  }

  /** The device's settings changed since the load: nothing was (or will be) sent; read it again. */
  function settingsChanged(message) {
    const text = message || SETTINGS_CHANGED_TEXT;
    return load({ onLoaded: () => { st.saveError = text; } });
  }

  const ctxCurrent = () => resolver.tagContextCurrent(st.ctx);

  async function doSave() {
    const s = st; // this save only ever touches its own sheet state
    if (!s.cfg || s.saving) return;
    s.saving = true;
    pendingSave = s;
    const gen = generation;
    const pid = s.pid;
    const scope = s.global;
    const type = s.selType;
    const unit = s.selUnit;
    const before = s.cfg;
    const ctx = s.ctx;
    s.saveError = null;
    s.savedMsg = null;
    s.notice = null;
    render();
    let reply;
    try {
      reply = await resolver.saveTagConfig(pid, scope, type, unit, ctx);
    } catch (e) {
      // Never leave the sheet stuck on "Đang lưu…" without saying why.
      reply = { ok: false, http: 0, message: "Lỗi trong app: " + e + "." };
    }
    s.saving = false;
    if (pendingSave === s) pendingSave = null;
    // A save that may have reached Circa counts as an edit even when nobody is looking.
    if (reply.ok || reply.uncertain) touched.add(pid);
    if (s.closed) {
      flushTouched();
      return;
    }
    if (s !== st || gen !== generation) {
      render();
      return;
    }
    if (reply.errorCode === "SETTINGS_CHANGED") {
      settingsChanged(reply.message);
      return;
    }
    if (!reply.ok && reply.uncertain) {
      load({
        status: "? CHƯA RÕ ĐÃ LƯU HAY CHƯA: " + reply.message + ". Đang đọc lại cấu hình trên Circa…",
        onLoaded: (cfg) => {
          const got = String(cfg.typeTag).toLowerCase() === String(type).toLowerCase() && circa.sameUnit(circa.selectedUnit(cfg), unit);
          if (got) st.savedMsg = "✓ Circa đã nhận: " + circa.tagLine(cfg.typeTag, circa.unitLabel(cfg)) + ".";
          else st.notice = "Circa chưa nhận thay đổi. Chọn lại rồi bấm LƯU.";
        },
      });
      return;
    }
    if (!reply.ok) {
      s.saveError = "✗ CHƯA LƯU ĐƯỢC" + (reply.http > 0 ? " (HTTP " + reply.http + ")" : "") + ": " + reply.message + " Bấm LƯU để thử lại."
        + (reply.http === 401 || reply.http === 403 ? " Khóa trên máy này: " + settings.circaKeyHint() : "");
      render();
      return;
    }
    const saved = reply.value;
    // The answer normally carries the units; keep the old list if it does not.
    if (!saved.units || saved.units.length === 0) {
      saved.units = [];
      for (const u of before.units) {
        u.selected = circa.sameUnit(u, unit);
        saved.units.push(u);
      }
    }
    s.cfg = saved;
    s.selType = saved.typeTag;
    s.selUnit = circa.selectedUnit(saved);
    s.savedMsg = "✓ Đã lưu " + (scope ? "Global" : "Client " + settings.circaClientId()) + ": "
      + circa.tagLine(saved.typeTag, circa.unitLabel(saved)) + ".";
    render();
  }

  function askSave() {
    if (!st.cfg || st.saving || st.confirm) return;
    if (liveCheck()) return;
    if (!dirty() || st.selType == null || st.selUnit == null) return;
    if (!ctxCurrent()) {
      settingsChanged();
      return;
    }
    if (!st.global) {
      doSave();
      return;
    }
    st.confirm = { kind: "global", pid: st.pid, global: true, type: st.selType, unit: st.selUnit };
    render();
  }

  function close() {
    ui.closeTagConfig();
  }

  function flushTouched() {
    const pids = Array.from(touched);
    touched.clear();
    if (pids.length > 0 && deps.onClosed) deps.onClosed(pids);
  }

  function closed() {
    if (!isOpen) return;
    isOpen = false;
    generation++; // late loads and searches have nowhere to go
    pendingThen = null;
    if (st) st.closed = true;
    const pids = Array.from(touched);
    touched.clear();
    if (deps.onClosed) deps.onClosed(pids);
  }

  const handlers = {
    onSubmit(text) {
      if (!st.hasKey || st.saving || st.confirm || !cleanCode(text)) return;
      if (liveCheck()) return;
      // A setup link is key material: refuse it before it can reach the screen.
      if (isSetupCode(text)) {
        setStatus("Đây là QR cài đặt. Quay về màn quét rồi quét lại mã này.", true, false, false);
        render();
        return;
      }
      confirmDiscard(() => { lookup(text); });
    },
    onPickHit(i) {
      if (st.saving || st.confirm || !st.hits || !st.hits[i]) return;
      const h = st.hits[i];
      openProduct(h.productId, h.name, h.volumes);
    },
    onPickType(type) {
      if (!st.cfg || st.saving || st.confirm) return;
      if (liveCheck()) return;
      st.selType = type;
      hideMsg();
      render();
    },
    onPickUnit(i) {
      if (!st.cfg || st.saving || st.confirm || !st.cfg.units[i]) return;
      if (liveCheck()) return;
      st.selUnit = st.cfg.units[i];
      hideMsg();
      render();
    },
    onUndo() {
      if (!st.cfg || st.saving || st.confirm) return;
      st.selType = st.cfg.typeTag;
      st.selUnit = circa.selectedUnit(st.cfg);
      hideMsg();
      render();
    },
    onSave() { askSave(); },
    onScope(toGlobal) {
      sync(st);
      if (st.saving || st.confirm || toGlobal === st.global || (toGlobal && st.clientId !== 1)) return;
      confirmDiscard(() => {
        st.global = toGlobal;
        hideMsg();
        if (st.pid >= 0) load();
        else render();
      });
    },
    onRetry() {
      if (st.status.retry && st.pid >= 0 && !st.saving && !st.confirm) load();
    },
    onConfirm() {
      const c = st.confirm;
      if (!c) return;
      st.confirm = null;
      const then = pendingThen;
      pendingThen = null;
      if (c.kind === "discard") {
        render();
        if (then) then();
        return;
      }
      // Global: everything askSave checked must still hold, for what the card showed.
      sync(st);
      const ok = st.cfg && !st.saving && dirty() && st.selType != null && st.selUnit != null
        && st.pid === c.pid && st.global === true && c.global === true
        && st.selType === c.type && st.selUnit === c.unit && st.clientId === 1;
      if (!ok) {
        render();
        return;
      }
      if (!ctxCurrent()) {
        settingsChanged();
        return;
      }
      doSave();
    },
    onCancelConfirm() {
      if (!st.confirm) return;
      pendingThen = null;
      st.confirm = null;
      render();
    },
    onRequestClose() {
      // Escape or ✕ with a card open only dismisses the card; a save in flight cannot be left.
      if (st.confirm) {
        handlers.onCancelConfirm();
        return;
      }
      if (st.saving) return;
      confirmDiscard(close);
    },
    onClosed: closed,
  };

  /** opts: { productId, name, volumes } to load that product at once, or null for the search box only. */
  function open(opts) {
    if (pendingSave) {
      ui.toast("Đang lưu cấu hình, đợi một chút.");
      return;
    }
    st = fresh();
    pendingThen = null;
    generation++;
    isOpen = true;
    setStatus(st.hasKey && !opts ? "Nhập product ID hoặc tên sản phẩm." : "", false, false, false);
    ui.openTagConfig(tagScreenView(st, circa), handlers);
    if (st.hasKey && opts && opts.productId >= 0) openProduct(opts.productId, opts.name, opts.volumes);
  }

  return { open, handlers, state: () => st, isOpen: () => isOpen, saving: () => !!pendingSave };
}

/**
 * deps: { ui, settings, resolver, scanner, feedback, env, logic, readSetupFragment, version, noTag }
 *  env    { location, document, navigator, setTimeout, clearTimeout, now, window? }
 *  logic  { applyExtra, applyNw, applyParent, wantsParent } (resolver.js)
 *  readSetupFragment  (hash) -> JSON text | null (settings.js)
 *  noTag  optional: the list of products that get no RFID label (notag.js createNoTag)
 */
export function createController(deps) {
  const { ui, settings, resolver, scanner, feedback, env, logic } = deps;
  const readSetupFragment = deps.readSetupFragment || (() => null);
  const version = deps.version || "web";
  const noTag = deps.noTag || null;
  const circa = deps.circa || circaModule;
  const now = env.now || (() => Date.now());
  const win = env.window || env.document;
  const nav = env.navigator;

  const history = [];
  const counters = { thuong: 0, gap: 0, none: 0, other: 0 };
  let current = null; // result on the card; null while a scan is being looked up
  let popupFor = null; // result the detail popup shows
  let histState = null; // stock-history popup state
  let scanQueue = Promise.resolve();
  // Bumped by a clear, a store change and a CONFIG that switches store: whatever started before
  // is dropped silently when it lands (its loading flags are still cleared).
  let epoch = 0;
  let scanSeq = 0; // number of the newest scan; an older answer never takes the card
  let knownStore = null;
  let knownWarehouse = null;
  const setupCode = (raw) => !!(logic.isSetupCode && logic.isSetupCode(raw));
  const SETUP_LABEL = "QR cài đặt";
  const lanes = { net: Promise.resolve(), nw: Promise.resolve(), parent: Promise.resolve(), hist: Promise.resolve() };

  // Java runs these on single-thread executors: one job at a time per lane.
  function lane(name, fn) {
    lanes[name] = lanes[name].then(async () => {
      try { await fn(); } catch (e) { /* every job handles its own errors */ }
    });
  }

  // ---------------------------------------------------------------- header and counters

  function refreshHeader() {
    ui.renderHeader(headerView({
      hasKey: settings.hasCircaKey(),
      hasStore: settings.hasStore(),
      storeLabel: settings.hasStore() ? settings.storeLabel() : "",
      canCallApi: settings.canCallCirca(),
      online: nav.onLine !== false,
      dataInfo: "",
    }));
  }

  function renderHistory() {
    ui.renderHistory(history.slice(), Object.assign({}, counters));
  }

  // ---------------------------------------------------------------- camera

  let cam = null;
  let camPending = null;
  let camBusy = false;
  let camGen = 0;
  let wantCam = false; // the scan screen is up and should have a camera
  let wake = null;
  let wakeBusy = false;

  function secure() {
    const l = env.location;
    return l.protocol === "https:" || l.hostname === "localhost" || l.hostname === "127.0.0.1";
  }

  function showCamError(vm) {
    ui.showCameraError(vm, { onRetry: () => { startScanning(); } });
  }

  async function acquireWake() {
    if (!nav.wakeLock || wake || wakeBusy) return;
    wakeBusy = true;
    try {
      const s = await nav.wakeLock.request("screen");
      if (cam) wake = s;
      else if (s && s.release) await s.release();
    } catch (e) { /* not available or refused: ignore */ }
    wakeBusy = false;
  }

  async function releaseWake() {
    const s = wake;
    wake = null;
    if (s && s.release) {
      try { await s.release(); } catch (e) { /* ignore */ }
    }
  }

  async function setupZoom(handle, gen) {
    const z = handle.zoom;
    if (!z || !(z.max >= 2) || typeof handle.setZoom !== "function") {
      ui.setZoomControl(null);
      return;
    }
    // 1x unless the operator chose 2x: 1x is what was measured on a real phone; an iPhone at the
    // former default of 2x could not read a label (16/12/2026). The camera is left alone when it
    // is already at the wanted zoom.
    const value = String(settings.pref("zoom", "1")) === "2" ? 2 : 1;
    if (z.current !== value) {
      try { await handle.setZoom(value); } catch (e) { /* keep the camera's own zoom */ }
    }
    if (gen !== camGen) return; // the camera stopped or was replaced meanwhile
    const control = (v) => ({
      value: v,
      onChange: async (nv) => {
        if (gen !== camGen) return;
        try { await handle.setZoom(nv); } catch (e) { ui.toast("Không chỉnh được phóng to"); return; }
        if (gen !== camGen) return;
        settings.setPref("zoom", String(nv));
        ui.setZoomControl(control(nv));
      },
    });
    ui.setZoomControl(control(value));
  }

  async function startScanning() {
    wantCam = true;
    if (camBusy || cam) return;
    camBusy = true;
    const my = ++camGen;
    ui.hideCameraError();
    const supported = scanner.decoderSupported();
    if (supported) {
      try {
        await scanner.initDecoder();
      } catch (e) {
        if (my !== camGen) return;
        camBusy = false;
        showCamError({ text: "Không tải được bộ đọc mã: " + ((e && e.name) || "Error") + (e && e.message ? ": " + e.message : ""), hints: [] });
        return;
      }
      if (my !== camGen) return;
    } else {
      ui.showCameraNote(LOCKDOWN_TEXT);
    }
    let failed = false;
    const p = scanner.startCamera({
      video: ui.video,
      quality: "1080",
      onCode: (r) => {
        try {
          // A phone lying on a table of labels keeps reading: never let that close a sheet or
          // wipe the digits typed into TÌM ID.
          if (ui.isSheetOpen && ui.isSheetOpen()) return;
          if (ui.isFindMode && ui.isFindMode()) return;
          handleScan(r.text);
        } catch (e) { /* never escapes the camera loop */ }
      },
      onEnded: () => {
        if (my !== camGen) return;
        cam = null;
        camBusy = false;
        ui.setZoomControl(null);
        releaseWake();
        showCamError({ text: "Camera bị ngắt.", hints: [] });
      },
      onError: (err) => {
        if (my !== camGen) return;
        failed = true;
        camBusy = false;
        showCamError(cameraErrorView(err, { secure: secure() }));
      },
    }, supported ? {} : { decode: async () => null });
    camPending = p;
    let handle = null;
    try { handle = await p; } catch (e) { handle = null; }
    camPending = null;
    if (my !== camGen) {
      if (handle && handle.stop) handle.stop();
      return;
    }
    if (failed || !handle) {
      camBusy = false;
      return;
    }
    cam = handle;
    camBusy = false;
    await setupZoom(handle, my);
    acquireWake();
  }

  function stopCamera() {
    camGen++;
    if (camPending && camPending.stop) camPending.stop();
    camPending = null;
    if (cam) {
      cam.stop();
      cam = null;
      ui.setZoomControl(null);
    }
    camBusy = false;
    releaseWake();
  }

  function stopScanning() {
    wantCam = false;
    stopCamera();
  }

  // ---------------------------------------------------------------- scanning

  function errorResult(raw, e) {
    const r = LookupResult(now());
    r.status = ERROR;
    r.input = setupCode(raw) ? SETUP_LABEL : raw;
    r.error = "Lỗi xử lý: " + e;
    return r;
  }

  /** A decoded code or a typed product id: one lookup at a time, in arrival order. */
  function handleScan(raw) {
    const text = cleanCode(raw);
    if (!text) return;
    // A new scan wins over an open popup and ends TÌM ID.
    ui.closePopups();
    ui.setFindMode(false);
    current = null;
    const secret = setupCode(raw);
    // A settings QR or setup link is key material: it never reaches the screen.
    ui.renderLoading(secret ? SETUP_LABEL : text);
    const seq = ++scanSeq;
    const ep = epoch;
    scanQueue = scanQueue.then(async () => {
      if (ep !== epoch) return; // cleared before it started
      let r;
      try {
        r = await resolver.resolve(raw);
      } catch (e) {
        r = errorResult(raw, e);
      }
      if (ep !== epoch) return; // cleared or store switched while it was in flight
      if (secret) {
        if (r.code != null && cleanCode(r.code) === text) r.code = null;
        if (r.input != null && cleanCode(r.input) === text) r.input = null;
      }
      try { await show(r, seq !== scanSeq); } catch (e) { /* a broken screen update must not stop the queue */ }
    });
  }

  /** Counts and lists a result (newest first). */
  function addToHistory(r) {
    countScan(counters, r);
    history.unshift(r);
    while (history.length > MAX_HISTORY) history.pop();
    renderHistory();
  }

  /** Settings arrived by QR or link that point at another store: same as picking it. */
  function checkStoreChange() {
    const id = settings.storeId();
    const wh = settings.nwWarehouseId();
    if (id === knownStore && wh === knownWarehouse) return false;
    knownStore = id;
    knownWarehouse = wh;
    epoch++;
    resolver.clearStockCache();
    for (const r of history) {
      dropStockOfOtherStore(r);
      dropNwOfOtherWarehouse(r);
    }
    if (current && hasProduct(current)) {
      dropStockOfOtherStore(current);
      dropNwOfOtherWarehouse(current);
    }
    return true;
  }

  async function show(r, superseded) {
    if (superseded || tagScreen.isOpen()) {
      // A newer scan is already on its way, or the tag sheet is open (and may be saving): this
      // answer is history only. No card, no beep, no loads, and the sheet is left alone.
      if (!superseded) held = r;
      addToHistory(r);
      if (r.status === CONFIG) {
        checkStoreChange();
        await route();
      }
      return;
    }
    ui.closePopups();
    refreshHeader();
    current = r;
    ui.renderResult(r);
    addToHistory(r);
    const c = cardView(r);
    if (c.beep) feedback.play(c.beep);
    if (c.vibrate && nav.vibrate) {
      try { nav.vibrate([0, 120, 80, 120]); } catch (e) { /* ignore */ }
    }
    if (r.status === CONFIG) {
      // A settings QR may have brought a key or a store: check what is still missing.
      checkStoreChange();
      if (current && hasProduct(current)) loadExtra(current, true);
      await route();
      return;
    }
    if (hasProduct(r)) loadExtra(r, false);
    loadParent(r, false);
  }

  // ---------------------------------------------------------------- extras

  function dropStockOfOtherStore(r) {
    if (r.stock != null && r.stock.storeId !== settings.storeId()) r.stock = null;
  }

  function dropNwOfOtherWarehouse(r) {
    if (r.nw != null && String(r.nw.warehouseId || "").toLowerCase() !== String(settings.nwWarehouseId() || "").toLowerCase()) r.nw = null;
  }

  function refreshViewsFor(r) {
    try {
      if (r === current) ui.refreshResult(r);
      renderHistory();
      if (ui.isDetailOpen() && ui.detailResult() === r) ui.updateDetail(r);
    } catch (e) { /* a broken screen update must not stop the loads */ }
  }

  function loadExtra(r, force) {
    loadNw(r, force);
    // Numbers from another store must never be shown as the current store's stock.
    dropStockOfOtherStore(r);
    r.stockLoading = true;
    r.stockError = null;
    refreshViewsFor(r);
    const ep = epoch;
    lane("net", async () => {
      // Scans queue up on a slow network; skip results that are no longer on screen.
      if (ep !== epoch || (!force && r !== current && r !== popupFor)) {
        r.stockLoading = false;
        refreshViewsFor(r);
        return;
      }
      let x;
      try {
        x = await resolver.fetchExtra(r.productId, force);
      } catch (e) {
        x = { stock: null, detail: null, error: "Lỗi khi lấy tồn kho: " + e, tag: null };
      }
      if (ep !== epoch) {
        r.stockLoading = false;
        refreshViewsFor(r);
        return;
      }
      r.stockLoading = false;
      if (x.detail) r.detail = x.detail;
      if (x.stock) r.stock = x.stock;
      try {
        // applyExtra owns the tag card and its warnings (a forced refresh may have re-read the tag).
        if (hasProduct(r)) logic.applyExtra(r, x, settings);
      } catch (e) {
        x = Object.assign({}, x, { error: x.error || "Lỗi khi lấy tồn kho: " + e });
      }
      // The store may have changed while this was in flight.
      dropStockOfOtherStore(r);
      r.stockError = x.error == null ? null : x.error;
      refreshViewsFor(r);
    });
  }

  function loadNw(r, force) {
    dropNwOfOtherWarehouse(r);
    r.nwLoading = true;
    r.nwError = null;
    const ep = epoch;
    lane("nw", async () => {
      if (ep !== epoch || (!force && r !== current && r !== popupFor)) {
        r.nwLoading = false;
        refreshViewsFor(r);
        return;
      }
      let x;
      try {
        x = await resolver.fetchNw(r.productId, force);
      } catch (e) {
        x = { stock: null, error: "Lỗi khi đếm thẻ Nextwaves: " + e, setup: false };
      }
      if (ep !== epoch) {
        r.nwLoading = false;
        refreshViewsFor(r);
        return;
      }
      r.nwLoading = false;
      try { logic.applyNw(r, x, settings); } catch (e) { /* the assignments below cover it */ }
      if (x.stock) r.nw = x.stock;
      if (x.setup) r.nw = null;
      // The store (and so the NW warehouse) may have changed while this was in flight.
      dropNwOfOtherWarehouse(r);
      r.nwError = x.error == null ? null : x.error;
      r.nwSetup = !!x.setup;
      refreshViewsFor(r);
    });
  }

  function loadParent(r, force) {
    if (!logic.wantsParent(r, force)) return;
    r.parentLoading = true;
    r.parentError = null;
    refreshViewsFor(r);
    const ep = epoch;
    lane("parent", async () => {
      if (ep !== epoch || (!force && r !== current && r !== popupFor)) {
        r.parentLoading = false;
        refreshViewsFor(r);
        return;
      }
      let x;
      try {
        x = await resolver.fetchParent(r.code, force);
      } catch (e) {
        x = { run: null, error: "lỗi khi tra Nextwaves: " + e };
      }
      if (ep !== epoch) {
        r.parentLoading = false;
        refreshViewsFor(r);
        return;
      }
      r.parentLoading = false;
      try { logic.applyParent(r, x); } catch (e) { /* the assignments below cover it */ }
      if (x.run) {
        r.run = x.run;
        if (x.run.found) r.parentQr = x.run.parentQr;
      }
      r.parentError = x.error == null ? null : x.error;
      refreshViewsFor(r);
    });
  }

  // ---------------------------------------------------------------- popups

  /** A result that arrived while the tag sheet was open: it takes the card once the sheet is gone. */
  let held = null;

  function present(r, skipLoad) {
    refreshHeader();
    current = r;
    ui.renderResult(r);
    if (!skipLoad && hasProduct(r)) loadExtra(r, false);
    loadParent(r, false);
  }

  function markTagUnknown(r) {
    r.status = TAG_UNKNOWN;
    r.tagType = null;
    r.rfidUnit = null;
    r.tagSource = null;
    r.localTag = null;
    r.warning = TAG_UNKNOWN_TEXT;
  }

  /**
   * Tag types of these products may have changed: one forced read per product, applied to the card
   * and every history row of it. A tag that could not be read is not left standing as confirmed.
   */
  function refreshAfterEdit(pid) {
    const targets = history.filter((r) => r.productId === pid && hasProduct(r));
    if (current && current.productId === pid && hasProduct(current) && targets.indexOf(current) < 0) targets.push(current);
    if (targets.length === 0) return;
    for (const r of targets) {
      r.stockLoading = true;
      r.stockError = null;
    }
    refreshViewsFor(current || targets[0]);
    const ep = epoch;
    lane("net", async () => {
      let x = null;
      if (ep === epoch) {
        try {
          x = await resolver.fetchExtra(pid, true);
        } catch (e) {
          x = { stock: null, detail: null, error: "Lỗi khi lấy tồn kho: " + e, tag: null };
        }
      }
      for (const r of targets) {
        r.stockLoading = false;
        if (x === null || ep !== epoch) continue;
        if (x.detail) r.detail = x.detail;
        if (x.stock) r.stock = x.stock;
        if (r.status === NO_TAG) {
          // The list of products without a label decides for this row, not Circa's configuration.
        } else if (x.tag == null) {
          markTagUnknown(r);
        } else {
          try { logic.applyExtra(r, x, settings); } catch (e) { markTagUnknown(r); }
        }
        dropStockOfOtherStore(r);
        r.stockError = x.error == null ? null : x.error;
      }
      refreshViewsFor(current || targets[0]);
    });
  }

  /** The tag screen's sheet is gone (or a late save settled): show what was held, then refresh. */
  function afterTagEdit(pids) {
    if (held) {
      const r = held;
      held = null;
      present(r, pids.indexOf(r.productId) >= 0);
    }
    for (const pid of pids) refreshAfterEdit(pid);
  }

  const tagScreen = createTagScreen({
    ui, settings, resolver, circa, isSetupCode: (raw) => setupCode(raw), onClosed: afterTagEdit, noTag,
  });

  /** "SỬA TEM" / "SỬA CẤU HÌNH TEM": the product of `r` at once, or the search box when there is none. */
  function openTagScreen(r) {
    tagScreen.open(r && hasProduct(r)
      ? { productId: r.productId, name: displayName(r), volumes: r.detail ? r.detail.volumes : null }
      : null);
  }

  function openPopup(r) {
    if (!r) return;
    ui.openDetail(r, {
      onEditTag: (res) => { ui.closePopups(); openTagScreen(res); },
      onRefresh: (res) => {
        if (hasProduct(res)) loadExtra(res, true);
        loadParent(res, true);
      },
      onHistory: (res) => openHistory(res),
      onClose: () => { if (popupFor === r) popupFor = null; },
    });
    popupFor = r;
    // An old scan may never have had its stock fetched, or its numbers are minutes old.
    const t = now();
    const stale = r.stock == null || t - r.stock.fetchedAt >= STOCK_TTL_MS || r.nw == null || t - r.nw.fetchedAt >= STOCK_TTL_MS;
    if (hasProduct(r) && stale && !r.stockLoading && !r.nwLoading) loadExtra(r, false);
    if (r.parentQr == null && r.run == null) loadParent(r, false);
  }

  function openHistory(r) {
    if (!r || !hasProduct(r)) return;
    const state = { result: r, history: null, loading: true, error: null };
    histState = state;
    ui.openStockHistory(stockHistoryView(state), {
      onRefresh: () => { if (!state.loading) loadHistory(state, true); },
      onClose: () => { if (histState === state) histState = null; },
    });
    loadHistory(state, false);
  }

  function loadHistory(state, force) {
    state.loading = true;
    ui.updateStockHistory(stockHistoryView(state));
    const ep = epoch;
    lane("hist", async () => {
      let x;
      try {
        x = await resolver.fetchHistory(state.result.productId, force);
      } catch (e) {
        x = { history: null, error: "Lỗi khi lấy lịch sử tồn kho: " + e };
      }
      // Closed meanwhile (or settings cleared): nothing to show it on.
      if (histState !== state || ep !== epoch) return;
      state.loading = false;
      // A failed refresh keeps the movements already on screen and says so.
      if (x.history) state.history = x.history;
      state.error = x.error == null ? null : x.error;
      ui.updateStockHistory(stockHistoryView(state));
    });
  }

  // ---------------------------------------------------------------- store picker

  let pickToken = 0;

  function onPick(s) {
    const previous = settings.storeId();
    settings.saveStore(s.id, s.code, s.name, s.clientId);
    const changed = s.id !== previous;
    if (changed) {
      knownStore = settings.storeId();
      knownWarehouse = settings.nwWarehouseId();
      epoch++;
      resolver.clearStockCache();
      for (const r of history) {
        dropStockOfOtherStore(r);
        dropNwOfOtherWarehouse(r);
      }
    }
    pickToken++;
    ui.toast("Đã chọn kho: " + storeLabelOf(s));
    refreshHeader();
    if (changed && current && hasProduct(current)) loadExtra(current, true);
    route();
  }

  async function pickStore() {
    const my = ++pickToken;
    stopScanning();
    const common = {
      currentId: settings.storeId(),
      // Never a dead end: back to the scan screen when a store is chosen, else to the setup screen.
      onBack: () => {
        pickToken++;
        if (settings.hasStore() && settings.hasCircaKey()) { ui.showMain(); startScanning(); } else { setupNeeded(null); }
      },
      // The settings sheet holds XÓA CÀI ĐẶT, the way out of a key that does not work.
      onSettings: () => { openSettings(); },
    };
    ui.showStorePicker(null, onPick, Object.assign({ loading: true }, common));
    let reply;
    try {
      reply = await resolver.fetchStores();
    } catch (e) {
      reply = { ok: false, message: "Không gọi được Circa: " + e };
    }
    if (my !== pickToken) return;
    if (reply.ok) {
      ui.showStorePicker(reply.value, onPick, Object.assign({ onRetry: () => { pickStore(); } }, common));
    } else {
      ui.showStorePicker(null, onPick, Object.assign({ error: reply.message, onRetry: () => { pickStore(); } }, common));
    }
  }

  // ---------------------------------------------------------------- settings sheet

  function openSettings() {
    let confirm = false;
    const build = () => settingsView({
      circaKeyHint: settings.circaKeyHint(),
      nwKeyHint: settings.nwKeyHint(),
      storeLabel: settings.hasStore() ? settings.storeLabel() : null,
      nwWarehouseLabel: settings.nwWarehouseLabel(),
      persistent: settings.persistent(),
    }, { version, clearConfirm: confirm, noTag: noTag !== null ? noTag.infoLabel() : null });
    ui.openSettings(build(), {
      onChangeStore: () => { ui.closePopups(); pickStore(); },
      onClear: () => {
        if (!confirm) {
          confirm = true;
          ui.updateSettings(build());
          return;
        }
        clearEverything();
      },
      onClearCancel: () => { confirm = false; ui.updateSettings(build()); },
    });
  }

  function clearEverything() {
    // Whatever is still in flight belongs to the old settings: drop it when it lands.
    epoch++;
    scanSeq++;
    settings.clear();
    knownStore = settings.storeId();
    knownWarehouse = settings.nwWarehouseId();
    resolver.clearStockCache();
    history.length = 0;
    counters.thuong = counters.gap = counters.none = counters.other = 0;
    current = null;
    popupFor = null;
    held = null;
    ui.closePopups();
    ui.renderResult(null);
    renderHistory();
    stopScanning();
    route();
  }

  // ---------------------------------------------------------------- boot

  function setupNeeded(prefix) {
    ui.showSetupNeeded(prefix ? prefix + "\n" + SETUP_NEEDED : SETUP_NEEDED, { onScan: openScanOnly });
  }

  /** "QUÉT QR CÀI ĐẶT": the scan screen without a key, to read a settings QR. */
  function openScanOnly() {
    refreshHeader();
    ui.showMain();
    startScanning();
  }

  /** What to show now: setup, store picker or the scan screen. */
  async function route() {
    refreshHeader();
    if (!settings.hasCircaKey()) {
      stopScanning();
      setupNeeded(null);
      return;
    }
    if (!settings.hasStore()) {
      await pickStore();
      return;
    }
    ui.showMain();
    startScanning();
  }

  async function start() {
    ui.setScanHint(SCAN_HINT);
    knownStore = settings.storeId();
    knownWarehouse = settings.nwWarehouseId();
    refreshHeader();
    let text = null;
    try {
      text = readSetupFragment(env.location.hash);
    } catch (e) {
      setupNeeded(msg(e));
      return;
    }
    if (text != null) {
      let count;
      try {
        count = settings.applyConfig(text);
      } catch (e) {
        setupNeeded(msg(e));
        return;
      }
      resolver.clearStockCache();
      knownStore = settings.storeId();
      knownWarehouse = settings.nwWarehouseId();
      refreshHeader();
      const persistent = settings.persistent();
      ui.showSetupDone(setupDoneView({
        count,
        circaKeyHint: settings.circaKeyHint(),
        nwKeyHint: settings.hasNwKey() ? settings.nwKeyHint() : null,
        storeLabel: settings.hasStore() ? settings.storeLabel() : null,
        persistent,
      }), {
        onStart: () => {
          const clean = env.location.pathname + env.location.search;
          if (persistent) {
            // Reload without the fragment so the keys leave the address bar and the history.
            env.location.replace(clean);
          } else {
            // A reload would lose the settings (they live in this page only): drop the fragment
            // in place and carry on. The camera has not started yet, so the URL change is safe.
            try { env.history.replaceState(null, "", clean); } catch (e) { /* keep going */ }
            route();
          }
        },
      });
      return;
    }
    await route();
  }

  // ---------------------------------------------------------------- wiring

  ui.onFindId = (id) => { handleScan(id); };
  ui.onCardTap = (r) => { if (r) openPopup(r); };
  ui.onPanelTap = (r) => { if (r) openPopup(r); };
  ui.onHistoryTap = (i) => { if (history[i]) openPopup(history[i]); };
  ui.onStockHistoryTap = (r) => { openHistory(r || current); };
  ui.onRefresh = (r) => {
    const res = r || current;
    if (!res) return;
    if (hasProduct(res)) loadExtra(res, true);
    loadParent(res, true);
  };
  ui.onEditTagTap = () => { openTagScreen(current); };
  ui.onChangeStore = () => {
    // Without a key the store list cannot load: go to the setup screen, never to the picker.
    if (!settings.hasCircaKey()) {
      stopScanning();
      setupNeeded(null);
      return;
    }
    pickStore();
  };
  ui.onOpenSettings = () => { openSettings(); };
  ui.onClearHistory = () => {
    history.length = 0;
    counters.thuong = counters.gap = counters.none = counters.other = 0;
    renderHistory();
  };

  // Audio: a touch pointerdown is not a user activation on Android Chrome, and iOS may leave the
  // context "interrupted" after the background. Try on every touch end / click while it is not running.
  function unlockAudio() {
    try {
      if (feedback.audioState && feedback.audioState() === "running") return;
      feedback.unlock();
    } catch (e) { /* audio is optional */ }
  }
  for (const type of ["pointerup", "touchend", "click"]) {
    env.document.addEventListener(type, unlockAudio, { capture: true, passive: true });
  }
  win.addEventListener("online", refreshHeader);
  win.addEventListener("offline", refreshHeader);
  win.addEventListener("pagehide", () => { stopCamera(); });
  function resumeCamera() {
    if (wantCam && !cam && !camBusy) startScanning();
  }
  // Restored from the back/forward cache: the camera was stopped by pagehide.
  win.addEventListener("pageshow", (ev) => { if (ev && ev.persisted) resumeCamera(); });
  // A new setup link pasted into the open tab: reload so boot applies it (or shows the error).
  win.addEventListener("hashchange", () => {
    let isSetup = false;
    try { isSetup = readSetupFragment(env.location.hash) != null; } catch (e) { isSetup = true; }
    if (isSetup) env.location.reload();
  });
  env.document.addEventListener("visibilitychange", () => {
    if (env.document.visibilityState === "hidden") {
      stopCamera();
    } else {
      unlockAudio();
      resumeCamera();
    }
  });

  return {
    start,
    route,
    handleScan,
    openPopup,
    openHistory,
    openTagScreen,
    tagScreen,
    pickStore,
    openSettings,
    startScanning,
    stopCamera,
    state: () => ({ current, history: history.slice(), counters: Object.assign({}, counters), camera: !!cam }),
  };
}
