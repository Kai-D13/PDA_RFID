// Thin DOM layer: takes results / view models and updates elements. All data goes in through
// textContent; nothing built from data is ever assigned to innerHTML.
import {
  cardView, panelView, historyRow, countersText, detailView, headerView, stockHistoryView,
  storeListView, findView, cameraErrorView, imageView,
  STORE_SEARCH_HINT, STORE_CURRENT_TEXT, SCAN_HINT, videoBox,
} from "./view.js";

const NBSP = " ";

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null && text !== "") e.textContent = text;
  return e;
}

function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function tone(node, t) {
  node.classList.remove("tone-bad", "tone-stale", "tone-setup", "tone-ok", "tone-warn", "tone-quiet", "tone-normal");
  if (t) node.classList.add("tone-" + t);
}

/** Fills a code line ("ID: 123   QR: abc") from view-model fields. */
function fillLine(node, line) {
  clear(node);
  if (!line || !line.visible) { node.hidden = true; return; }
  node.hidden = false;
  for (const f of line.fields) {
    const span = el("span", "f");
    span.appendChild(document.createTextNode(f.label + NBSP));
    span.appendChild(el("span", f.mono ? "v mono" : "v", f.value));
    node.appendChild(span);
  }
}

export function mountApp(root) {
  const $ = (id) => root.querySelector("#" + id);
  const doc = root.ownerDocument || document;
  const body = doc.body;

  const ui = {
    video: $("video"),
    guide: $("guide"),
    stage: $("stage"),
    // Event hooks, assigned by the controller.
    onFindId: null,
    onHistoryTap: null,
    onRefresh: null,
    onChangeStore: null,
    onOpenSettings: null,
    onCardTap: null,
    onPanelTap: null,
    onStockHistoryTap: null,
    onClearHistory: null,
  };

  // Keep the <video> in the shape of the camera frame so the guide matches the decoded square
  // (view.js videoBox). "resize" fires when the frame size changes: rotation, another camera, zoom.
  function fitVideo() {
    const box = videoBox(ui.video.videoWidth, ui.video.videoHeight);
    ui.video.style.width = box.width;
    ui.video.style.height = box.height;
  }
  for (const type of ["loadedmetadata", "resize", "playing", "emptied"]) ui.video.addEventListener(type, fitVideo);

  const screens = { setup: $("screenSetup"), done: $("screenDone"), stores: $("screenStores"), main: $("screenMain") };
  function show(name) {
    for (const k of Object.keys(screens)) screens[k].hidden = k !== name;
  }

  // ---- popups (full-screen sheets; no URL or hash change, body scroll locked while open)
  const popups = $("popups");
  const popupStack = [];
  let returnFocus = null;

  function openSheet(sheet, focusEl) {
    if (popupStack.length === 0) {
      returnFocus = doc.activeElement;
      body.classList.add("modal-open");
    }
    popups.appendChild(sheet.root);
    popupStack.push(sheet);
    if (focusEl) focusEl.focus({ preventScroll: true });
  }

  function closeSheet(sheet, silent) {
    const i = popupStack.indexOf(sheet);
    if (i < 0) return;
    popupStack.splice(i, 1);
    if (sheet.root.parentNode) sheet.root.parentNode.removeChild(sheet.root);
    if (popupStack.length === 0) {
      body.classList.remove("modal-open");
      if (returnFocus && returnFocus.focus && doc.contains(returnFocus)) returnFocus.focus({ preventScroll: true });
      returnFocus = null;
    }
    if (!silent && sheet.onClose) sheet.onClose();
  }

  function sheetShell(titleId, color) {
    const rootEl = el("div", "sheet");
    rootEl.setAttribute("role", "dialog");
    rootEl.setAttribute("aria-modal", "true");
    rootEl.setAttribute("aria-labelledby", titleId);
    rootEl.style.setProperty("--tag", color || "#1f5fa8");
    const head = el("div", "sheet-head");
    const titles = el("div", "sheet-titles");
    const title = el("div", "sheet-title");
    title.id = titleId;
    const sub = el("div", "sheet-sub");
    titles.appendChild(title);
    titles.appendChild(sub);
    const x = el("button", "sheet-x", "✕");
    x.type = "button";
    x.setAttribute("aria-label", "Đóng");
    head.appendChild(titles);
    head.appendChild(x);
    const bodyEl = el("div", "sheet-body");
    const foot = el("div", "sheet-foot");
    rootEl.appendChild(head);
    rootEl.appendChild(bodyEl);
    rootEl.appendChild(foot);
    return { root: rootEl, head, title, sub, x, body: bodyEl, foot };
  }

  function footButton(text, cls, onClick) {
    const b = el("button", "btn " + cls, text);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  }

  doc.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape" || popupStack.length === 0) return;
    const top = popupStack[popupStack.length - 1];
    // The tag screen may hold unsaved changes: it decides (and may ask) before closing.
    if (top.requestClose) top.requestClose();
    else closeSheet(top);
  });

  // ---- header
  ui.renderHeader = function renderHeader(vm) {
    const h = vm && vm.badge !== undefined ? vm : headerView(vm || {});
    $("storeBtn").textContent = h.storeText;
    const badge = $("badge");
    badge.textContent = h.badge;
    badge.style.setProperty("background", h.badgeColor);
    badge.dataset.kind = h.badgeKind;
    const di = $("dataInfo");
    di.textContent = h.dataInfo;
    di.hidden = !h.dataInfo;
  };

  // ---- screens
  /** "Chưa cài đặt" screen; opts.onScan adds the "QUÉT QR CÀI ĐẶT" button. */
  ui.showSetupNeeded = function showSetupNeeded(message, opts) {
    $("setupText").textContent = message;
    const b = $("setupScan");
    b.hidden = !(opts && opts.onScan);
    b.onclick = opts && opts.onScan ? opts.onScan : null;
    closeAll();
    show("setup");
  };

  /** "Đã cài đặt xong": vm from setupDoneView, handlers { onStart }. */
  ui.showSetupDone = function showSetupDone(vm, handlers) {
    $("doneTitle").textContent = vm.title;
    const ul = $("doneLines");
    clear(ul);
    for (const l of vm.lines) ul.appendChild(el("li", null, l));
    const w = $("doneWarn");
    w.textContent = vm.warning || "";
    w.hidden = !vm.warning;
    const b = $("doneStart");
    b.textContent = vm.button;
    b.onclick = handlers && handlers.onStart ? handlers.onStart : null;
    closeAll();
    show("done");
  };

  ui.showMain = function showMain() {
    show("main");
  };

  /**
   * Store picker. opts: { currentId, loading, error, onRetry, onBack }. Call again with new
   * `stores` / opts to re-render (for example after the list arrives).
   */
  ui.showStorePicker = function showStorePicker(stores, onPick, opts) {
    const o = opts || {};
    const search = $("storeSearch");
    search.placeholder = STORE_SEARCH_HINT;
    const back = $("storesBack");
    back.hidden = !o.onBack;
    back.onclick = o.onBack || null;
    const gear = $("storesSettings");
    gear.hidden = !o.onSettings;
    gear.onclick = o.onSettings || null;
    const action = $("storeAction");
    function render() {
      const vm = storeListView(stores, search.value, o);
      $("storeStatus").textContent = vm.status;
      action.hidden = !vm.action;
      action.textContent = vm.action || "";
      action.onclick = o.onRetry || null;
      const list = $("storeList");
      clear(list);
      for (const r of vm.rows) {
        const li = el("li");
        const b = el("button", "store-row");
        b.type = "button";
        const main = el("span", "store-main");
        main.appendChild(el("span", "store-name", r.name));
        main.appendChild(el("span", "store-code", r.code));
        b.appendChild(main);
        if (r.current) b.appendChild(el("span", "store-cur", STORE_CURRENT_TEXT));
        b.addEventListener("click", () => { if (onPick) onPick(stores.find((s) => s.id === r.id)); });
        li.appendChild(b);
        list.appendChild(li);
      }
    }
    search.oninput = render;
    render();
    show("stores");
  };

  // ---- main screen: card + product block
  let currentResult = null;

  function setCard(vm) {
    const card = $("card");
    card.style.setProperty("--tag", vm.color);
    card.dataset.kind = vm.kind;
    $("cardTitle").textContent = vm.title;
    const unit = $("cardUnit");
    unit.textContent = vm.unitLine || "";
    unit.classList.toggle("plain", !vm.unitBold);
    card.setAttribute("aria-label", vm.title + (vm.unitLine ? ". " + vm.unitLine : ""));
  }

  function renderPanel(r) {
    const vm = panelView(r);
    const panel = $("panel");
    if (!vm.visible) { panel.hidden = true; $("histBtn").hidden = true; return; }
    panel.hidden = false;
    $("pName").textContent = vm.product.name;
    fillLine($("pIdQr"), vm.product.idQr);
    fillLine($("pParent"), vm.product.parent);
    fillLine($("pLot"), vm.product.lot);
    fillLine($("pSku"), vm.product.sku);
    const stock = $("pStock");
    stock.textContent = vm.stock.visible ? vm.stock.text : "";
    tone(stock, vm.stock.tone === "normal" ? null : vm.stock.tone);
    const nw = $("pNw");
    nw.textContent = vm.nw.visible ? vm.nw.text : "";
    tone(nw, vm.nw.tone === "normal" ? null : vm.nw.tone);
    nw.style.setProperty("font-weight", vm.nw.bold ? "700" : "400");
    $("stockBox").hidden = !vm.anyStock;
    $("pChev").hidden = !vm.showHistoryButton;
    const warn = $("pWarn");
    warn.textContent = vm.warning.visible ? vm.warning.text : "";
    warn.hidden = !vm.warning.visible;
    renderLotsInto($("pLots"), vm.lots);
    $("histBtn").hidden = !vm.showHistoryButton;
    $("panelOpen").setAttribute("aria-label", "Xem chi tiết: " + vm.product.name);
  }

  function renderLotsInto(box, lots) {
    clear(box);
    if (!lots) { box.hidden = true; return; }
    box.hidden = false;
    box.appendChild(el("span", "lots-title", lots.title));
    for (const row of lots.rows) {
      const line = el("span", "lot-row");
      const left = el("span", "lot-left");
      left.appendChild(el("span", "lot-head", row.head));
      if (row.where) left.appendChild(el("span", "lot-where", row.where));
      line.appendChild(left);
      const q = el("span", "lot-qty", row.qty);
      if (row.negative) tone(q, "bad");
      line.appendChild(q);
      box.appendChild(line);
    }
    if (lots.more) box.appendChild(el("span", "lot-more", lots.more));
  }

  /** Shows `result` on the card and the product block; null shows the idle card. */
  ui.renderResult = function renderResult(result) {
    currentResult = result || null;
    if (!result) {
      setCard(cardView(null));
      $("panel").hidden = true;
      $("histBtn").hidden = true;
      return;
    }
    setCard(cardView(result));
    renderPanel(result);
    $("scroll").scrollTop = 0;
  };

  /** Re-renders the panel after a field of the shown result changed (stock arrived and so on). */
  ui.refreshResult = function refreshResult(result) {
    if (result !== currentResult) return;
    setCard(cardView(result));
    renderPanel(result);
  };

  /** "ĐANG TRA…" card while a scan is being looked up; the previous product block is hidden. */
  ui.renderLoading = function renderLoading(text) {
    currentResult = null;
    setCard(cardView(null, { loadingText: text }));
    $("panel").hidden = true;
    $("histBtn").hidden = true;
    $("scroll").scrollTop = 0;
  };

  ui.renderHistory = function renderHistory(list, counters) {
    const ul = $("history");
    clear(ul);
    list.forEach((r, i) => {
      const vm = historyRow(r);
      const li = el("li");
      const b = el("button", "h-row");
      b.type = "button";
      const chip = el("span", "h-chip", vm.tag);
      chip.style.setProperty("--tag", vm.color);
      const main = el("span", "h-main");
      main.appendChild(el("span", "h-title", vm.title));
      main.appendChild(el("span", "h-sub", vm.sub));
      main.appendChild(el("span", "h-stock", vm.stock));
      b.appendChild(chip);
      b.appendChild(main);
      b.appendChild(el("span", "h-go", "›"));
      b.addEventListener("click", () => { if (ui.onHistoryTap) ui.onHistoryTap(i); });
      li.appendChild(b);
      ul.appendChild(li);
    });
    if (counters) $("counters").textContent = countersText(counters);
  };

  ui.renderCounters = function renderCounters(counters) {
    $("counters").textContent = countersText(counters);
  };

  // ---- find mode
  let findOn = false;
  ui.setFindMode = function setFindMode(on) {
    findOn = !!on;
    const v = findView(findOn);
    $("findBtn").textContent = v.button;
    $("findForm").hidden = !findOn;
    const input = $("findInput");
    input.value = "";
    input.placeholder = v.hint;
    if (findOn) input.focus();
    else input.blur();
  };
  ui.isFindMode = () => findOn;
  ui.isSheetOpen = () => popupStack.length > 0;

  ui.setScanHint = function setScanHint(text) {
    $("scanHint").textContent = text == null ? SCAN_HINT : text;
  };

  // ---- camera messages (red box over the stage)
  ui.showCameraError = function showCameraError(err, opts) {
    const vm = err && err.text ? err : cameraErrorView(err, opts);
    const box = $("camMsg");
    clear(box);
    box.appendChild(document.createTextNode(vm.text));
    for (const h of vm.hints || []) box.appendChild(el("div", null, h));
    if (opts && opts.onRetry) {
      const b = el("button", "btn cam-retry", "BẬT CAMERA");
      b.type = "button";
      b.addEventListener("click", opts.onRetry);
      box.appendChild(b);
    }
    box.hidden = false;
  };

  /** 1x / 2x toggle on the stage; null hides it. control: { value, onChange(v) }. */
  ui.setZoomControl = function setZoomControl(control) {
    const bar = $("zoomBar");
    if (!control) { bar.hidden = true; return; }
    bar.hidden = false;
    for (const b of bar.querySelectorAll("button")) {
      const v = Number(b.dataset.zoom);
      b.setAttribute("aria-pressed", v === control.value ? "true" : "false");
      b.onclick = () => { if (v !== control.value) control.onChange(v); };
    }
  };
  ui.showCameraNote = function showCameraNote(text) {
    const box = $("camMsg");
    clear(box);
    box.textContent = text;
    box.hidden = false;
  };
  ui.hideCameraError = function hideCameraError() {
    $("camMsg").hidden = true;
  };

  // ---- toast
  let toastTimer = null;
  ui.toast = function toast(text) {
    const t = $("toast");
    t.textContent = text;
    t.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2500);
  };

  // ---- detail popup
  let detailSheet = null;

  /**
   * Detail popup for `result`. handlers: { onRefresh(result), onHistory(result), onClose() }.
   * Call ui.updateDetail() after the result changed to redraw it in place.
   */
  ui.openDetail = function openDetail(result, handlers) {
    if (detailSheet) closeSheet(detailSheet, true);
    const h = handlers || {};
    const sheet = sheetShell("detailTitle", "#1f5fa8");
    const st = { result, epcsOpen: false, imageIndex: 0 };
    sheet.onClose = () => { detailSheet = null; if (h.onClose) h.onClose(); };
    sheet.state = st;

    // Static skeleton, filled by render().
    const imgBox = el("button", "img-box");
    imgBox.type = "button";
    imgBox.setAttribute("aria-label", "Ảnh sản phẩm");
    const img = el("img");
    img.alt = "Ảnh sản phẩm";
    img.referrerPolicy = "no-referrer";
    img.hidden = true;
    const imgMsg = el("div", "img-msg");
    const imgCount = el("div", "img-count");
    imgCount.hidden = true;
    imgBox.appendChild(img);
    imgBox.appendChild(imgMsg);
    imgBox.appendChild(imgCount);
    const name = el("div", "d-name");
    const vol = el("div", "d-vol");
    const info = el("div", "d-info");
    const warn = el("div", "warn d-warn");
    const stockHead = el("div", "sec-head");
    stockHead.appendChild(el("div", "sec-label", "TỒN KHO"));
    const stockTotal = el("div", "sec-total");
    const stockSub = el("div", "sec-sub");
    const nwRow = el("div", "nw-row");
    const nwTotal = el("div", "sec-total");
    const nwToggle = el("button", "btn ghost small");
    nwToggle.type = "button";
    nwRow.appendChild(nwTotal);
    nwRow.appendChild(nwToggle);
    const nwSub = el("div", "sec-sub");
    const epcs = el("div", "epcs");
    const linesLabel = el("div", "d-lines-label");
    const lines = el("div", "d-lines");
    for (const n of [imgBox, name, vol, info, warn, stockHead, stockTotal, stockSub, nwRow, nwSub, epcs, linesLabel, lines]) {
      sheet.body.appendChild(n);
    }

    const bEdit = el("button", "btn ghost edit-tag", "SỬA CẤU HÌNH TEM ›");
    bEdit.type = "button";
    bEdit.addEventListener("click", () => { if (h.onEditTag) h.onEditTag(st.result); });
    sheet.body.insertBefore(bEdit, warn);
    const bHist = footButton("LỊCH SỬ", "ghost", () => { if (h.onHistory) h.onHistory(st.result); });
    const bRefresh = footButton("LÀM MỚI", "ghost", () => { const fn = h.onRefresh || ui.onRefresh; if (fn) fn(st.result); });
    const bClose = footButton("ĐÓNG", "close", () => closeSheet(sheet));
    sheet.foot.appendChild(bHist);
    sheet.foot.appendChild(bRefresh);
    sheet.foot.appendChild(bClose);
    sheet.x.addEventListener("click", () => closeSheet(sheet));

    imgBox.addEventListener("click", () => {
      const v = imageView(st.result, st.imageIndex);
      if (v.total > 1) { st.imageIndex = (v.index + 1) % v.total; render(); }
    });
    nwToggle.addEventListener("click", () => { st.epcsOpen = !st.epcsOpen; render(); });

    let shownUrl = null;
    function render() {
      const r = st.result;
      const vm = detailView(r, { epcsOpen: st.epcsOpen, imageIndex: st.imageIndex });
      sheet.root.style.setProperty("--tag", vm.head.color);
      sheet.title.textContent = vm.head.tag;
      sheet.sub.textContent = vm.head.unit;
      name.textContent = vm.name;
      vol.textContent = vm.volumes;
      vol.hidden = !vm.volumes;
      clear(info);
      for (const row of vm.info) {
        const d = el("div", "d-row");
        d.appendChild(el("b", null, row.label + ":"));
        d.appendChild(document.createTextNode("  "));
        d.appendChild(el("span", row.mono ? "mono" : null, row.value));
        info.appendChild(d);
      }
      warn.textContent = vm.warn;
      warn.hidden = !vm.warn;
      bHist.hidden = !vm.showHistory;
      bEdit.hidden = !vm.showHistory;
      bRefresh.hidden = !vm.showHistory;

      stockTotal.textContent = vm.stock.total;
      stockSub.textContent = vm.stock.sub;
      tone(stockSub, vm.stock.subTone === "bad" ? "bad" : null);
      linesLabel.textContent = vm.stock.linesLabel || "";
      linesLabel.hidden = !vm.stock.linesLabel;
      clear(lines);
      for (const l of vm.stock.lines) {
        const d = el("div", "d-line" + (l.bold ? " bold" : " soft"), l.text);
        if (l.indent) d.style.setProperty("padding-left", l.indent + "px");
        lines.appendChild(d);
      }

      nwRow.hidden = !vm.nw.visible;
      nwSub.hidden = !vm.nw.visible;
      nwTotal.textContent = vm.nw.total;
      nwSub.textContent = vm.nw.sub;
      tone(nwSub, vm.nw.subTone === "bad" ? "bad" : null);
      nwToggle.hidden = !vm.nw.toggle.visible;
      nwToggle.textContent = vm.nw.toggle.text;
      nwToggle.setAttribute("aria-expanded", vm.nw.epcs.open ? "true" : "false");
      clear(epcs);
      epcs.hidden = !(vm.nw.epcs.visible && vm.nw.epcs.open);
      for (const row of vm.nw.epcs.rows) {
        const d = el("div", "epc-row");
        d.appendChild(document.createTextNode(row.n + ".  "));
        d.appendChild(el("span", "mono", row.epc));
        d.appendChild(document.createTextNode(" · " + row.qty));
        epcs.appendChild(d);
      }
      if (vm.nw.epcs.more) epcs.appendChild(el("div", "epc-row more", vm.nw.epcs.more));

      renderImageBox(vm.image);
    }

    function renderImageBox(v) {
      if (!v.url) {
        shownUrl = null;
        img.hidden = true;
        img.removeAttribute("src");
        imgCount.hidden = true;
        imgMsg.hidden = false;
        imgMsg.textContent = v.message;
        return;
      }
      imgCount.hidden = false;
      imgCount.textContent = v.count;
      if (v.url === shownUrl) return;
      shownUrl = v.url;
      img.hidden = true;
      imgMsg.hidden = false;
      imgMsg.textContent = "Đang tải ảnh…";
      img.onload = () => { img.hidden = false; imgMsg.hidden = true; };
      img.onerror = () => { img.hidden = true; imgMsg.hidden = false; imgMsg.textContent = "Không tải được ảnh"; };
      img.src = v.url;
    }

    sheet.render = render;
    render();
    detailSheet = sheet;
    openSheet(sheet, sheet.x);
    return { close: () => closeSheet(sheet), update: render };
  };

  ui.updateDetail = function updateDetail(result) {
    if (!detailSheet) return;
    if (result && result !== detailSheet.state.result) return;
    detailSheet.render();
  };

  ui.isDetailOpen = () => !!detailSheet;
  ui.detailResult = () => (detailSheet ? detailSheet.state.result : null);

  // ---- stock history popup
  let historySheet = null;

  /**
   * 30-day stock history popup. `vm` comes from stockHistoryView; handlers:
   * { onRefresh(), onClose() }. Call ui.updateStockHistory(vm) when data arrives.
   */
  ui.openStockHistory = function openStockHistory(vm, handlers) {
    if (historySheet) closeSheet(historySheet, true);
    const h = handlers || {};
    const sheet = sheetShell("historyTitle", "#1f5fa8");
    sheet.onClose = () => { historySheet = null; if (h.onClose) h.onClose(); };
    const name = el("div", "hs-name");
    const summary = el("div", "sum");
    const status = el("div", "hs-status");
    const moves = el("ul", "moves");
    for (const n of [name, summary, status, moves]) sheet.body.appendChild(n);
    sheet.foot.appendChild(footButton("LÀM MỚI", "ghost", () => { if (h.onRefresh) h.onRefresh(); }));
    sheet.foot.appendChild(footButton("ĐÓNG", "close", () => closeSheet(sheet)));
    sheet.x.addEventListener("click", () => closeSheet(sheet));

    sheet.render = function render(v) {
      sheet.title.textContent = v.title;
      sheet.sub.textContent = v.sub;
      name.textContent = v.name || "";
      name.hidden = !v.name;
      clear(summary);
      summary.hidden = !v.summary;
      for (const row of v.summary || []) {
        const d = el("div", "sum-row" + (row.bold ? " bold" : ""));
        d.appendChild(el("span", null, row.label));
        const val = el("span", "val", row.value);
        tone(val, row.tone === "normal" ? null : row.tone);
        d.appendChild(val);
        summary.appendChild(d);
      }
      status.textContent = v.status.text;
      tone(status, v.status.tone === "muted" ? null : v.status.tone);
      status.classList.toggle("muted", v.status.tone === "muted");
      clear(moves);
      for (const m of v.moves) {
        const li = el("li", "move");
        const main = el("div", "move-main");
        main.appendChild(el("div", "move-title", m.title));
        main.appendChild(el("div", "move-lot", m.lot));
        main.appendChild(el("div", "move-doc", m.doc));
        li.appendChild(main);
        const q = el("div", "move-qty", m.qty);
        tone(q, m.qtyTone);
        li.appendChild(q);
        moves.appendChild(li);
      }
    };
    sheet.render(vm);
    historySheet = sheet;
    openSheet(sheet, sheet.x);
    return { close: () => closeSheet(sheet), update: sheet.render };
  };

  ui.updateStockHistory = function updateStockHistory(vm) {
    if (historySheet) historySheet.render(vm);
  };
  ui.isStockHistoryOpen = () => !!historySheet;

  // ---- tag configuration sheet ("Quản lý tem RFID")
  let tagSheet = null;

  /**
   * vm from tagScreenView; handlers { onSubmit(text), onPickHit(i), onPickType(t), onPickUnit(i),
   * onUndo, onSave, onScope(global), onRetry, onConfirm, onCancelConfirm, onRequestClose, onClosed }.
   * The sheet only draws and forwards taps; the controller owns the state.
   */
  ui.openTagConfig = function openTagConfig(vm, handlers) {
    if (tagSheet) closeSheet(tagSheet, true);
    const h = handlers || {};
    const sheet = sheetShell("tagTitle", "#1f5fa8");
    sheet.onClose = () => { tagSheet = null; if (h.onClosed) h.onClosed(); };
    sheet.requestClose = () => { if (h.onRequestClose) h.onRequestClose(); };
    const call = (name, ...a) => () => { if (h[name]) h[name](...a); };

    const form = el("form", "tc-search");
    form.autocomplete = "off";
    const input = el("input", "field");
    input.type = "text";
    input.setAttribute("enterkeyhint", "search");
    input.setAttribute("autocomplete", "off");
    input.setAttribute("autocapitalize", "off");
    input.setAttribute("aria-label", vm.inputHint);
    const go = el("button", "btn primary", "TÌM");
    go.type = "submit";
    form.appendChild(input);
    form.appendChild(go);
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const v = input.value;
      input.value = "";
      if (h.onSubmit) h.onSubmit(v);
    });

    const scope = el("div", "tc-scope");
    const bClient = el("button", "btn tc-scope-btn");
    bClient.type = "button";
    bClient.addEventListener("click", call("onScope", false));
    const bGlobal = el("button", "btn tc-scope-btn", "GLOBAL");
    bGlobal.type = "button";
    bGlobal.addEventListener("click", call("onScope", true));
    scope.appendChild(bClient);
    scope.appendChild(bGlobal);
    const band = el("div", "tc-band");

    const status = el("div", "tc-status");
    const statusText = el("span");
    const retry = el("button", "btn ghost small", "THỬ LẠI");
    retry.type = "button";
    retry.addEventListener("click", call("onRetry"));
    status.appendChild(statusText);
    status.appendChild(retry);
    const hits = el("div", "tc-hits");

    const editor = el("div", "tc-editor");
    const pidEl = el("div", "tc-pid");
    const nameEl = el("div", "d-name");
    const volEl = el("div", "d-vol");
    const curEl = el("div", "tc-current");
    const types = el("div", "tc-types");
    const bThuong = el("button", "btn tc-type thuong", "TEM THƯỜNG");
    bThuong.type = "button";
    bThuong.addEventListener("click", call("onPickType", "temthuong"));
    const bGap = el("button", "btn tc-type gap", "TEM GẬP");
    bGap.type = "button";
    bGap.addEventListener("click", call("onPickType", "temgap"));
    types.appendChild(bThuong);
    types.appendChild(bGap);
    const unitsLabel = el("div", "sec-label", "ĐƠN VỊ DÁN TEM RFID");
    const units = el("div", "tc-units");
    const msg = el("div", "tc-msg");
    msg.setAttribute("role", "status");
    const bUndo = el("button", "btn ghost small", "HOÀN TÁC");
    bUndo.type = "button";
    bUndo.addEventListener("click", call("onUndo"));
    for (const n of [pidEl, nameEl, volEl, curEl, types, unitsLabel, units, msg, bUndo]) editor.appendChild(n);

    for (const n of [form, scope, band, status, hits, editor]) sheet.body.appendChild(n);

    const bClose = footButton("ĐÓNG", "ghost", call("onRequestClose"));
    const bSave = footButton("LƯU", "close", call("onSave"));
    sheet.foot.appendChild(bClose);
    sheet.foot.appendChild(bSave);
    sheet.x.addEventListener("click", call("onRequestClose"));

    let confirmReturn = null;
    // In-page confirmation (never window.confirm): a card over the sheet.
    const conf = el("div", "tc-confirm");
    conf.hidden = true;
    conf.setAttribute("role", "alertdialog");
    conf.setAttribute("aria-modal", "true");
    const card = el("div", "tc-confirm-card");
    const cTitle = el("div", "tc-confirm-title");
    const cText = el("div", "tc-confirm-text");
    const cOk = el("button", "btn primary");
    cOk.type = "button";
    cOk.addEventListener("click", call("onConfirm"));
    const cNo = el("button", "btn");
    cNo.type = "button";
    cNo.addEventListener("click", call("onCancelConfirm"));
    const crow = el("div", "tc-confirm-row");
    crow.appendChild(cNo);
    crow.appendChild(cOk);
    card.appendChild(cTitle);
    card.appendChild(cText);
    card.appendChild(crow);
    conf.appendChild(card);
    sheet.root.appendChild(conf);

    sheet.render = function render(v) {
      sheet.title.textContent = v.title;
      input.placeholder = v.inputHint;
      form.hidden = v.noKey;
      scope.hidden = v.noKey;
      band.hidden = v.noKey;
      bClient.textContent = v.scope.clientLabel;
      bClient.setAttribute("aria-pressed", v.scope.global ? "false" : "true");
      bGlobal.hidden = !v.scope.showGlobal;
      bGlobal.setAttribute("aria-pressed", v.scope.global ? "true" : "false");
      band.textContent = v.scope.band.text;
      band.className = "tc-band " + v.scope.band.kind;
      statusText.textContent = v.status.text;
      status.hidden = !v.status.text;
      status.className = "tc-status" + (v.status.bad ? " tone-bad" : v.status.warn ? " tone-warn" : "");
      retry.hidden = !v.status.retry;
      clear(hits);
      hits.hidden = !v.hits;
      for (let i = 0; v.hits && i < v.hits.length; i++) {
        const b = el("button", "tc-hit");
        b.type = "button";
        b.appendChild(el("span", "tc-hit-title", v.hits[i].title));
        if (v.hits[i].sub) b.appendChild(el("span", "tc-hit-sub", v.hits[i].sub));
        b.addEventListener("click", call("onPickHit", i));
        hits.appendChild(b);
      }
      const e = v.editor;
      editor.hidden = !e;
      if (e) {
        pidEl.textContent = e.pid;
        nameEl.textContent = e.name;
        volEl.textContent = e.volumes;
        volEl.hidden = !e.volumes;
        curEl.textContent = e.current;
        bThuong.setAttribute("aria-pressed", e.thuongOn ? "true" : "false");
        bGap.setAttribute("aria-pressed", e.gapOn ? "true" : "false");
        clear(units);
        if (e.emptyUnits) units.appendChild(el("div", "tone-warn", e.emptyUnits));
        e.units.forEach((u, i) => {
          const b = el("button", "tc-unit" + (u.on ? " on" : ""), u.label);
          b.type = "button";
          b.setAttribute("aria-pressed", u.on ? "true" : "false");
          b.addEventListener("click", call("onPickUnit", i));
          units.appendChild(b);
        });
        msg.hidden = !e.msg;
        msg.textContent = e.msg ? e.msg.text : "";
        msg.className = "tc-msg" + (e.msg ? " k-" + e.msg.kind : "");
        bUndo.disabled = !e.canUndo;
      }
      bSave.disabled = !v.canSave;
      sheet.root.classList.toggle("busy", v.busy);
      for (const b of sheet.root.querySelectorAll(".tc-type, .tc-unit, .tc-scope-btn, .tc-hit")) b.disabled = v.busy;
      // Behind the card nothing may be reached, by touch, keyboard or assistive tech.
      const behind = [sheet.head, sheet.body, sheet.foot];
      for (const n of behind) {
        if (v.confirm) {
          n.inert = true;
          n.setAttribute("inert", "");
          n.setAttribute("aria-hidden", "true");
        } else {
          n.inert = false;
          n.removeAttribute("inert");
          n.removeAttribute("aria-hidden");
        }
      }
      const wasHidden = conf.hidden;
      conf.hidden = !v.confirm;
      if (v.confirm && wasHidden) {
        confirmReturn = doc.activeElement;
        cNo.focus({ preventScroll: true });
      } else if (!v.confirm && !wasHidden) {
        if (confirmReturn && confirmReturn.focus && doc.contains(confirmReturn)) confirmReturn.focus({ preventScroll: true });
        confirmReturn = null;
      }
      if (v.confirm) {
        cTitle.textContent = v.confirm.title;
        cTitle.hidden = !v.confirm.title;
        cText.textContent = v.confirm.text;
        cOk.textContent = v.confirm.ok;
        cNo.textContent = v.confirm.cancel;
      }
    };
    sheet.render(vm);
    tagSheet = sheet;
    openSheet(sheet, vm.noKey ? sheet.x : input);
    return { close: () => closeSheet(sheet) };
  };

  ui.updateTagConfig = function updateTagConfig(vm) {
    if (tagSheet) tagSheet.render(vm);
  };

  ui.closeTagConfig = function closeTagConfig() {
    if (tagSheet) closeSheet(tagSheet);
  };
  ui.isTagConfigOpen = () => !!tagSheet;

  // ---- settings sheet
  let settingsSheet = null;

  /**
   * Settings sheet. vm from settingsView; handlers { onChangeStore, onClear, onClearCancel }.
   * The clear button is two-step: the controller flips vm.clearConfirm and calls updateSettings.
   */
  ui.openSettings = function openSettings(vm, handlers) {
    if (settingsSheet) closeSheet(settingsSheet, true);
    const h = handlers || {};
    const sheet = sheetShell("settingsTitle", "#1f5fa8");
    sheet.onClose = () => { settingsSheet = null; };
    const rows = el("div", "d-info");
    const actions = el("div", "set-actions");
    const bStore = el("button", "btn", "ĐỔI KHO");
    bStore.type = "button";
    bStore.addEventListener("click", () => { if (h.onChangeStore) h.onChangeStore(); });
    const link = el("a", "btn linkbtn", "MỞ TRANG THỬ CAMERA");
    link.href = "./camera-test.html";
    const note = el("div", "warn");
    const bClear = el("button", "btn danger");
    bClear.type = "button";
    bClear.addEventListener("click", () => { if (h.onClear) h.onClear(); });
    const bCancel = el("button", "btn ghost", "HỦY");
    bCancel.type = "button";
    bCancel.addEventListener("click", () => { if (h.onClearCancel) h.onClearCancel(); });
    for (const n of [bStore, link, note, bClear, bCancel]) actions.appendChild(n);
    sheet.body.appendChild(rows);
    sheet.body.appendChild(actions);
    sheet.foot.appendChild(footButton("ĐÓNG", "close", () => closeSheet(sheet)));
    sheet.x.addEventListener("click", () => closeSheet(sheet));
    sheet.render = function render(v) {
      sheet.title.textContent = v.title;
      clear(rows);
      for (const r of v.rows) {
        const d = el("div", "d-row");
        d.appendChild(el("b", null, r.label + ":"));
        d.appendChild(document.createTextNode("  " + r.value));
        rows.appendChild(d);
      }
      bClear.textContent = v.clearLabel;
      note.textContent = v.clearNote;
      note.hidden = !v.clearNote;
      bCancel.hidden = !v.clearConfirm;
    };
    sheet.render(vm);
    settingsSheet = sheet;
    openSheet(sheet, sheet.x);
    return { close: () => closeSheet(sheet) };
  };

  ui.updateSettings = function updateSettings(vm) {
    if (settingsSheet) settingsSheet.render(vm);
  };

  function closeAll() {
    for (const s of popupStack.slice()) closeSheet(s, true);
  }
  ui.closePopups = function closePopups() {
    for (const s of popupStack.slice()) closeSheet(s);
  };

  // ---- events
  $("storeBtn").addEventListener("click", () => { if (ui.onChangeStore) ui.onChangeStore(); });
  $("settingsBtn").addEventListener("click", () => { if (ui.onOpenSettings) ui.onOpenSettings(); });
  $("card").addEventListener("click", () => {
    if (ui.onCardTap) ui.onCardTap(currentResult);
  });
  $("panelOpen").addEventListener("click", () => {
    if (ui.onPanelTap) ui.onPanelTap(currentResult);
  });
  $("editBtn").addEventListener("click", () => { if (ui.onEditTagTap) ui.onEditTagTap(); });
  $("histBtn").addEventListener("click", () => { if (ui.onStockHistoryTap) ui.onStockHistoryTap(currentResult); });
  $("clearBtn").addEventListener("click", () => { if (ui.onClearHistory) ui.onClearHistory(); });
  $("findBtn").addEventListener("click", () => ui.setFindMode(!findOn));
  $("findForm").addEventListener("submit", (ev) => {
    ev.preventDefault();
    const id = $("findInput").value.trim();
    if (!id) return;
    ui.setFindMode(false);
    if (ui.onFindId) ui.onFindId(id);
  });

  ui.setScanHint(null);
  ui.setFindMode(false);
  ui.renderResult(null);
  ui.renderHistory([], { thuong: 0, gap: 0, other: 0 });
  return ui;
}
