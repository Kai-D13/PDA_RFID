// Boot file. Normal start: build the real dependencies and hand them to the controller
// (controller.js). With ?demo=1 a demo controller cycles through hand-written results so the
// screens can be judged without keys, data or camera; demo mode never touches settings, the
// resolver or the network.
import { mountApp } from "./dom.js";
import { createController, createTagScreen } from "./controller.js";
import {
  headerView, cardView, stockHistoryView, countScan, SCAN_HINT, MAX_HISTORY,
  LOCKDOWN_TEXT, cameraErrorView,
} from "./view.js";
import {
  demoResult, demoHistory, demoStores, completeLoading, DEMO_NAMES, DEMO_CIRCA, demoTagSettings, demoTagResolver,
} from "./demo.js";
import { unlock, play } from "./feedback.js";

const ui = mountApp(document.getElementById("app"));

function startDemo() {
  document.body.classList.add("demo");
  const history = [];
  const counters = { thuong: 0, gap: 0, none: 0, other: 0 };
  let current = null;
  let online = true;
  let hasStore = true;
  let storeLabel = "CIRCA LUMINA (POS0012)";
  let historyState = null;

  function header() {
    ui.renderHeader(headerView({
      hasKey: true, hasStore, storeLabel, canCallApi: true, online, dataInfo: "Chế độ xem thử (dữ liệu mẫu)",
    }));
  }

  function showResult(r) {
    current = r;
    history.unshift(r);
    while (history.length > MAX_HISTORY) history.pop();
    countScan(counters, r);
    ui.renderResult(r);
    ui.renderHistory(history, counters);
    const c = cardView(r);
    unlock();
    if (c.beep) play(c.beep);
    if (c.vibrate && navigator.vibrate) navigator.vibrate([0, 120, 80, 120]);
    // The "loading" demo finishes after a moment, like the real lookups do.
    if (r.stockLoading || r.nwLoading || r.parentLoading) {
      setTimeout(() => {
        completeLoading(r);
        ui.refreshResult(r);
        ui.renderHistory(history, counters);
        ui.updateDetail(r);
      }, 2500);
    }
  }

  // Tag configuration sheet on demo data (fake resolver, no network).
  const demoTagRes = demoTagResolver();
  const tagScreen = createTagScreen({ ui, settings: demoTagSettings(), resolver: demoTagRes, circa: DEMO_CIRCA, onClosed: () => {} });
  function openTagDemo(r) {
    tagScreen.open(r && r.productId >= 0 ? { productId: r.productId, name: r.productName, volumes: r.detail ? r.detail.volumes : null } : null);
  }
  ui.onEditTagTap = () => openTagDemo(current);

  function openDetail(r) {
    if (!r) return;
    ui.openDetail(r, {
      onEditTag: (res) => { ui.closePopups(); openTagDemo(res); },
      onRefresh: (res) => {
        res.stockLoading = true;
        res.nwLoading = true;
        ui.updateDetail(res);
        ui.refreshResult(res);
        setTimeout(() => {
          completeLoading(res);
          ui.updateDetail(res);
          ui.refreshResult(res);
          ui.toast("Đã làm mới (dữ liệu mẫu)");
        }, 900);
      },
      onHistory: (res) => openStockHistory(res),
    });
  }

  function openStockHistory(r) {
    if (!r || r.productId < 0) return;
    historyState = { result: r, history: null, loading: true, error: null };
    ui.openStockHistory(stockHistoryView(historyState), {
      onRefresh: () => load(),
      onClose: () => { historyState = null; },
    });
    load();
    function load() {
      if (!historyState) return;
      historyState.loading = true;
      ui.updateStockHistory(stockHistoryView(historyState));
      setTimeout(() => {
        if (!historyState) return;
        historyState.loading = false;
        historyState.history = demoHistory();
        ui.updateStockHistory(stockHistoryView(historyState));
      }, 900);
    }
  }

  ui.onCardTap = (r) => { if (r) openDetail(r); };
  ui.onPanelTap = (r) => { if (r) openDetail(r); };
  ui.onStockHistoryTap = (r) => openStockHistory(r);
  ui.onHistoryTap = (i) => { if (history[i]) openDetail(history[i]); };
  ui.onClearHistory = () => {
    history.length = 0;
    counters.thuong = counters.gap = counters.none = counters.other = 0;
    ui.renderHistory(history, counters);
  };
  ui.onFindId = (id) => {
    const r = demoResult("byid");
    r.input = id;
    ui.renderLoading(id);
    setTimeout(() => showResult(r), 400);
  };
  ui.onChangeStore = () => pickStore();
  ui.onOpenSettings = () => ui.toast("Cài đặt: chưa làm trong bản xem thử");

  function pickStore() {
    ui.showStorePicker(demoStores(), (s) => {
      hasStore = true;
      storeLabel = s.code ? s.name + " (" + s.code + ")" : s.name;
      header();
      ui.showMain();
      ui.toast("Đã chọn kho: " + storeLabel);
    }, { currentId: "s1", onBack: () => ui.showMain(), onRetry: () => ui.toast("Thử lại (dữ liệu mẫu)") });
  }

  // ---- demo buttons
  const bar = document.createElement("div");
  bar.className = "demo-bar";
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", "Dữ liệu mẫu");
  const label = document.createElement("span");
  label.className = "demo-label";
  label.textContent = "DEMO";
  bar.appendChild(label);
  function demoBtn(text, fn) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = text;
    b.addEventListener("click", fn);
    bar.appendChild(b);
  }
  const names = {
    thuong: "Tem thường", gap: "Tem gập", unconfigured: "Chưa cấu hình", neterror: "Lỗi mạng",
    byid: "Theo lô (ID)", longname: "Tên dài", loading: "Đang tải tồn", config: "Cài đặt", tagunknown: "Chưa rõ tem", notag: "Không dán tem",
  };
  for (const n of DEMO_NAMES) demoBtn(names[n], () => showResult(demoResult(n)));
  demoBtn("Chi tiết", () => openDetail(current || history[0]));
  demoBtn("Lịch sử tồn", () => openStockHistory(current || history[0]));
  demoBtn("Sửa tem", () => openTagDemo(current || history[0]));
  demoBtn("Chọn kho", pickStore);
  demoBtn("Mất mạng", () => { online = !online; header(); ui.toast(online ? "Có mạng" : "Mất mạng"); });
  demoBtn("Camera bị chặn", () => ui.showCameraError(cameraErrorView({ name: "NotAllowedError", message: "Permission denied" }, { secure: true })));
  demoBtn("Phong tỏa", () => ui.showCameraNote(LOCKDOWN_TEXT));
  demoBtn("Ẩn lỗi camera", () => ui.hideCameraError());
  document.body.appendChild(bar);

  ui.setScanHint(SCAN_HINT);
  header();
  ui.showMain();

  // ?demo=1&show=thuong[,detail|history|stores|find] opens a state directly (handy for screenshots).
  const show = (new URLSearchParams(location.search).get("show") || "").split(",").filter(Boolean);
  for (const s of show) {
    if (DEMO_NAMES.indexOf(s) >= 0) showResult(demoResult(s));
    else if (s === "detail") openDetail(current || history[0]);
    else if (s === "history") openStockHistory(current || history[0]);
    else if (s === "stores") pickStore();
    // tem: the tag sheet on the shown product; temsel: with a type and a unit picked (the "Sẽ đổi" line);
    // temglobal: Global scope picked and saved, so the confirmation step shows.
    else if (s === "tem" || s === "temsel" || s === "temglobal" || s === "temuncertain") {
      openTagDemo(current || history[0]);
      const h = tagScreen.handlers;
      if (s === "temuncertain") {
        demoTagRes.uncertainNext = true;
        setTimeout(() => {
          h.onPickType("temgap");
          h.onPickUnit(1);
          h.onSave();
        }, 600);
      } else if (s !== "tem") {
        setTimeout(() => {
          if (s === "temglobal") h.onScope(true);
          setTimeout(() => {
            h.onPickType(s === "temglobal" ? "temthuong" : "temgap");
            h.onPickUnit(s === "temglobal" ? 0 : 1);
            if (s === "temglobal") h.onSave();
          }, 600);
        }, 600);
      }
    }
    else if (s === "find") ui.setFindMode(true);
    else if (s === "cam") ui.showCameraError(cameraErrorView({ name: "NotAllowedError", message: "Permission denied" }, { secure: true }));
    else if (s === "lock") ui.showCameraNote(LOCKDOWN_TEXT);
    else if (s === "nonet") { online = false; header(); }
  }
}

const APP_VERSION = "web 0.2.0";

/**
 * The real localStorage when the browser lets us read it, else null: createSettings then keeps
 * the settings in memory by itself and reports persistent() === false (no stand-in of our own).
 */
function pickStorage() {
  try {
    return window.localStorage || null;
  } catch (e) {
    return null;
  }
}

async function startReal() {
  let mods;
  try {
    mods = await Promise.all([
      import("./settings.js"), import("./resolver.js"), import("./scanner.js"), import("./feedback.js"),
      import("./notag.js"),
    ]);
  } catch (e) {
    ui.showSetupNeeded("Không tải được ứng dụng. Tải lại trang.");
    return;
  }
  const [settingsMod, resolverMod, scanner, feedback, noTagMod] = mods;
  const storage = pickStorage();
  const settings = settingsMod.createSettings(storage);
  // Products that get no RFID label: read from this site now (the first scan waits for it) and
  // again every hour while the page stays open.
  const noTag = noTagMod.createNoTag({
    storage,
    url: new URL("../" + noTagMod.DATA_PATH, import.meta.url).href,
  });
  noTag.ready();
  const resolver = resolverMod.createResolver(settings, { noTag });
  const controller = createController({
    ui,
    settings,
    resolver,
    scanner,
    feedback,
    env: {
      location: window.location,
      document,
      navigator,
      window,
      history: window.history,
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (h) => window.clearTimeout(h),
      now: () => Date.now(),
    },
    logic: {
      applyExtra: resolverMod.applyExtra,
      applyNw: resolverMod.applyNw,
      applyParent: resolverMod.applyParent,
      wantsParent: resolverMod.wantsParent,
      isSetupCode: resolverMod.isSetupCode,
    },
    readSetupFragment: settingsMod.readSetupFragment,
    version: APP_VERSION,
    noTag,
  });
  await controller.start();
}

const demo = new URLSearchParams(location.search).get("demo") === "1";
if (demo) startDemo();
else startReal();
