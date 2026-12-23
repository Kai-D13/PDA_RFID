// Pure presentation logic: turns a result object (same field names as the public fields of
// LookupResult.java and the classes it references) into plain view models. No DOM, no network.
// Every user-visible string of the Android screens is built here, word for word as in the Java.

import {
  TEM_THUONG, TEM_GAP, OTHER_TAG, UNCONFIGURED, NOT_IN_DATA, ERROR, CONFIG, TAG_UNKNOWN, NO_TAG,
  statusForTag, isTag, hasProduct,
} from "./result.js";
import * as circa from "./circa.js";
import * as nextwaves from "./nextwaves.js";

// Status constants and helpers live in result.js; the screens re-export them.
export {
  TEM_THUONG, TEM_GAP, OTHER_TAG, UNCONFIGURED, NOT_IN_DATA, ERROR, CONFIG, TAG_UNKNOWN, NO_TAG,
  statusForTag, isTag, hasProduct,
};

export const MAX_PANEL_LOTS = 10; // MainActivity.MAX_PANEL_LOTS
export const MAX_STOCK_ROWS = 80; // ScanDetailDialog.MAX_STOCK_ROWS
export const MAX_EPC_ROWS = 300; // ScanDetailDialog.MAX_EPC_ROWS
export const HISTORY_DAYS = 30; // StockHistoryDialog.DAYS
export const MAX_HISTORY = 200; // MainActivity.MAX_HISTORY

// ---- fixed texts
export const SETUP_NEEDED = "Chưa cài đặt. Mở link cài đặt do quản lý gửi để dùng.";
export const SCAN_HINT = "Giữ máy cách tem khoảng 20 cm";

/**
 * CSS size of the <video> inside the square camera stage (it is centred there and the stage clips
 * it): the element gets the shape of the camera frame and is just large enough to fill the square.
 * The middle of the frame then fills the stage whatever the browser does with object-fit, so the
 * guide (the middle 60% of the stage) is exactly the square scanner.js decodes (60% of the shorter
 * side). Seen on an iPhone (16/12/2026): the frame was drawn whole inside the square, as a narrow
 * strip, and the guide covered far more than the decoded area.
 */
export function videoBox(videoWidth, videoHeight) {
  if (!(videoWidth > 0) || !(videoHeight > 0)) return { width: "100%", height: "100%" };
  const pct = (ratio) => (Math.round(ratio * 10000) / 100) + "%";
  return videoWidth >= videoHeight
    ? { width: pct(videoWidth / videoHeight), height: "100%" }
    : { width: "100%", height: pct(videoHeight / videoWidth) };
}
export const FIND_HINT = "Nhập product ID";
export const FIND_BUTTON = "TÌM ID";
export const FIND_CANCEL = "HỦY";
export const LOCKDOWN_TEXT =
  "iPhone đang bật Chế độ Phong tỏa nên không đọc được mã. Tắt Chế độ Phong tỏa (Cài đặt > Quyền riêng tư và bảo mật) hoặc loại trang này khỏi Phong tỏa rồi tải lại trang.";
export const STORE_SEARCH_HINT = "Tìm theo tên kho hoặc mã POS";
export const STORE_CURRENT_TEXT = "✓ ĐANG DÙNG";
/** Line under KHÔNG DÁN TEM on the card and in the popup (LookupResult.NO_TAG_SUB). */
export const NO_TAG_SUB = "Sản phẩm này không dán tem RFID";
/** Shown on the tag screen for a product of the list (TagConfigActivity). */
export const NO_TAG_NOTE = "Sản phẩm này nằm trong danh sách không dán tem RFID. App vẫn báo KHÔNG DÁN TEM dù cấu hình ở đây là gì.";

const NBSP = " ";
const COLOR_BLUE = "#1F5FA8";
const COLOR_BAD = "#B3261E";

// ---- number and date formatting (ports of CircaClient.qty / signedQty and DateFmt)

// Formatters are the real ones of circa.js / nextwaves.js; these names are kept for the screens.
export const qty = circa.qty;
export const signedQty = circa.signedQty;

function pad(n) { return n < 10 ? "0" + n : "" + n; }

/** HH:mm:ss, local time. */
export function timeHms(ms) {
  const d = new Date(ms);
  return pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
}

/** dd/MM HH:mm, local time. */
export function shortDateTime(ms) {
  const d = new Date(ms);
  return pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
}

function dayMonthYear(ms) {
  const d = new Date(ms);
  return pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + "/" + d.getFullYear();
}

function dayMonth(ms) {
  const d = new Date(ms);
  return pad(d.getDate()) + "/" + pad(d.getMonth() + 1);
}

/** HH:mm:ss dd/MM/yyyy, local time. */
function timeDay(ms) {
  return timeHms(ms) + " " + dayMonthYear(ms);
}

// ---- LookupResult helpers

/** Label on the result card. */
export function headline(r) {
  switch (r.status) {
    case TEM_THUONG: return "TEM THƯỜNG";
    case TEM_GAP: return "TEM GẬP";
    case OTHER_TAG: return String(r.tagType).toUpperCase();
    case UNCONFIGURED: return "CHƯA CẤU HÌNH";
    case NOT_IN_DATA: return "KHÔNG CÓ DỮ LIỆU";
    case CONFIG: return "ĐÃ CẬP NHẬT CÀI ĐẶT";
    case TAG_UNKNOWN: return "CHƯA LẤY ĐƯỢC LOẠI TEM";
    case NO_TAG: return "KHÔNG DÁN TEM";
    default: return "LỖI";
  }
}

/** Short label for the history chip. */
export function shortTag(r) {
  switch (r.status) {
    case TEM_THUONG: return "THƯỜNG";
    case TEM_GAP: return "GẬP";
    case OTHER_TAG: return String(r.tagType).toUpperCase();
    case UNCONFIGURED: return "CHƯA CẤU HÌNH";
    case NOT_IN_DATA: return "KHÔNG CÓ";
    case CONFIG: return "CÀI ĐẶT";
    case TAG_UNKNOWN: return "CHƯA RÕ";
    case NO_TAG: return "KHÔNG DÁN";
    default: return "LỖI";
  }
}

/** Card colour, as in LookupResult.color(). */
export function tagColor(r) {
  switch (r.status) {
    case TEM_THUONG: return "#23843A";
    case TEM_GAP: return "#D9730D";
    case OTHER_TAG: return "#1F5FA8";
    case UNCONFIGURED: return "#5F6B73";
    case CONFIG: return "#1F5FA8";
    case NO_TAG: return "#6A1B9A";
    default: return COLOR_BAD;
  }
}

/**
 * Title when no name is known yet: a failed lookup says so, a known product shows "Product <id>"
 * (the headline is already on the card), anything else falls back to the headline.
 */
function fallbackTitle(r) {
  if (r.status === ERROR) return "Không tra được mã";
  if (hasProduct(r)) return "Product " + r.productId;
  return headline(r);
}

/** Best known product name: local data, then Circa. */
export function displayName(r) {
  if (r.productName != null && r.productName !== "") return r.productName;
  if (r.detail != null && r.detail.name != null) return r.detail.name;
  return null;
}

/** The parent QR, "đang tra…", why it is not known, or null when there is nothing to say. */
export function parentSummary(r) {
  if (r.parentQr != null) return r.parentQr;
  if (r.parentLoading) return "đang tra…";
  if (r.run != null && !r.run.found) return "chưa có trên Nextwaves";
  return r.parentError == null ? null : r.parentError;
}

// ---- formatters ported from CircaClient / NextwavesClient

export const stockQtyLine = circa.stockLine;
export const nwCountLine = nextwaves.line;
export const runLine = nextwaves.runLine;
export const tagLabel = circa.tagLabel;
export const tagLine = circa.tagLine;
export const moveLabel = circa.moveLabel;
export const moveTitle = circa.moveTitle;
export const missingNote = circa.missingNote;
export const isInternal = circa.isInternal;
export const lotRowsFromStock = circa.lotRows;
export const buildHistoryView = circa.historyView;

/** Lower case without Vietnamese diacritics, so "bac ninh" finds "BẮC NINH" (StoreActivity.fold). */
export function fold(s) {
  if (s == null) return "";
  return String(s).normalize("NFD").replace(/\p{M}+/gu, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().trim();
}

// ---- summaries on LookupResult

/** "3.312 viên = 3 hộp", "đang tải…", the error, or null when there is nothing to say. */
export function stockSummary(r) {
  if (r.stock != null) {
    if (!r.stock.skus || r.stock.skus.length === 0) return "0 (chưa có trong kho)";
    return stockQtyLine(r.stock, r.detail, r.rfidUnit);
  }
  if (r.stockLoading) return "đang tải…";
  return r.stockError == null ? null : r.stockError;
}

/** "31 thẻ · 93 cái", "đang đếm…", the error / setup hint, or null. */
export function nwSummary(r) {
  if (r.nw != null) return nwCountLine(r.nw);
  if (r.nwLoading) return "đang đếm…";
  return r.nwError == null ? null : r.nwError;
}

// ---- header

/**
 * Store bar and network badge (MainActivity.refreshHeader). `online` is navigator.onLine,
 * `canCallApi` is "the keys needed to call the services are present".
 */
export function headerView(s) {
  let storeText;
  if (!s.hasKey) storeText = "⚠ Chưa có khóa API Circa: chạm để cài đặt";
  else if (!s.hasStore) storeText = "⚠ Chưa chọn kho: chạm để chọn  ›";
  else storeText = "Kho: " + s.storeLabel + "  ›";
  let badge, badgeKind, badgeColor;
  if (s.canCallApi && !s.online) { badge = "MẤT MẠNG"; badgeKind = "nonet"; badgeColor = COLOR_BAD; }
  else if (s.canCallApi) { badge = "ONLINE"; badgeKind = "online"; badgeColor = "#187A34"; }
  else { badge = "OFFLINE"; badgeKind = "off"; badgeColor = "#6B7780"; }
  return { storeText, badge, badgeKind, badgeColor, dataInfo: s.dataInfo || "" };
}

// ---- card

/**
 * The tag-type card. `result` null shows the idle card, or the "ĐANG TRA…" card when
 * `opts.loadingText` is given (MainActivity.showIdle / showBusy / showCard).
 */
export function cardView(result, opts) {
  if (result == null) {
    if (opts && opts.loadingText !== undefined) {
      return { kind: "loading", title: "ĐANG TRA…", unitLine: opts.loadingText, unitBold: false, color: "#4B5563", beep: null, vibrate: false };
    }
    return { kind: "idle", title: "SẴN SÀNG", unitLine: "Quét mã QR trên thùng / hộp, hoặc nhập product ID", unitBold: false, color: COLOR_BLUE, beep: null, vibrate: false };
  }
  const r = result;
  const title = headline(r);
  const color = tagColor(r);
  const base = { title, color };
  switch (r.status) {
    case TEM_THUONG:
      return Object.assign(base, { kind: "thuong", unitLine: unitText(r), unitBold: true, beep: "single", vibrate: false });
    case TEM_GAP:
      return Object.assign(base, { kind: "gap", unitLine: unitText(r), unitBold: true, beep: "double", vibrate: false });
    case OTHER_TAG:
      return Object.assign(base, { kind: "other", unitLine: unitText(r), unitBold: true, beep: "ack", vibrate: false });
    case UNCONFIGURED:
    case NOT_IN_DATA:
      return Object.assign(base, { kind: "unknown", unitLine: unitText(r), unitBold: true, beep: "error", vibrate: true });
    case TAG_UNKNOWN:
      // Product known, tag type not: the card only says to scan again; the reason is the warning line.
      return Object.assign(base, { kind: "unknown", unitLine: "Quét lại", unitBold: false, beep: "error", vibrate: true });
    case NO_TAG:
      // A definite instruction, not a failure: its own colour and sound, and a buzz so it is not missed.
      return Object.assign(base, { kind: "none", unitLine: NO_TAG_SUB, unitBold: false, beep: "triple", vibrate: true });
    case CONFIG:
      return Object.assign(base, { kind: "config", unitLine: r.source == null ? "" : r.source, unitBold: false, beep: "ack", vibrate: false });
    default:
      return Object.assign(base, { kind: "error", unitLine: r.error == null ? "" : r.error, unitBold: false, beep: "error", vibrate: true });
  }
}

function unitText(r) {
  return r.rfidUnit != null ? "Dán tem trên: " + String(r.rfidUnit).toUpperCase() : "";
}

// ---- product block

function field(fields, label, value, mono) {
  if (value == null || value === "") return;
  fields.push({ label, value: String(value), mono: !!mono });
}

function lineOf(fields) {
  // Java joins fields with three spaces and keeps a label with its value by a no-break space.
  return { fields, text: fields.map((f) => f.label + NBSP + f.value).join("   "), visible: fields.length > 0 };
}

/** "Parent QR:" line; the code itself is monospace only when it is a real parent QR. */
export function parentLine(r) {
  const fields = [];
  const parent = r.code != null ? parentSummary(r) : null;
  if (r.parentQr != null) field(fields, "Parent QR:", parent, true);
  else if (parent != null) fields.push({ label: "Parent QR:", value: parent, mono: false });
  return lineOf(fields);
}

/** Name and the code lines of the product block (MainActivity.renderPanel). */
export function productLines(r) {
  if (r.status === CONFIG) return { visible: false };
  const name = displayName(r);
  const id = [];
  if (r.productId != null && r.productId >= 0) field(id, "ID:", String(r.productId), false);
  if (r.code != null) field(id, "QR:", r.code, true);
  else if (r.input != null && (r.productId == null || r.productId < 0)) field(id, "Đầu vào:", r.input, true);
  const lot = [];
  field(lot, "Lô:", r.lot, false);
  field(lot, "HSD:", r.expiry, false);
  const sku = [];
  field(sku, "SKU:", r.sku, false);
  return {
    visible: true,
    name: name != null ? name : fallbackTitle(r),
    idQr: lineOf(id),
    parent: parentLine(r),
    lot: lineOf(lot),
    sku: lineOf(sku),
  };
}

/** "Tồn POS: ..." with its tone: normal | bad | stale. */
export function stockLine(r) {
  const s = hasProduct(r) ? stockSummary(r) : null;
  if (s == null) return { visible: false, text: "", tone: "normal" };
  const bad = r.stock == null && !r.stockLoading;
  // A failed refresh keeps the last numbers of the same store; say they are not fresh.
  const stale = r.stock != null && !r.stockLoading && r.stockError != null;
  // Lost stock is not in the number; say it is there so a count against Circa still adds up.
  const lost = missingNote(r.stock);
  return {
    visible: true,
    text: "Tồn POS: " + s + (lost != null ? " · " + lost : "") + (stale ? "  (chưa làm mới được, số lúc " + timeHms(r.stock.fetchedAt) + ")" : ""),
    tone: bad ? "bad" : stale ? "stale" : "normal",
  };
}

/** "Tồn NW: ..." with its tone: normal | bad | stale | setup. */
export function nwLine(r) {
  const s = hasProduct(r) ? nwSummary(r) : null;
  if (s == null) return { visible: false, text: "", tone: "normal", bold: true };
  const stale = r.nw != null && !r.nwLoading && r.nwError != null;
  const setup = r.nw == null && !r.nwLoading && !!r.nwSetup;
  const bad = r.nw == null && !r.nwLoading && !r.nwSetup;
  return {
    visible: true,
    text: "Tồn NW: " + s + (stale ? "  (chưa làm mới được, số lúc " + timeHms(r.nw.fetchedAt) + ")" : ""),
    tone: bad ? "bad" : stale ? "stale" : setup ? "setup" : "normal",
    bold: !setup,
  };
}

export function warningLine(r) {
  return r.warning != null ? { visible: true, text: "⚠ " + r.warning } : { visible: false, text: "" };
}

/** "Theo lô (n)" for a product-id lookup: lot, expiry, SKU, location and quantity; null when not applicable. */
export function lotRows(r) {
  const rows = r.byProductId && hasProduct(r) && r.stock != null ? lotRowsFromStock(r.stock) : null;
  if (rows == null || rows.length === 0) return null;
  const unit = r.stock.baseUnit != null ? " " + r.stock.baseUnit : "";
  const out = [];
  for (let i = 0; i < rows.length && i < MAX_PANEL_LOTS; i++) {
    const row = rows[i];
    out.push({
      head: "Lô " + (row.lot != null ? row.lot : "?") + (row.expiry != null ? " · HSD " + row.expiry : ""),
      where: (row.sku != null ? row.sku : "") + (row.sku != null && row.location != null ? " · " : "") + (row.location != null ? row.location : ""),
      qty: qty(row.onHand) + unit,
      negative: row.onHand < 0,
    });
  }
  return {
    title: "THEO LÔ (" + rows.length + ")",
    rows: out,
    more: rows.length > MAX_PANEL_LOTS ? "… còn " + (rows.length - MAX_PANEL_LOTS) + " lô, chạm để xem" : null,
  };
}

/** Everything under the card for the main screen. */
export function panelView(r) {
  const product = productLines(r);
  if (!product.visible) return { visible: false };
  const stock = stockLine(r);
  const nw = nwLine(r);
  return {
    visible: true,
    product,
    stock,
    nw,
    anyStock: stock.visible || nw.visible,
    warning: warningLine(r),
    lots: lotRows(r),
    showHistoryButton: hasProduct(r),
  };
}

// ---- scan history list and counters

/** One row of the scan history (HistoryAdapter). */
export function historyRow(r) {
  const name = displayName(r);
  let sub = timeHms(r.time);
  if (r.productId != null && r.productId >= 0) sub += "  ·  ID " + r.productId;
  if (r.code != null) sub += "  ·  " + r.code;
  else if (r.input != null && (r.productId == null || r.productId < 0)) sub += "  ·  " + r.input;
  // Setup errors are shown on the main panel, not repeated on every row.
  const st = hasProduct(r) && (r.stock != null || r.stockLoading) ? stockSummary(r) : null;
  const nw = hasProduct(r) && r.nw != null ? r.nw.epcCount + " thẻ" : null;
  let line = st != null ? "POS " + st : "";
  if (nw != null) line += (line === "" ? "" : "  ·  ") + "NW " + nw;
  return {
    tag: shortTag(r),
    color: tagColor(r),
    title: name != null ? name : r.error != null ? r.error : fallbackTitle(r),
    sub,
    stock: line,
  };
}

export function countersText(c) {
  return "Thường " + c.thuong + "  ·  Gập " + c.gap + "  ·  Không dán " + (c.none || 0) + "  ·  Khác/lỗi " + c.other;
}

/** Counts one new result like MainActivity.show: settings QRs are not counted. */
export function countScan(c, r) {
  if (r.status === TEM_THUONG) c.thuong++;
  else if (r.status === TEM_GAP) c.gap++;
  else if (r.status === NO_TAG) c.none = (c.none || 0) + 1;
  else if (r.status !== CONFIG) c.other++;
  return c;
}

/** TÌM ID button and field hint for each mode. */
export function findView(on) {
  return { button: on ? FIND_CANCEL : FIND_BUTTON, hint: on ? FIND_HINT : "Quét mã QR" };
}

// ---- detail popup

function infoRow(rows, label, value, mono) {
  if (value == null || value === "") return;
  rows.push({ label, value: String(value), mono: !!mono });
}

/** The EPC list under "Tồn NW": toggle text and, when dropped down, one row per tag. */
export function epcListView(r, opts) {
  const open = !!(opts && opts.open);
  const limit = opts && opts.limit != null ? opts.limit : MAX_EPC_ROWS;
  const s = r.nw;
  const list = s != null && s.epcs ? s.epcs : null;
  if (list == null || list.length === 0) return { visible: false, open: false, toggle: "", rows: [], more: null };
  const unit = s.baseUnit != null ? " " + s.baseUnit : "";
  const shown = Math.min(list.length, limit);
  const rows = [];
  if (open) {
    for (let i = 0; i < shown; i++) {
      const e = list[i];
      rows.push({ n: i + 1, epc: e.epc, qty: qty(e.quantity) + unit, text: (i + 1) + ".  " + e.epc + " · " + qty(e.quantity) + unit });
    }
  }
  return {
    visible: true,
    open,
    toggle: open ? "ẨN THẺ ▴" : "DS THẺ ▾",
    rows,
    more: open && list.length > shown ? "… còn " + (list.length - shown) + " thẻ nữa" : null,
  };
}

function stockSection(r) {
  const out = { total: "", sub: "", subTone: "normal", linesLabel: null, lines: [] };
  if (!hasProduct(r)) {
    out.total = "-";
    out.sub = "Chưa xác định được sản phẩm.";
    return out;
  }
  const s = r.stock;
  if (s == null) {
    out.total = r.stockLoading ? "Tồn POS: đang tải…" : "Tồn POS: chưa có số liệu";
    if (r.stockError != null) {
      out.sub = r.stockError;
      out.subTone = "bad";
    }
    return out;
  }
  out.total = "Tồn POS: " + stockSummary(r);
  let sub = "";
  if (s.storeName != null && s.storeName !== "") sub += s.storeName + " · ";
  sub += "cập nhật " + timeHms(s.fetchedAt);
  if (Math.abs((s.available == null ? s.onHand : s.available) - s.onHand) > 1e-9) sub += " · có thể bán " + qty(s.available);
  const lost = missingNote(s);
  if (lost != null) sub += " · " + lost + " (không tính vào tồn)";
  if (r.stockLoading) sub += " · đang làm mới…";
  if (r.stockError != null) sub += "\nLàm mới lỗi: " + r.stockError;
  out.sub = sub;

  let rows = 0;
  const unit = s.baseUnit != null ? " " + s.baseUnit : "";
  const skus = s.skus || [];
  for (const k of skus) {
    if (skus.length > 1) {
      out.lines.push({ text: "SKU " + k.sku + ": " + qty(k.onHand) + unit, bold: true, indent: 0 });
      rows++;
    }
    for (const loc of k.locations || []) {
      if (rows >= MAX_STOCK_ROWS) break;
      let locName = loc.name != null ? loc.name : loc.code;
      if (loc.code != null && loc.name != null && loc.code !== loc.name) locName += " (" + loc.code + ")";
      out.lines.push({ text: locName + ": " + qty(loc.onHand) + unit, bold: true, indent: 4 });
      rows++;
      for (const lot of loc.lots || []) {
        if (rows >= MAX_STOCK_ROWS) break;
        let t = "Lô " + (lot.number != null ? lot.number : lot.lot != null ? lot.lot : "?");
        if (lot.expiry != null) t += " · HSD " + lot.expiry;
        t += " · " + qty(lot.onHand) + unit;
        if (lot.doc != null) t += " · " + lot.doc;
        out.lines.push({ text: t, bold: false, indent: 16 });
        rows++;
      }
    }
  }
  if (rows >= MAX_STOCK_ROWS) out.lines.push({ text: "… còn nữa, xem đầy đủ trên Circa POS", bold: false, indent: 0 });
  out.linesLabel = rows > 0 ? "TỒN POS THEO VỊ TRÍ / LÔ" : null;
  return out;
}

function nwSection(r, epcsOpen) {
  if (!hasProduct(r)) {
    return { visible: false, total: "", sub: "", subTone: "normal", toggle: { visible: false, text: "" }, epcs: epcListView(r, { open: false }) };
  }
  const s = r.nw;
  const epcs = epcListView(r, { open: epcsOpen });
  const toggle = { visible: epcs.visible, text: epcs.toggle };
  if (s == null) {
    return {
      visible: true,
      total: "Tồn NW: " + (r.nwLoading ? "đang đếm thẻ…" : r.nwSetup ? "chưa cấu hình" : "chưa có số liệu"),
      sub: r.nwError != null ? r.nwError : "",
      subTone: r.nwError != null && !r.nwSetup ? "bad" : "normal",
      toggle,
      epcs,
    };
  }
  const unit = s.baseUnit != null ? " " + s.baseUnit : "";
  let sub = "Nextwaves " + (s.warehouseName != null ? s.warehouseName : nextwaves.warehouseLabel(s.warehouseId)) + " · cập nhật " + timeHms(s.fetchedAt);
  if (s.found) {
    if (s.consistent) {
      sub += " · khớp tổng NW";
    } else {
      sub += "\nChưa khớp: NW ghi " + qty(s.rfidStock) + unit + " trên thẻ, đếm sổ kho ra " + qty(s.epcQuantity) + unit;
    }
    if (s.verified) sub += " · đã tra từng thẻ";
    if (s.untaggedStock > 0) sub += " · chưa gắn thẻ " + qty(s.untaggedStock) + unit;
  }
  if (r.nwLoading) sub += " · đang làm mới…";
  if (r.nwError != null) sub += "\nLàm mới lỗi: " + r.nwError;
  return { visible: true, total: "Tồn NW: " + nwCountLine(s), sub, subTone: "normal", toggle, epcs };
}

/** Product images: which one is shown, its counter, or the message to show instead. */
export function imageView(r, index) {
  const urls = r.images && r.images.length > 0 ? r.images : r.detail && r.detail.images ? r.detail.images : [];
  if (urls.length === 0) {
    return { url: null, count: "", index: 0, total: 0, message: r.stockLoading ? "Đang tải ảnh…" : hasProduct(r) ? "Không có ảnh sản phẩm" : "" };
  }
  const i = index >= urls.length || index < 0 ? 0 : index;
  return { url: urls[i], count: (i + 1) + "/" + urls.length + (urls.length > 1 ? " · chạm để xem tiếp" : ""), index: i, total: urls.length, message: "" };
}

/** The detail popup (ScanDetailDialog.render). */
export function detailView(r, opts) {
  const epcsOpen = !!(opts && opts.epcsOpen);
  const name = displayName(r);
  const vol = r.detail != null ? r.detail.volumes : null;
  const info = [];
  if (r.productId != null && r.productId >= 0) infoRow(info, "Product ID", String(r.productId), false);
  infoRow(info, "SKU", r.sku, false);
  infoRow(info, "Mã QR", r.code, true);
  if (r.code != null) {
    infoRow(info, "Parent QR", parentSummary(r), r.parentQr != null);
    for (const row of nextwaves.labelRows(r.run)) infoRow(info, row.label, row.value, row.mono);
  }
  if (r.code == null && r.input != null && (r.productId == null || r.productId < 0)) infoRow(info, "Đầu vào", r.input, true);
  infoRow(info, "Lô", r.lot, false);
  infoRow(info, "Hạn dùng", r.expiry, false);
  infoRow(info, "Đơn vị trên QR", r.qrUnit, false);
  if (isTag(r) || r.status === UNCONFIGURED) infoRow(info, "Loại tem", tagLabel(r.tagType), false);
  else if (r.status === NO_TAG) infoRow(info, "Loại tem", "Không dán tem", false);
  let rfid = r.rfidUnit;
  // With Circa's tag configuration on the result the unit is already Circa's.
  // A product on the list of products without a label has no unit to tag, whatever Circa marks.
  const cu = r.detail != null && r.status !== NO_TAG && (r.tagSource == null || !r.tagSource.startsWith("Circa"))
    ? circa.rfidUnit(r.detail) : null;
  if (cu != null && (rfid == null || rfid.toLowerCase() !== String(cu.name).toLowerCase())) {
    rfid = (rfid != null ? rfid + " · " : "") + "Circa: " + cu.name;
  }
  infoRow(info, "Đơn vị dán tem", rfid, false);
  infoRow(info, "Nguồn cấu hình tem", r.tagSource, false);
  infoRow(info, "Dữ liệu local ghi", r.localTag, false);
  infoRow(info, "Số đăng ký", r.detail != null ? r.detail.registration : null, false);
  infoRow(info, "Quét lúc", timeDay(r.time), false);
  infoRow(info, "Kho lúc quét", r.storeLabel != null && r.storeLabel !== "" ? r.storeLabel : null, false);

  const w = r.status === ERROR ? r.error : r.warning;
  return {
    head: {
      color: tagColor(r),
      tag: headline(r),
      unit: r.status === NO_TAG ? NO_TAG_SUB
        : r.rfidUnit != null ? unitText(r) : r.status === ERROR ? "Quét lúc " + timeHms(r.time) : "",
    },
    name: name != null ? name : fallbackTitle(r),
    volumes: vol != null ? "Quy cách: " + vol : "",
    info,
    warn: w != null ? "⚠ " + w : "",
    showHistory: hasProduct(r),
    stock: stockSection(r),
    nw: nwSection(r, epcsOpen),
    image: imageView(r, opts && opts.imageIndex ? opts.imageIndex : 0),
  };
}

// ---- stock history popup

/**
 * The 30-day stock history popup (StockHistoryDialog.render). `state` is
 * { result, history (CircaClient.History shape or null), loading, error }.
 */
export function stockHistoryView(state) {
  const r = state.result;
  const n = displayName(r);
  const out = {
    title: "Lịch sử tồn · ID " + r.productId + " · " + HISTORY_DAYS + " ngày",
    name: n,
    sub: "",
    summary: null,
    moves: [],
    status: { text: "", tone: "muted" },
  };
  const h = state.history;
  if (h == null) {
    out.sub = r.storeLabel != null ? r.storeLabel : "";
    if (state.error != null) out.status = { text: state.error, tone: "bad" };
    else out.status = { text: state.loading ? "Đang tải lịch sử từ Circa…" : "", tone: "muted" };
    return out;
  }
  const v = buildHistoryView(h, h.fetchedAt, HISTORY_DAYS);
  out.sub = dayMonthYear(v.from) + " → " + dayMonthYear(v.to) + (h.storeName ? " · " + h.storeName : "");
  const unit = h.baseUnit != null ? " " + h.baseUnit : "";
  out.summary = [
    { label: "Tồn đầu kỳ (" + dayMonth(v.from) + ")", value: qty(v.opening) + unit, tone: "normal", bold: false },
    { label: "Nhập", value: signedQty(v.in), tone: "ok", bold: false },
    { label: "Xuất", value: signedQty(-v.out), tone: "bad", bold: false },
  ];
  // Moves inside the store should cancel out; show the gap rather than hide it in the totals.
  if (Math.abs(v.internalNet) > 1e-9) {
    out.summary.push({ label: "Chuyển nội bộ chưa khớp", value: signedQty(v.internalNet), tone: "warn", bold: false });
  }
  out.summary.push({ label: "Tồn hiện tại", value: qty(v.closing) + unit, tone: "normal", bold: true });
  out.moves = v.moves.map(moveRow);

  let st = v.moves.length === 0 ? "Không có giao dịch nào trong " + HISTORY_DAYS + " ngày." : v.moves.length + " giao dịch";
  st += (v.moves.length === 0 ? " Cập nhật " : " · cập nhật ") + timeHms(h.fetchedAt);
  if (state.loading) st += " · đang làm mới…";
  let tone = "muted";
  if (state.error != null) {
    st += "\nLàm mới lỗi: " + state.error;
    tone = "warn";
  }
  out.status = { text: st, tone };
  return out;
}

function moveRow(m) {
  const internal = isInternal(m.type);
  let lot = "";
  if (m.lot != null) lot += "Lô " + m.lot;
  if (m.expiry != null) lot += (lot ? " · " : "") + "HSD " + m.expiry;
  if (m.location != null) lot += (lot ? " · " : "") + m.location;
  let doc = "";
  if (m.ref != null) doc += m.ref;
  if (m.doc != null && m.doc !== m.ref) doc += (doc ? " · " : "") + m.doc;
  if (m.sku != null) doc += (doc ? " · " : "") + m.sku;
  const signed = m.sign * m.qty;
  return {
    title: shortDateTime(m.time) + "  " + moveTitle(m) + (internal ? " · nội bộ" : ""),
    lot,
    doc,
    qty: m.sign === 0 ? qty(m.qty) : signedQty(signed),
    // Internal moves do not change what the store holds: keep them visually quiet.
    qtyTone: internal || m.sign === 0 ? "quiet" : m.sign > 0 ? "ok" : "bad",
  };
}

// ---- store picker

function storeLabel(s) {
  return s.code == null || s.code === "" ? s.name : s.name + " (" + s.code + ")";
}

/**
 * "Chọn kho" (StoreActivity): rows filtered by `query` (diacritics ignored) and the status line.
 * `opts`: { currentId, loading, error }.
 */
export function storeListView(stores, query, opts) {
  const o = opts || {};
  if (o.loading) return { status: "Đang tải danh sách kho từ Circa…", action: null, rows: [] };
  if (o.error != null) return { status: "Không tải được danh sách kho: " + o.error, action: "THỬ LẠI", rows: [] };
  if (stores == null) return { status: "", action: null, rows: [] };
  const q = fold(query);
  const rows = [];
  for (const s of stores) {
    if (q === "" || fold(s.name).includes(q) || fold(s.code).includes(q)) {
      rows.push({ id: s.id, name: s.name, code: s.code ? s.code : s.id, current: s.id === o.currentId, label: storeLabel(s) });
    }
  }
  if (stores.length === 0) {
    return {
      status: "Khóa API Circa này không thấy kho nào. Kiểm tra lại khóa (đúng tài khoản có quyền kho) rồi thử lại.",
      action: "THỬ LẠI",
      rows,
    };
  }
  return { status: rows.length === stores.length ? stores.length + " kho" : rows.length + " / " + stores.length + " kho", action: null, rows };
}

// ---- camera

/** Red box text and hints for a camera that could not open (same wording as camera-test.html). */
export function cameraErrorView(err, opts) {
  const name = (err && err.name) || "Error";
  const msg = err && err.message ? ": " + err.message : "";
  const hints = [];
  if (name === "NotAllowedError") {
    // One text for both families, no platform detection.
    hints.push("iPhone: Cài đặt > Safari > Camera, chọn Cho phép");
    hints.push("Android: chạm biểu tượng ổ khóa cạnh địa chỉ trang, bật quyền Camera");
  }
  if (opts && opts.secure === false) hints.push("Trang phải mở qua https");
  return { text: "Không mở được camera: " + name + msg, hints };
}

// ---- setup screens and settings sheet

/** "Đã cài đặt xong" screen: counts and key hints only, never a key. */
export function setupDoneView(s) {
  const lines = [];
  lines.push("Đã nhận " + s.count + " mục cài đặt.");
  if (s.circaKeyHint) lines.push("Khóa Circa: " + s.circaKeyHint);
  if (s.nwKeyHint) lines.push("Khóa Nextwaves: " + s.nwKeyHint);
  if (s.storeLabel) lines.push("Kho: " + s.storeLabel);
  return {
    title: "Đã cài đặt xong",
    lines,
    warning: s.persistent ? null
      : "Trình duyệt này không nhớ được cài đặt (có thể đang duyệt riêng tư). Cài đặt sẽ mất khi đóng trang, lần sau phải mở lại link cài đặt.",
    button: "BẮT ĐẦU QUÉT",
  };
}

/**
 * Settings sheet: key hints (never full keys), store, warehouse, storage, the list of products
 * without a label (when `opts.noTag` is given) and the app version.
 */
export function settingsView(s, opts) {
  const o = opts || {};
  const tail = [];
  if (o.noTag != null) tail.push({ label: "DS không dán tem", value: o.noTag });
  tail.push({ label: "Phiên bản", value: o.version || "" });
  return {
    title: "Cài đặt",
    rows: [
      { label: "Khóa Circa", value: s.circaKeyHint || "chưa có" },
      { label: "Khóa Nextwaves", value: s.nwKeyHint || "chưa có" },
      { label: "Kho", value: s.storeLabel || "chưa chọn" },
      { label: "Kho Nextwaves", value: s.nwWarehouseLabel || "chưa xác định" },
      { label: "Lưu cài đặt trên máy", value: s.persistent ? "có" : "không (trình duyệt không nhớ)" },
    ].concat(tail),
    clearConfirm: !!o.clearConfirm,
    clearLabel: o.clearConfirm ? "BẤM LẦN NỮA ĐỂ XÓA" : "XÓA CÀI ĐẶT TRÊN MÁY NÀY",
    clearNote: o.clearConfirm ? "Xóa khóa và kho đã lưu trên máy này. Phải mở lại link cài đặt để dùng tiếp." : "",
  };
}

// ---- tag configuration screen ("Quản lý tem RFID", TagConfigActivity.java)

export const TAG_INPUT_HINT = "Product ID hoặc tên sản phẩm";
export const TAG_NO_KEY = "Chưa có khóa API Circa. Mở link cài đặt do quản lý gửi.";

/**
 * True when the chosen tag type or unit differs from what Circa has (TagConfigActivity.dirty).
 * `h` is the module that holds sameUnit / selectedUnit (circa.js; injectable for tests).
 */
export function tagDirty(s, h) {
  const lib = h || circa;
  if (s.cfg == null) return false;
  const typeChanged = s.selType == null ? s.cfg.typeTag != null
    : String(s.selType).toLowerCase() !== String(s.cfg.typeTag).toLowerCase();
  return typeChanged || !lib.sameUnit(s.selUnit, lib.selectedUnit(s.cfg));
}

/**
 * View model of the tag screen from the plain state object kept by the controller:
 * { hasKey, clientId, global, pid, name, volumes, cfg, selType, selUnit, saving, saveError,
 *   savedMsg, notice, status: {text, bad, retry, warn}, hits, confirm: {kind} | null }.
 */
export function tagScreenView(s, h) {
  const lib = h || circa;
  const view = {
    title: "Quản lý tem RFID",
    inputHint: TAG_INPUT_HINT,
    noKey: !s.hasKey,
    busy: !!s.saving,
    scope: {
      clientLabel: "CLIENT " + s.clientId,
      // Like the admin page: the global configuration is only offered to the Circa chain itself.
      showGlobal: s.clientId === 1,
      global: !!s.global,
      band: s.global
        ? { text: "Đang sửa GLOBAL: mặc định cho mọi chuỗi", kind: "global" }
        : { text: "Đang sửa CLIENT " + s.clientId + ": chỉ chuỗi này", kind: "client" },
    },
    status: s.hasKey ? {
      text: s.status ? s.status.text : "", bad: !!(s.status && s.status.bad), retry: !!(s.status && s.status.retry),
      warn: !!(s.status && s.status.warn),
    } : { text: TAG_NO_KEY, bad: true, retry: false, warn: false },
    hits: null,
    editor: null,
    confirm: null,
    canSave: false,
  };
  if (!s.hasKey) return view;
  if (s.hits) {
    view.hits = s.hits.map((x) => ({ title: x.productId + "  ·  " + (x.name != null ? x.name : ""), sub: x.volumes != null ? x.volumes : "" }));
  }
  const cfg = s.cfg;
  if (cfg != null) {
    const dirty = tagDirty(s, lib);
    const canSave = !s.saving && dirty && s.selType != null && s.selUnit != null;
    let current = "Hiện tại: " + lib.tagLine(cfg.typeTag, lib.unitLabel(cfg));
    if (!s.global && lib.hasTag(cfg) && lib.fromGlobal(cfg)) current += "  (đang theo Global)";
    let msg = null;
    // A failed save must win over "Sẽ đổi", or LƯU would look as if it did nothing.
    if (s.saveError != null) {
      msg = { text: s.saveError, kind: "bad" };
    } else if (s.saving) {
      msg = { text: "Đang lưu…", kind: "info" };
    } else if (dirty) {
      const missing = s.selType == null ? "Chọn loại tem." : s.selUnit == null ? "Chọn đơn vị RFID." : null;
      msg = { text: missing != null ? missing : "Sẽ đổi: " + lib.changeSummary(cfg, s.selType, s.selUnit), kind: "warn" };
    } else if (s.notice != null) {
      msg = { text: s.notice, kind: "warn" };
    } else if (s.savedMsg != null) {
      msg = { text: s.savedMsg, kind: "ok" };
    }
    view.canSave = canSave;
    view.editor = {
      pid: "Product ID " + s.pid,
      name: s.name != null ? s.name : "Sản phẩm " + s.pid,
      volumes: s.volumes != null ? "Quy cách: " + s.volumes : "",
      current,
      thuongOn: String(s.selType).toLowerCase() === "temthuong",
      gapOn: String(s.selType).toLowerCase() === "temgap",
      emptyUnits: (cfg.units || []).length === 0 ? "Sản phẩm chưa có đơn vị nào trên Circa để chọn." : null,
      units: (cfg.units || []).map((u) => {
        const on = lib.sameUnit(u, s.selUnit);
        const note = lib.unitNote(u, cfg.units);
        return { name: u.name, note, on, label: (on ? "●  " : "○  ") + u.name + (note === "" ? "" : "   ·   " + note) };
      }),
      msg,
      canSave,
      canUndo: !s.saving && dirty,
      saving: !!s.saving,
    };
  }
  if (s.confirm) {
    if (s.confirm.kind === "global") {
      view.confirm = {
        kind: "global",
        title: "Lưu cấu hình GLOBAL?",
        text: "Sản phẩm " + s.pid + ": " + lib.tagLine(s.selType, s.selUnit ? s.selUnit.name : null) + ".\nÁp dụng cho mọi chuỗi chưa có cấu hình riêng.",
        ok: "Lưu Global",
        cancel: "Hủy",
      };
    } else {
      view.confirm = {
        kind: "discard",
        title: "",
        text: "Thay đổi của sản phẩm " + s.pid + " chưa lưu. Bỏ thay đổi?",
        ok: "Bỏ thay đổi",
        cancel: "Ở lại",
      };
    }
  }
  return view;
}
