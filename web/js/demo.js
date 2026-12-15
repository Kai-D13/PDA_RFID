// Hand-written demo data for ?demo=1. Plain objects with the field names of LookupResult and the
// classes it references. Values come from the Java unit tests where one exists.
import { LookupResult, TEM_THUONG, TEM_GAP, UNCONFIGURED, ERROR, CONFIG, TAG_UNKNOWN, NO_TAG } from "./result.js";
import * as C from "./circa.js";
import * as NW from "./nextwaves.js";

// Literal demo data is passed through the real factories so every object has exactly the shape
// the parsers of circa.js / nextwaves.js produce.
function normStock(s) {
  return Object.assign(C.Stock(), s, {
    skus: s.skus.map((k) => Object.assign(C.SkuStock(), k, {
      locations: k.locations.map((l) => Object.assign(C.Location(), l, { lots: l.lots.map((x) => Object.assign(C.Lot(), x)) })),
    })),
  });
}
function normDetail(d) {
  return Object.assign(C.Detail(), d, { units: d.units.map((u) => Object.assign(C.Unit(), u)) });
}
function normNw(n) {
  return Object.assign(NW.EpcStock(), n, { epcs: n.epcs.map((e) => NW.Epc(e.epc, e.quantity)) });
}
function normRun(r) {
  return Object.assign(NW.LabelRun(), r);
}
function normHistory(h) {
  return Object.assign(C.History(), h, { moves: h.moves.map((m) => Object.assign(C.Move(), m)) });
}

// Inline SVG so the demo needs no network.
const IMG1 = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='400' height='300'><rect width='400' height='300' fill='#e8f0fa'/>"
  + "<rect x='120' y='60' width='160' height='180' rx='12' fill='#1f5fa8'/><text x='200' y='160' font-size='28' fill='#fff' text-anchor='middle'>Vita C</text></svg>");
const IMG2 = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='400' height='300'><rect width='400' height='300' fill='#fdf1e6'/>"
  + "<circle cx='200' cy='150' r='90' fill='#d9730d'/><text x='200' y='160' font-size='26' fill='#fff' text-anchor='middle'>Mặt sau</text></svg>");

function base(over) {
  const r = Object.assign(LookupResult(Date.now()), { storeLabel: "CIRCA LUMINA (POS0012)" }, over || {});
  if (r.stock) r.stock = normStock(r.stock);
  if (r.detail) r.detail = normDetail(r.detail);
  if (r.nw) r.nw = normNw(r.nw);
  if (r.run) r.run = normRun(r.run);
  return r;
}

function detail1467() {
  return {
    productId: 1467, name: "Vita C Glucose Mekophar (Hộp/46 túi/24 viên)", volumes: "Hộp 46 túi x 24 viên ngậm",
    registration: "893100929424", images: [IMG1, IMG2],
    units: [
      { name: "hộp", rate: 1104, base: false, rfid: true },
      { name: "túi", rate: 24, base: false, rfid: false },
      { name: "viên", rate: 1, base: true, rfid: false },
    ],
  };
}

function stock1467(now) {
  return {
    productId: 1467, baseUnit: "viên", onHand: 3312, available: 3312 - 48, fetchedAt: now - 20000, storeId: "s1", storeName: "CIRCA LUMINA",
    skus: [{
      sku: "CIRCA.MEK-VIT-001", sellerCode: "CIRCA", onHand: 3312,
      locations: [
        { code: "A-01-02", name: "A-01-02", onHand: 2208, lots: [
          { lot: "429457-080930", number: "429457", expiry: "08/09/2030", doc: null, onHand: 1104 },
          { lot: "416797-140330", number: "416797", expiry: "14/03/2030", doc: "PO-88121", onHand: 1104 },
        ] },
        { code: "RECV", name: "Khu nhận hàng", onHand: 1104, lots: [
          { lot: "431002-010131", number: "431002", expiry: "01/01/2031", doc: null, onHand: 1104 },
        ] },
      ],
    }],
  };
}

function nw1467(now) {
  const epcs = [];
  for (let i = 0; i < 3; i++) epcs.push({ epc: "E28011606000020" + (3100 + i) + "A", quantity: 1104 });
  return {
    found: true, warehouseId: "7b9fde8f-a55a-4c48-ac58-0e3b4cdbd2b7", warehouseName: "LUMINA", epcs, baseUnit: "viên",
    epcCount: 3, epcQuantity: 3312, rfidStock: 3312, systemStock: 3312, untaggedStock: 0, consistent: true, verified: true,
    fetchedAt: now - 15000,
  };
}

/** Result names the demo screen offers. */
export const DEMO_NAMES = ["thuong", "gap", "unconfigured", "neterror", "byid", "longname", "loading", "config", "tagunknown", "notag"];

/** A fresh result object for a demo name (new time each call). */
export function demoResult(name) {
  const now = Date.now();
  switch (name) {
    case "thuong":
      return base({
        status: TEM_THUONG, tagType: "temthuong", productId: 1467, productName: "Vita C Glucose Mekophar (Hộp/46 túi/24 viên)",
        rfidUnit: "hộp", tagSource: "Circa · Client 1", code: "1794363702000C11", source: "Circa", sku: "CIRCA.MEK-VIT-001",
        lot: "429457", expiry: "08/09/2030", qrUnit: "viên", images: [], stock: stock1467(now), detail: detail1467(), nw: nw1467(now),
        parentQr: "1792663313190C187",
        run: { found: true, parentQr: "1792663313190C187", unitUid: "1794363702000C11", epc: "E280116060000203100A", tagStatus: "MAPPED", total: 3, mapped: 2, fetchedAt: now },
      });
    case "gap":
      return base({
        status: TEM_GAP, tagType: "temgap", productId: 4751, productName: "Siro ho Prospan 100ml", rfidUnit: "lốc",
        tagSource: "Circa · Global", localTag: "Tem thường · hộp", code: "1794363702000C12", sku: "CIRCA.AAA-001", lot: "416797",
        expiry: "14/03/2030", qrUnit: "chai",
        stock: { productId: 4751, baseUnit: "chai", onHand: 86, available: 86, fetchedAt: now - 5000, storeId: "s1", storeName: "CIRCA LUMINA",
          skus: [{ sku: "CIRCA.AAA-001", sellerCode: "CIRCA", onHand: 86, locations: [{ code: "B-02", name: "B-02", onHand: 86,
            lots: [{ lot: "416797-140330", number: "416797", expiry: "14/03/2030", doc: null, onHand: 86 }] }] }] },
        detail: { productId: 4751, name: "Siro ho Prospan 100ml", volumes: "Hộp 1 chai 100ml", registration: null, images: [],
          units: [{ name: "lốc", rate: 6, base: false, rfid: true }, { name: "chai", rate: 1, base: true, rfid: false }] },
        nw: { found: true, warehouseId: "w", warehouseName: "LUMINA", epcs: [], baseUnit: "chai", epcCount: 14, epcQuantity: 84,
          rfidStock: 86, systemStock: 86, untaggedStock: 2, consistent: false, verified: false, fetchedAt: now - 9000 },
        parentSelf: true, parentQr: "1794363702000C12",
      });
    case "unconfigured":
      return base({
        status: UNCONFIGURED, tagType: null, productId: 2210, productName: "Khẩu trang y tế 4 lớp", tagSource: "dữ liệu local",
        code: "1794363702000C13", sku: "CIRCA.KT-004", warning: "Circa chưa cấu hình tem cho sản phẩm này; đang hiện theo dữ liệu local.",
        nwSetup: true, nwError: "Kho này chưa có kho Nextwaves",
        stockError: "Circa lỗi HTTP 500",
      });
    case "neterror":
      return base({
        status: ERROR, tagType: null, productId: -1, input: "1794363702000C14", error: "Không gọi được Circa: TypeError: Failed to fetch",
        code: null,
      });
    case "byid":
      return base({
        status: TEM_THUONG, tagType: "temthuong", productId: 4751, byProductId: true, input: "4751", productName: "Siro ho Prospan 100ml",
        rfidUnit: "hộp", tagSource: "Circa · Client 1",
        stock: lotsStock(now),
        detail: { productId: 4751, name: "Siro ho Prospan 100ml", volumes: "Hộp 1 chai 100ml", registration: null, images: [],
          units: [{ name: "hộp", rate: 24, base: false, rfid: true }, { name: "chai", rate: 1, base: true, rfid: false }] },
        nw: { found: true, warehouseId: "w", warehouseName: "LUMINA", epcs: [], baseUnit: "chai", epcCount: 4, epcQuantity: 91, rfidStock: 91, systemStock: 91, untaggedStock: 0, consistent: true, verified: true, fetchedAt: now - 4000 },
      });
    case "longname":
      return base({
        status: TEM_GAP, tagType: "temgap", productId: 9021,
        productName: "Viên uống bổ sung vitamin và khoáng chất tổng hợp dành cho người lớn tuổi có bệnh lý nền tim mạch và tiểu đường hộp 120 viên nén bao phim",
        rfidUnit: "hộp", tagSource: "Circa · Client 1", code: "1794363702000C15", sku: "CIRCA.VIT-120", lot: "LOT-2026-09-A1B2C3D4", expiry: "30/11/2029",
        parentQr: "1792663313190C999",
        stock: { productId: 9021, baseUnit: "viên", onHand: 1200, available: 1200, fetchedAt: now, storeId: "s1", storeName: "CIRCA LUMINA", skus: [{ sku: "CIRCA.VIT-120", sellerCode: "CIRCA", onHand: 1200, locations: [] }] },
        detail: { productId: 9021, name: null, volumes: null, registration: null, images: [], units: [{ name: "hộp", rate: 120, base: false, rfid: true }, { name: "viên", rate: 1, base: true, rfid: false }] },
        nwError: "Nextwaves lỗi HTTP 500",
      });
    case "loading":
      return base({
        status: TEM_THUONG, tagType: "temthuong", productId: 1467, productName: "Vita C Glucose Mekophar (Hộp/46 túi/24 viên)",
        rfidUnit: "hộp", tagSource: "Circa · Client 1", code: "1794363702000C16", sku: "CIRCA.MEK-VIT-001", lot: "429457", expiry: "08/09/2030",
        stockLoading: true, nwLoading: true, parentLoading: true,
      });
    case "tagunknown":
      return base({
        status: TAG_UNKNOWN, tagType: null, productId: 1467, productName: "Vita C Glucose Mekophar (Hộp/46 túi/24 viên)",
        code: "1794363702000C17", sku: "CIRCA.MEK-VIT-001", warning: "Chưa lấy được loại tem từ Circa, quét lại.",
        stock: stock1467(now), detail: detail1467(),
      });
    case "notag":
      return base({
        status: NO_TAG, tagType: null, productId: 16731, productName: "Kẹo C Vịt Đại Uy (Lốc/20c/20viên)",
        tagSource: "Danh sách không dán tem · cập nhật 15/12/2026", code: "1794363702000C18", sku: "CIRCA.KEO-001",
        stock: { productId: 16731, baseUnit: "lốc", onHand: 12, available: 12, fetchedAt: now, storeId: "s1", storeName: "CIRCA LUMINA",
          skus: [{ sku: "CIRCA.KEO-001", sellerCode: "CIRCA", onHand: 12, locations: [] }] },
        nwSetup: true, nwError: "Kho này chưa có kho Nextwaves",
      });
    case "config":
      return base({ status: CONFIG, tagType: null, source: "Đã lưu khóa Circa và Nextwaves vào máy này", code: null });
    default:
      throw new Error("unknown demo result: " + name);
  }
}

function lotsStock(now) {
  const lots = [];
  const spec = [["429457", "08/09/2030", 9], ["416797", "14/03/2030", 24], ["431002", "01/01/2031", 12], ["400100", "05/05/2029", 3],
    ["401200", "11/11/2029", 7], ["402300", "02/02/2030", 5], ["403400", "03/03/2030", 8], ["404500", "04/04/2030", 4],
    ["405600", "06/06/2030", 6], ["406700", "07/07/2030", 2], ["407800", "08/08/2030", 10], ["408900", "09/09/2030", 1]];
  for (const [n, e, q] of spec) lots.push({ lot: n + "-" + e.slice(0, 2) + e.slice(3, 5) + e.slice(8), number: n, expiry: e, doc: null, onHand: q });
  return {
    productId: 4751, baseUnit: "chai", onHand: 91, available: 91, fetchedAt: now - 3000, storeId: "s1", storeName: "CIRCA LUMINA",
    skus: [{ sku: "CIRCA.AAA-001", sellerCode: "CIRCA", onHand: 91, locations: [{ code: "B-02", name: "B-02", onHand: 91, lots }] }],
  };
}

/** What a finished lookup of the "loading" demo looks like. */
export function completeLoading(r) {
  const now = Date.now();
  r.stockLoading = false;
  r.nwLoading = false;
  r.parentLoading = false;
  r.stock = normStock(stock1467(now));
  r.detail = normDetail(detail1467());
  r.nw = normNw(nw1467(now));
  r.parentQr = "1792663313190C187";
  r.run = normRun({ found: true, parentQr: "1792663313190C187", unitUid: "1794363702000C16", epc: "E280116060000203100B", tagStatus: "MAPPED", total: 1, mapped: 1, fetchedAt: now });
}

/** A CircaClient.History for the stock-history popup. */
export function demoHistory() {
  const now = Date.now();
  const day = 24 * 3600000;
  return normHistory({
    onHandNow: 3312, baseUnit: "viên", fetchedAt: now, storeId: "s1", storeName: "CIRCA LUMINA",
    moves: [
      { time: now - 29 * day, type: "PURCHASE_ORDER", sign: 1, qty: 2208, lot: "416797", expiry: "14/03/2030", sku: "CIRCA.MEK-VIT-001", location: "RECV", ref: "PO-88121", doc: "PO-88121" },
      { time: now - 28 * day, type: "COMPLETED_PURCHASE_ORDER", sign: -1, qty: 2208, lot: "416797", expiry: "14/03/2030", sku: "CIRCA.MEK-VIT-001", location: "RECV", ref: "PO-88121", doc: null },
      { time: now - 28 * day + 3600000, type: "COMPLETED_PUT", sign: 1, qty: 2208, lot: "416797", expiry: "14/03/2030", sku: "CIRCA.MEK-VIT-001", location: "A-01-02", ref: null, doc: null },
      { time: now - 20 * day, type: "SALE_ORDERED", sign: -1, qty: 1104, lot: "429457", expiry: "08/09/2030", sku: "CIRCA.MEK-VIT-001", location: "A-01-02", ref: "SO-5521", doc: "INV-9001" },
      { time: now - 9 * day, type: "TRANSFER_IN", sign: 1, qty: 1104, lot: "431002", expiry: "01/01/2031", sku: "CIRCA.MEK-VIT-001", location: "RECV", ref: "TR-310", doc: null },
      { time: now - 2 * day, type: "SALE_ORDERED", sign: -1, qty: 24, lot: "429457", expiry: "08/09/2030", sku: null, location: null, ref: null, doc: null },
      { time: now - 90 * day, type: "SALE_ORDERED", sign: -1, qty: 500, lot: null, expiry: null, sku: null, location: null, ref: null, doc: null },
    ],
  });
}

export function demoStores() {
  const mk = (id, code, name) => Object.assign(C.Store(), { id, code, name, clientId: 1 });
  return [
    mk("s1", "POS0012", "CIRCA LUMINA"),
    mk("s2", "POS0059", "CIRCA TAM VIET"),
    mk("s3", "POS0084", "CIRCA KHO BẮC NINH"),
    mk("s4", "POS0068", "CIRCA FLORITA"),
    mk("s5", "", "KHO TỔNG HUB LÝ THƯỜNG KIỆT"),
  ];
}

// ---- tag configuration screen demo: a fake resolver over real-shaped TagConfig objects

const D_UNIT = (id, name, master, code, rate, base, rfid) => '{"id":"' + id + '","unit":"' + name + '","base_unit":' + base
  + ',"convert_rate":' + rate.toFixed(1) + ',"code":"' + code + '","master_unit_code":"' + master + '","status":"ACTIVE","is_rfid_unit":' + rfid + "}";
const D_CLIENT = '{"success":true,"data":{"items":[{"product_id":4751,"type_tag":"temthuong","configured":true,'
  + '"rfid_unit_code":"box","rfid_unit_name":"hộp","rfid_config_scope":"CUSTOMER","retail_units":['
  + D_UNIT("d99933d6", "hộp", "box", "QwuBYMCJb", 1, true, true) + "," + D_UNIT("657207f9", "lốc", "lot", "EBhVqLvUf", 4, false, false) + ","
  + D_UNIT("aa11bb22", "thùng", "carton", "XyZ", 24, false, false) + '],"rfid_unit_options":[]}]}}';
const D_GLOBAL = '{"success":true,"data":{"items":[{"product_id":4751,"type_tag":"temgap","configured":true,'
  + '"rfid_unit_code":"lot","rfid_unit_name":"lốc","rfid_config_scope":"GLOBAL","retail_units":[],"rfid_unit_options":['
  + D_UNIT("63adcb41", "lốc", "lot", "", 4, false, true) + "," + D_UNIT("bcbf7663", "hộp", "box", "", 1, true, false) + ']}]}}';

function demoSameUnit(a, b) {
  if (a == null || b == null) return a === b;
  if (a.id != null && b.id != null) return a.id === b.id;
  return a.name != null && String(a.name).toLowerCase() === String(b.name).toLowerCase();
}
function demoChangeSummary(c, typeTag, unit) {
  let b = "";
  const oldTag = c == null ? null : c.typeTag;
  if (typeTag != null && String(typeTag).toLowerCase() !== String(oldTag).toLowerCase()) b += C.tagLabel(oldTag) + " → " + C.tagLabel(typeTag);
  const old = c == null ? null : C.selectedUnit(c);
  if (unit != null && !demoSameUnit(old, unit)) {
    if (b) b += " · ";
    b += (old != null ? old.name : c != null && c.unitName != null ? c.unitName : "chưa chọn") + " → " + unit.name;
  }
  return b;
}

/** circa.js for the demo; the helpers only a later circa.js has are stood in by ports of the Java. */
export const DEMO_CIRCA = Object.assign({}, C, {
  sameUnit: C.sameUnit || demoSameUnit,
  changeSummary: C.changeSummary || demoChangeSummary,
});

export function demoTagSettings() {
  return { hasCircaKey: () => true, circaClientId: () => 1, circaKeyHint: () => "Basic …demo" };
}

export function demoTagResolver() {
  const store = { client: C.parseTagConfigs(D_CLIENT, false)[0], global: C.parseTagConfigs(D_GLOBAL, true)[0] };
  const ok = (value) => ({ ok: true, value, message: null, http: 200 });
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const api = {
    // Demo switch: the next save answers "outcome unknown" and the read-back after it is slow.
    uncertainNext: false,
    slowLoad: false,
    tagContextCurrent: () => true,
    async tagLookup(raw) {
      await pause(200);
      if (/^\d+$/.test(raw.trim())) return { kind: "product", productId: Number(raw), name: "Siro ho Prospan 100ml", volumes: "Hộp 1 chai 100ml" };
      return { kind: "hits", text: raw, hits: [
        { productId: 4751, name: "Siro ho Prospan 100ml", volumes: "Hộp 1 chai 100ml" },
        { productId: 1467, name: "Vita C Glucose Mekophar (Hộp/46 túi/24 viên)", volumes: "Hộp 46 túi x 24 viên ngậm" },
      ] };
    },
    async loadTagConfig(pid, global, known) {
      await pause(api.slowLoad ? 60000 : 200);
      const cfg = global ? store.global : store.client;
      return { reply: ok(cfg), name: known && known.name != null ? known.name : "Siro ho Prospan 100ml", volumes: known && known.volumes != null ? known.volumes : "Hộp 1 chai 100ml", ctx: { demo: true } };
    },
    async saveTagConfig(pid, global, typeTag, unit) {
      await pause(500);
      if (api.uncertainNext) {
        api.uncertainNext = false;
        api.slowLoad = true;
        return { ok: false, uncertain: true, http: 0, message: "Hết thời gian chờ", value: null };
      }
      const cfg = global ? store.global : store.client;
      cfg.typeTag = typeTag;
      cfg.configured = true;
      cfg.unitName = unit.name;
      for (const u of cfg.units) u.selected = demoSameUnit(u, unit);
      return ok(cfg);
    },
    tagChanged() {},
  };
  return api;
}
