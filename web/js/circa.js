// Calls to the Circa POS API (api.v2.circa.vn) with a personal/service API key.
// Port of app/src/main/java/com/buymed/rfidtag/CircaClient.java (the Java ran against the real
// API and is the source of truth). Read:
//  - GET  /v1/authz/me                                     stores the key can see
//  - GET  /v1/pos/{store}/qr/{code}                        QR code -> product, SKU, lot, expiry
//  - GET  /v1/inventory/admin/stock/search                 stock of one product in one store
//  - GET  /v1/pos/{store}/product/{id}                     name, pack size, images, unit conversions
//  - POST /v1/inventory/history                            every stock movement of one product in one store
//  - POST /v1/product/admin/[client-]rfid-tag-types/list   RFID tag type + tag unit of one product
//  - GET  /v1/product?query=...name_or_id=...              products by name or id (tag screen)
// Write (the tag screen only):
//  - PUT  /v1/product/admin/{id}/[client-]rfid-tag-type    save tag type + tag unit of one product
// Not ported (the web app does not use it): the Global sync (catalogue paging, tag lists of many
// products).
//
// Conventions of the port:
//  - Java nested classes are plain objects with the same field names. The factory named like the
//    class (Stock(), TagConfig(), Reply(), ...) returns one with the Java default values.
//  - Java instance methods are functions taking the object first: label(store), rfidUnit(detail),
//    unit(detail, name), hasTag(cfg), selectedUnit(cfg), unitLabel(cfg), fromGlobal(cfg), signed(move).
//  - Reply keeps the Java fields: ok, http, errorCode, message, networkError, elapsedMs, value.
//  - Calls are async: x(auth, ..., deps). auth is either an Auth(...) object {header, storeId,
//    clientId, storeName} or settings-like {key, storeId, clientId, storeName} (then read as
//    Auth.of). deps (all optional): fetch, now (ms clock), timeoutMs (one budget for the whole
//    call), onLine (boolean or function; default navigator.onLine).
//  - Parsing is pure and separate from transport: parseX(text) is what x(auth, ...) uses.
// Browser only APIs used: fetch, AbortController, TextDecoder, Intl.Collator. No DOM, no storage.

export const BASE_URL = "https://api.v2.circa.vn";

const INT_MAX = 2147483647;

// ------------------------------------------------------------------ models (factories)

/**
 * What a call needs from the settings. Works with or without `new`; returns a plain object.
 * Same defaults as the Java constructor: null -> "", clientId <= 0 -> 1.
 */
export function Auth(header, storeId, clientId, storeName) {
  const id = Number(clientId);
  return {
    header: header == null ? "" : String(header),
    storeId: storeId == null ? "" : String(storeId),
    clientId: id > 0 ? id : 1,
    storeName: storeName == null ? "" : String(storeName),
  };
}

/** Auth.of(Settings): the key and store id go through headerSafe, the key gets "Bearer ". */
Auth.of = function (s) {
  const o = s || {};
  return Auth(circaAuthorizationHeader(o.key), headerSafe(o.storeId), o.clientId,
    o.storeName == null ? "" : jtrim(String(o.storeName)));
};

/**
 * Outcome of one call; value is set only when ok.
 * uncertain: only for a call that changes data (PUT) and is not ok: true when the request may
 * have reached Circa and what it did is unknown (a 2xx answer that cannot be read, a body that
 * stalls or breaks off, a timeout, a connection lost after sending, a 5xx page that is not
 * Circa's own error). The caller must then read the data again instead of assuming it is
 * unchanged. False when nothing was sent (bad header, nothing to send, device offline), when
 * Circa or a proxy refused it (any 4xx, or Circa's error body), and always for reads.
 */
export function Reply() {
  return { ok: false, http: 0, errorCode: null, message: null, networkError: false, elapsedMs: 0, value: null, uncertain: false };
}

export function Store() {
  return { id: null, code: null, name: null, clientId: 0 };
}

export function QrInfo() {
  return { productId: -1, productName: null, sku: null, lot: null, expiry: null, unit: null, images: [] };
}

export function Unit() {
  return { name: null, rate: 0, base: false, rfid: false };
}

export function Detail() {
  return { productId: -1, name: null, volumes: null, registration: null, images: [], units: [] };
}

/** One unit a product's RFID tag can be put on. */
export function TagUnit() {
  return { id: null, name: null, code: null, rate: 0, base: false, selected: false };
}

/** RFID tag configuration of one product in one scope (global, or the chain of the key). */
export function TagConfig() {
  return {
    productId: -1, typeTag: null, configured: false, unitCode: null, unitName: null, scope: null,
    global: false, fetchedAt: 0, units: [],
  };
}

export function Lot() {
  return { lot: null, number: null, expiry: null, doc: null, onHand: 0 };
}

/** One lot in one location of one SKU: a line of the "Theo lô" list. */
export function LotRow() {
  return { lot: null, expiry: null, sku: null, location: null, onHand: 0, expiryKey: INT_MAX };
}

/**
 * One stock movement from /v1/inventory/history. sign: +1 in, -1 out, 0 neither.
 * missing: the move is in the lost-stock location, which is not part of the store's stock.
 * lost: a shelf move whose other half is in the lost-stock location (written off as lost, or found again).
 */
export function Move() {
  return {
    time: 0, type: null, sign: 0, qty: 0, lot: null, expiry: null, sku: null, location: null, ref: null, doc: null,
    missing: false, lost: false,
  };
}

/** Every movement Circa has for one product in one store (it has no date filter). */
export function History() {
  return { moves: [], onHandNow: 0, baseUnit: null, fetchedAt: 0, storeId: "", storeName: null };
}

/** The last `days` days of a History, newest first, with the totals shown on top. */
export function HistoryView() {
  return { moves: [], days: 0, from: 0, to: 0, opening: 0, in: 0, out: 0, internalNet: 0, closing: 0 };
}

/**
 * Location Circa moves stock to when a count does not find it ("Kho thất lạc"). Circa keeps that
 * quantity in a SKU's on_hand_qty; the store does not have it, so it is taken out here.
 */
export const MISSING_LOCATION = "WH-MISSING";

/** missing: the lost-stock location, shown but not counted as stock. */
export function Location() {
  return { code: null, name: null, onHand: 0, missing: false, lots: [] };
}

/** onHand: what the store holds (Circa's on-hand quantity less the lost stock); missing: the lost stock. */
export function SkuStock() {
  return { sku: null, sellerCode: null, onHand: 0, missing: 0, locations: [] };
}

/**
 * Stock of one product in one store, summed over its SKUs (one per seller). onHand is what the
 * store holds; missing is the quantity in the lost-stock location, which onHand leaves out.
 */
export function Stock() {
  return {
    productId: -1, baseUnit: null, onHand: 0, missing: 0, available: 0, skus: [], fetchedAt: 0, storeId: "", storeName: null,
  };
}

// ------------------------------------------------------------------ instance methods of the Java models

/** Store.label(): label used in lists and the header. */
export function label(store) {
  return store.code == null || store.code === "" ? store.name : store.name + " (" + store.code + ")";
}

/** Detail.rfidUnit(): unit flagged for RFID on Circa, or null. */
export function rfidUnit(detail) {
  for (const u of detail.units || []) if (u.rfid) return u;
  return null;
}

/** Detail.unit(name): unit by name (case-insensitive), or null. */
export function unit(detail, name) {
  if (name == null) return null;
  const n = jtrim(String(name));
  for (const u of detail.units || []) if (u.name != null && equalsIgnoreCase(u.name, n)) return u;
  return null;
}

/** TagConfig.hasTag() */
export function hasTag(config) {
  return config.typeTag != null;
}

/** TagConfig.selectedUnit(): the unit flagged as RFID unit, else the one named like unitName, else null. */
export function selectedUnit(config) {
  const units = config.units || [];
  for (const u of units) if (u.selected) return u;
  if (config.unitName != null) {
    for (const u of units) if (equalsIgnoreCase(config.unitName, u.name)) return u;
  }
  return null;
}

/** TagConfig.unitLabel(): name of the RFID unit, the configured name, else the flagged unit. */
export function unitLabel(config) {
  if (config.unitName != null) return config.unitName;
  const u = selectedUnit(config);
  return u == null ? null : u.name;
}

/** TagConfig.fromGlobal(): the values really come from the global configuration. */
export function fromGlobal(config) {
  return config.scope != null ? equalsIgnoreCase("GLOBAL", config.scope) : Boolean(config.global);
}

/** Move.signed() */
export function signed(move) {
  return move.sign * move.qty;
}

// ------------------------------------------------------------------ calls

export async function stores(auth, deps) {
  const r = Reply();
  const text = await request(auth, "GET", "/v1/authz/me", null, 0, "pos", false, r, deps);
  if (text === null) return r;
  try {
    r.value = parseStores(text);
    r.ok = true;
  } catch (e) {
    bad(r, e);
  }
  return r;
}

export async function qr(auth, code, deps) {
  const r = Reply();
  const a = normAuth(auth);
  const text = await request(a, "GET", "/v1/pos/" + enc(a.storeId) + "/qr/" + enc(code), null, 0, "pos", false, r, deps);
  if (text === null) {
    // Circa answers unknown codes with a generic HTTP 500, so say both possibilities.
    if (!r.networkError && r.http >= 500) {
      r.message = "Circa không tra được mã này (mã chưa có trên Circa, hoặc hệ thống Circa đang lỗi).";
    }
    return r;
  }
  try {
    r.value = parseQr(text);
    r.ok = r.value.productId >= 0;
    if (!r.ok) {
      r.errorCode = "NO_PRODUCT";
      r.message = "Circa không trả về product_id cho mã này.";
    }
  } catch (e) {
    bad(r, e);
  }
  return r;
}

export async function stock(auth, productId, deps) {
  const r = Reply();
  const a = normAuth(auth);
  const now = nowOf(deps);
  const text = await request(a, "GET", stockPath(a.storeId, productId), null, 0, "pos", false, r, deps);
  if (text === null) return r;
  try {
    r.value = parseStock(text, productId);
    r.value.fetchedAt = now();
    r.value.storeId = a.storeId;
    r.value.storeName = a.storeName;
    r.ok = true;
  } catch (e) {
    bad(r, e);
  }
  return r;
}

export async function detail(auth, productId, deps) {
  const r = Reply();
  const a = normAuth(auth);
  const text = await request(a, "GET", "/v1/pos/" + enc(a.storeId) + "/product/" + toId(productId), null, 0, "pos", false, r, deps);
  if (text === null) return r;
  try {
    r.value = parseDetail(text);
    r.ok = true;
  } catch (e) {
    bad(r, e);
  }
  return r;
}

/**
 * All stock movements of one product of one seller in the store. The API returns the whole
 * log (no date filter, no paging), so the caller cuts it down with historyView.
 */
export async function history(auth, productId, sellerCode, deps) {
  const r = Reply();
  const a = normAuth(auth);
  const now = nowOf(deps);
  const body = JSON.stringify({
    pos_id: a.storeId,
    product_id: toId(productId),
    seller_code: sellerCode == null ? "" : String(sellerCode),
  });
  const text = await request(a, "POST", "/v1/inventory/history", body, MAX_HISTORY_BYTES, "pos", false, r, deps);
  if (text === null) {
    if (r.errorCode === TOO_LARGE) {
      r.message = "Sản phẩm có quá nhiều giao dịch để tải trên máy này. Xem lịch sử trên Circa POS.";
    }
    return r;
  }
  try {
    r.value = parseHistory(text, productId);
    r.value.fetchedAt = now();
    r.value.storeId = a.storeId;
    r.value.storeName = a.storeName;
    r.ok = true;
  } catch (e) {
    bad(r, e);
  }
  return r;
}

// ------------------------------------------------------------------ RFID tag configuration (read)

export const TAG_DENIED = "Khóa API Circa không có quyền với cấu hình tem RFID";

export function tagListPath(global) {
  return "/v1/product/admin/" + (global ? "rfid-tag-types" : "client-rfid-tag-types") + "/list";
}

/**
 * Tag type + RFID unit of one product, global or of the chain of the key. `fast` uses the
 * short time budget: it runs inside a scan.
 */
export async function tagConfig(auth, productId, global, fast, deps) {
  const r = Reply();
  const now = nowOf(deps);
  const pid = toId(productId);
  const body = '{"product_ids":[' + pid + "]}";
  const text = await tagRequest(auth, "POST", tagListPath(global), body, fast, r, deps);
  if (text === null) return r;
  try {
    const all = parseTagConfigs(text, global);
    for (const c of all) {
      if (c.productId === pid) r.value = c;
    }
    if (r.value === null) {
      r.errorCode = "NOT_FOUND";
      r.message = "Circa không có sản phẩm " + pid + ".";
      return r;
    }
    r.value.fetchedAt = now();
    r.ok = true;
  } catch (e) {
    bad(r, e);
  }
  return r;
}

/**
 * The admin page calls these endpoints as app "admin"; this app is "pos" everywhere else. A
 * refusal as "pos" is tried once more as "admin".
 */
async function tagRequest(auth, method, path, body, fast, r, deps) {
  let text = await request(auth, method, path, body, 0, "pos", fast, r, deps);
  if (text === null && r.http === 403) {
    const second = Reply();
    text = await request(auth, method, path, body, 0, "admin", fast, second, deps);
    r.http = second.http;
    r.errorCode = second.errorCode;
    r.message = second.message;
    r.networkError = second.networkError;
    r.uncertain = second.uncertain;
    r.elapsedMs += second.elapsedMs;
  }
  if (text === null && r.http === 403) r.message = TAG_DENIED + ".";
  return text;
}

export function parseTagConfigs(text, global) {
  const data = getObject(parseObject(text), "data");
  const out = [];
  const items = optArray(data, "items");
  for (let i = 0; items !== null && i < items.length; i++) {
    const o = objAt(items, i);
    if (o !== null) out.push(parseTagConfig(o, global));
  }
  return out;
}

export function parseTagConfig(o, global) {
  const c = TagConfig();
  c.global = Boolean(global);
  c.productId = optLong(o, "product_id", -1);
  c.typeTag = normalizeTag(str(o, "type_tag"));
  c.configured = optBoolean(o, "configured", c.typeTag !== null);
  c.unitCode = str(o, "rfid_unit_code");
  c.unitName = str(o, "rfid_unit_name");
  c.scope = str(o, "rfid_config_scope");
  // The global list sends the units as "rfid_unit_options", the chain list as "retail_units".
  let units = optArray(o, global ? "rfid_unit_options" : "retail_units");
  if (units === null || units.length === 0) units = optArray(o, global ? "retail_units" : "rfid_unit_options");
  for (let i = 0; units !== null && i < units.length; i++) {
    const u = objAt(units, i);
    if (u === null) continue;
    const status = str(u, "status");
    if (status !== null && !equalsIgnoreCase("ACTIVE", status)) continue;
    const x = TagUnit();
    x.id = str(u, "id");
    x.name = str(u, "unit");
    x.code = str(u, "master_unit_code");
    if (x.code === null) x.code = str(u, "code");
    x.rate = optDouble(u, "convert_rate", 0);
    x.base = optBoolean(u, "base_unit", false);
    x.selected = optBoolean(u, "is_rfid_unit", false);
    if (x.name !== null) c.units.push(x);
  }
  // Smallest unit first, like the pack hierarchy: hộp, lốc, thùng.
  c.units.sort((a, b) => doubleCompare(a.rate, b.rate));
  return c;
}

/** "temthuong" / "temgap" in whatever spelling Circa has stored; null = not configured. */
export function normalizeTag(v) {
  if (v == null) return null;
  const n = jtrim(String(v)).toLowerCase();
  if (n === "") return null;
  if (n === "temthuong" || n === "0" || n === "tem thường" || n === "tem thuong") return "temthuong";
  if (n === "temgap" || n === "1" || n === "tem gập" || n === "tem gap") return "temgap";
  return n;
}

/** "Tem thường" / "Tem gập" / "Chưa cấu hình". */
export function tagLabel(typeTag) {
  if (typeTag == null) return "Chưa cấu hình";
  if (equalsIgnoreCase("temthuong", typeTag)) return "Tem thường";
  if (equalsIgnoreCase("temgap", typeTag)) return "Tem gập";
  return typeTag;
}

/** "Tem gập · lốc", "Tem gập" (no unit) or "Chưa cấu hình". */
export function tagLine(typeTag, unitName) {
  if (typeTag == null) return tagLabel(null);
  return tagLabel(typeTag) + (unitName == null || unitName === "" ? "" : " · " + unitName);
}

/** "1 lốc = 4 hộp", "đơn vị nhỏ nhất" for the base unit, or "" when the conversion is unknown. */
export function unitNote(u, all) {
  if (u == null) return "";
  if (u.base) return "đơn vị nhỏ nhất";
  let base = null;
  for (const x of all || []) if (x.base) base = x;
  if (base === null || base.name == null || u.rate <= 0) return "";
  return "1 " + u.name + " = " + qty(u.rate) + " " + base.name;
}

/**
 * The configuration that applies to the chain: its own when it has a tag type, else the
 * global one; null when neither has a tag type.
 */
export function effective(client, global) {
  if (client != null && hasTag(client)) return client;
  if (global != null && hasTag(global)) return global;
  return null;
}

// ------------------------------------------------------------------ RFID tag configuration (save) and product search

/** One product found by name or id (search of the tag screen). */
export function ProductHit() {
  return { productId: -1, name: null, volumes: null };
}

export function tagSavePath(productId, global) {
  return "/v1/product/admin/" + toId(productId) + (global ? "/rfid-tag-type" : "/client-rfid-tag-type");
}

/**
 * Body of the save call, field for field what the Circa admin page sends (same order):
 * Global {"product_id","type_tag","rfid_unit_code","rfid_unit_name"}, chain
 * {"product_id","type_tag","rfid_unit_id"}. A null type tag is left out, as org.json's put does.
 */
export function tagBody(productId, global, typeTag, unit) {
  if (unit == null) throw new Error("chưa chọn đơn vị dán tem");
  const o = { product_id: toId(productId) };
  if (typeTag != null) o.type_tag = String(typeTag);
  if (global) {
    o.rfid_unit_code = unit.code == null ? "" : String(unit.code);
    o.rfid_unit_name = unit.name == null ? "" : String(unit.name);
  } else {
    o.rfid_unit_id = unit.id == null ? "" : String(unit.id);
  }
  return JSON.stringify(o);
}

/** Saves tag type + RFID unit; the value is the configuration as Circa stored it. */
export async function saveTagConfig(auth, productId, global, typeTag, unit, deps) {
  const r = Reply();
  const now = nowOf(deps);
  let body;
  try {
    body = tagBody(productId, global, typeTag, unit);
  } catch (e) {
    bad(r, e);
    return r;
  }
  const text = await tagRequest(auth, "PUT", tagSavePath(productId, global), body, false, r, deps);
  if (text === null) return r;
  try {
    r.value = parseTagConfig(getObject(parseObject(text), "data"), global);
    r.value.fetchedAt = now();
    r.ok = true;
  } catch (e) {
    bad(r, e);
    r.uncertain = true; // Circa answered success, but what it stored cannot be read
  }
  return r;
}

/** Products whose name or id matches `text` (first 20). */
export async function searchProducts(auth, text, deps) {
  const r = Reply();
  // "," separates the filters of the query parameter.
  const q = "order-product-id=asc,name_or_id=" + (text == null ? "" : jtrim(String(text).replace(/,/g, " ")));
  const out = await request(auth, "GET", "/v1/product?page=1&limit=20&query=" + enc(q), null, 0, "pos", false, r, deps);
  if (out === null) {
    if (r.http === 403) r.message = "Khóa API Circa không có quyền tìm sản phẩm theo tên. Nhập product ID.";
    return r;
  }
  try {
    r.value = parseProducts(out);
    r.ok = true;
  } catch (e) {
    bad(r, e);
  }
  return r;
}

export function parseProducts(text) {
  const data = getObject(parseObject(text), "data");
  const out = [];
  const list = optArray(data, "products");
  for (let i = 0; list !== null && i < list.length; i++) {
    const o = objAt(list, i);
    if (o === null) continue;
    const h = ProductHit();
    h.productId = optLong(o, "product_id", -1);
    h.name = str(o, "name");
    h.volumes = str(o, "volumes");
    if (h.productId > 0) out.push(h);
  }
  return out;
}

/**
 * What a save would change, e.g. "Tem gập → Tem thường · lốc → hộp"; only the parts that
 * differ. Empty when nothing changes.
 */
export function changeSummary(c, typeTag, unit) {
  let b = "";
  const oldTag = c == null ? null : c.typeTag;
  // Java: typeTag.equalsIgnoreCase(String.valueOf(oldTag)).
  if (typeTag != null && !equalsIgnoreCase(String(typeTag), oldTag == null ? "null" : String(oldTag))) {
    b += tagLabel(oldTag) + " → " + tagLabel(typeTag);
  }
  const old = c == null ? null : selectedUnit(c);
  if (unit != null && !sameUnit(old, unit)) {
    if (b.length > 0) b += " · ";
    const oldName = old != null ? old.name : c != null && c.unitName != null ? c.unitName : "chưa chọn";
    b += oldName + " → " + unit.name;
  }
  return b;
}

/** Same unit: by id when both have one, else by name ignoring case; two nulls are the same. */
export function sameUnit(a, b) {
  if (a == null || b == null) return a == null && b == null;
  if (a.id != null && b.id != null) return a.id === b.id;
  return a.name != null && equalsIgnoreCase(a.name, b.name);
}

/** Stock search filtered by exact product id (the API ignores a "product_id" filter; "product_ids" works). */
export function stockPath(storeId, productId) {
  const query = "pos_id=" + storeId + ",product_ids=" + toId(productId) + ",include_negative_qty=true,";
  return "/v1/inventory/admin/stock/search?query=" + enc(query) + "&limit=50&page=1";
}

// ------------------------------------------------------------------ transport

/** The history of a fast-moving product is the one answer that can get big (~2 KB per movement). */
export const MAX_HISTORY_BYTES = 8 * 1024 * 1024;
export const TOO_LARGE = "TOO_LARGE";

/** What the Java HTTP stack accepts in a header value: tab and printable ASCII. */
const UNSAFE_HEADER_CHAR = /[^\t\x20-\x7e]/;

function defaultFetch(url, init) {
  // Called through globalThis: a detached window.fetch throws "Illegal invocation".
  return globalThis.fetch(url, init);
}

function nowOf(deps) {
  return deps && typeof deps.now === "function" ? deps.now : Date.now;
}

function onLineOf(deps) {
  if (deps && typeof deps.onLine === "function") return deps.onLine() !== false;
  if (deps && typeof deps.onLine === "boolean") return deps.onLine;
  const nav = globalThis.navigator;
  return !(nav && nav.onLine === false);
}

function timeoutError() {
  const e = new Error("timeout");
  e.name = "TimeoutError";
  return e;
}

/**
 * One call. Returns the body on HTTP 2xx with success=true; otherwise fills the error fields of
 * `r` and returns null. `body` (JSON text) is sent when not null. `maxBytes` > 0 refuses a longer
 * answer with TOO_LARGE. The Java connect and read timeouts become one budget (their sum) for
 * the whole call, body included.
 */
async function request(auth, method, path, body, maxBytes, app, fast, r, deps) {
  const d = deps || {};
  const now = nowOf(d);
  const start = now();
  let timer = null;
  // Only a call that changes data can leave Circa in an unknown state. PUT is the only one here:
  // the POSTs of this module are queries (tag lists, history).
  const writes = method === "PUT";
  let sent = false;
  try {
    const a = normAuth(auth);
    const headers = {
      "Accept": "application/json",
      "Authorization": a.header,
      "X-Circa-App": app,
      "X-Client-Id": String(a.clientId),
    };
    if (a.storeId !== "") headers["X-Store-Id"] = a.storeId;
    if (body != null) headers["Content-Type"] = "application/json";
    for (const k of Object.keys(headers)) {
      if (UNSAFE_HEADER_CHAR.test(headers[k])) {
        // The Java HTTP stack throws IllegalArgumentException here; never send such a request.
        r.ok = false;
        r.errorCode = "BAD_REQUEST";
        r.message = "Khóa API Circa hoặc mã kho có ký tự không hợp lệ. Mở lại link cài đặt do quản lý gửi.";
        return null;
      }
    }
    const budget = d.timeoutMs != null ? d.timeoutMs
      : (fast ? 3000 : 6000) + (fast ? 4000 : body != null ? 20000 : 12000);
    const ctl = typeof AbortController === "function" ? new AbortController() : null;
    // Raced against fetch and the body read, so the budget holds even if fetch ignores the signal.
    const deadline = new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        if (ctl) ctl.abort();
        reject(timeoutError());
      }, budget);
    });
    deadline.catch(() => {});
    const init = { method: method, headers: headers, cache: "no-store" };
    if (body != null) init.body = body;
    if (ctl) init.signal = ctl.signal;
    const doFetch = typeof d.fetch === "function" ? d.fetch : defaultFetch;

    // A device that already says it is offline cannot send anything.
    const offlineBefore = !onLineOf(d);
    let res;
    try {
      sent = true;
      res = await Promise.race([doFetch(BASE_URL + path, init), deadline]);
    } catch (e) {
      fail(e, r, d);
      r.uncertain = writes && !offlineBefore;
      return null;
    }
    r.http = res.status;
    let text;
    try {
      text = await Promise.race([maxBytes > 0 ? readLimited(res, maxBytes) : res.text(), deadline]);
    } catch (e) {
      fail(e, r, d);
      r.uncertain = writes && mayHaveDone(r.http);
      return null;
    }
    if (text === null) {
      r.ok = false;
      r.errorCode = TOO_LARGE;
      r.message = "Phản hồi Circa quá lớn.";
      r.uncertain = writes && mayHaveDone(r.http);
      return null;
    }
    if (r.http >= 200 && r.http < 300 && isSuccess(text)) return text;
    describeError(r.http, text, r);
    r.uncertain = writes && mayHaveDone(r.http) && !circaRefused(text);
    return null;
  } catch (e) {
    // Anything unexpected; same wording as the Java RuntimeException branch.
    r.ok = false;
    r.errorCode = "BAD_REQUEST";
    r.message = "Không gọi được Circa: " + e;
    r.uncertain = writes && sent;
    return null;
  } finally {
    if (timer !== null) clearTimeout(timer);
    r.elapsedMs = now() - start;
  }
}

function fail(e, r, deps) {
  describeFailure(e, hostOf(BASE_URL), "Circa", r, onLineOf(deps));
}

/** Body as text, or null (stream cancelled) once it passes `max` bytes. */
async function readLimited(res, max) {
  const stream = res.body;
  if (stream && typeof stream.getReader === "function") {
    const reader = stream.getReader();
    const parts = [];
    let size = 0;
    for (;;) {
      const step = await reader.read();
      if (step.done) break;
      const chunk = step.value;
      if (size + chunk.byteLength > max) {
        reader.cancel().catch(() => {});
        return null;
      }
      parts.push(chunk);
      size += chunk.byteLength;
    }
    const all = new Uint8Array(size);
    let at = 0;
    for (const p of parts) {
      all.set(p, at);
      at += p.byteLength;
    }
    return new TextDecoder("utf-8").decode(all);
  }
  const buf = await res.arrayBuffer();
  if (buf.byteLength > max) return null;
  return new TextDecoder("utf-8").decode(buf);
}

function isSuccess(text) {
  try {
    return optBoolean(parseObject(text), "success", false);
  } catch (e) {
    return false;
  }
}

/**
 * A status after which a request that was not answered readably may still have been carried
 * out: 2xx (done, answer unreadable) and 5xx (a gateway may have passed it on). A 4xx means it
 * was refused.
 */
function mayHaveDone(http) {
  return (http >= 200 && http < 300) || http >= 500;
}

/** An error body that is Circa's own answer (success=false or an errors list): it did not do it. */
function circaRefused(text) {
  try {
    const o = parseObject(text);
    if (optBoolean(o, "success", true) === false) return true;
    const errs = optArray(o, "errors");
    return errs !== null && errs.length > 0;
  } catch (e) {
    return false;
  }
}

/** Turns an HTTP error / success=false body into a message a warehouse user can act on. */
export function describeError(http, text, r) {
  r.ok = false;
  let code = null;
  let msg = null;
  try {
    const o = parseObject(text);
    const errs = optArray(o, "errors");
    const e = errs !== null && errs.length > 0 ? objAt(errs, 0) : null;
    if (e !== null) {
      code = str(e, "code");
      msg = str(e, "message");
    }
  } catch (ignored) {
    // non-JSON body (proxy page etc.)
  }
  r.errorCode = code !== null ? code : "HTTP_" + http;
  if (http === 401 || equalsIgnoreCase("invalid_token", code)) {
    r.message = "Khóa API Circa sai hoặc đã hết hạn. Mở lại link cài đặt do quản lý gửi.";
  } else if (http === 403) {
    r.message = "Khóa API Circa không có quyền với kho này. Chọn kho khác hoặc xin cấp quyền.";
  } else if (http === 429) {
    r.message = "Circa đang giới hạn số lần gọi. Đợi vài giây rồi quét lại.";
  } else {
    r.message = "Circa lỗi " + (http > 0 ? "HTTP " + http : "") + (msg !== null ? ": " + msg : "");
  }
}

/**
 * ApiClient.describeFailure: a transport failure as a message a warehouse user can act on.
 * Browsers do not tell DNS, refused and TLS failures apart (fetch rejects with one TypeError), so:
 * our timeout or an abort -> TIMEOUT; no HTTP status and the device offline -> NO_NETWORK; no
 * HTTP status otherwise -> CONNECT; a failure after the status (reading the body) -> NETWORK.
 */
export function describeFailure(e, host, service, r, onLine) {
  r.ok = false;
  r.networkError = r.http === 0;
  const name = e && e.name;
  if (name === "TimeoutError" || name === "AbortError") {
    r.errorCode = "TIMEOUT";
    r.message = service + " không phản hồi kịp (mạng yếu hoặc máy chủ chậm). Quét lại sau.";
  } else if (r.http === 0 && onLine === false) {
    r.errorCode = "NO_NETWORK";
    r.message = "Máy chưa có Internet: không tìm thấy máy chủ " + host
      + ". Kiểm tra Wi-Fi / 4G rồi quét lại.";
  } else if (r.http === 0 && name === "TypeError") {
    r.errorCode = "CONNECT";
    r.message = "Không kết nối được tới " + host
      + ". Mạng Wi-Fi có thể đang chặn, thử Wi-Fi khác hoặc 4G.";
  } else {
    r.errorCode = "NETWORK";
    r.message = "Không gọi được " + service + ": " + (e && e.message);
  }
}

/** ApiClient.hostOf */
export function hostOf(baseUrl) {
  try {
    return new URL(baseUrl).hostname;
  } catch (e) {
    return baseUrl;
  }
}

function bad(r, e) {
  r.ok = false;
  r.value = null;
  r.errorCode = "BAD_RESPONSE";
  r.message = "Phản hồi Circa không hợp lệ: " + (e && e.message);
}

/**
 * URLEncoder.encode(s, "UTF-8") with "+" turned into "%20": encodeURIComponent, plus the five
 * characters it leaves alone and Java encodes; a lone surrogate becomes "?" as in Java.
 */
export function enc(s) {
  const t = s == null ? "" : String(s);
  let w = "";
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const n = i + 1 < t.length ? t.charCodeAt(i + 1) : 0;
      if (n >= 0xdc00 && n <= 0xdfff) {
        w += t[i] + t[i + 1];
        i++;
      } else {
        w += "?";
      }
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      w += "?";
    } else {
      w += t[i];
    }
  }
  return encodeURIComponent(w).replace(/[!'()~]/g, (ch) => "%" + ch.charCodeAt(0).toString(16).toUpperCase());
}

// ------------------------------------------------------------------ settings helpers (Settings.java)

/**
 * Settings.headerSafe: keeps only printable ASCII. A key pasted from chat often carries
 * U+00A0 / U+200B / IME diacritics that trim() leaves in, and HTTP stacks throw on such header values.
 */
export function headerSafe(s) {
  if (s == null) return "";
  const t = String(s);
  let b = "";
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if (c >= 0x20 && c <= 0x7e) b += t[i];
  }
  return jtrim(b);
}

/** Settings.circaAuthorizationHeader: a bare key gets the "Bearer " scheme. */
export function circaAuthorizationHeader(key) {
  const k = headerSafe(key);
  if (k === "") return k;
  if (k.indexOf(" ") > 0) return k;
  return "Bearer " + k;
}

function normAuth(auth) {
  const a = auth || {};
  return typeof a.header === "string" ? Auth(a.header, a.storeId, a.clientId, a.storeName) : Auth.of(a);
}

// ------------------------------------------------------------------ parsing

let viCollator = null;

function viCompare(a, b) {
  if (viCollator === null) {
    try {
      viCollator = new Intl.Collator("vi");
    } catch (e) {
      viCollator = { compare: (x, y) => x.localeCompare(y) };
    }
  }
  return viCollator.compare(a, b);
}

export function parseStores(text) {
  const data = getObject(parseObject(text), "data");
  const out = [];
  const clients = optArray(data, "clients");
  for (let i = 0; clients !== null && i < clients.length; i++) {
    const c = getObjectAt(clients, i);
    const clientId = optLong(c, "client_id", 1);
    const list = optArray(c, "stores");
    for (let j = 0; list !== null && j < list.length; j++) {
      const o = getObjectAt(list, j);
      const st = Store();
      st.id = str(o, "id");
      st.code = str(o, "code");
      st.name = str(o, "name");
      if (st.name === null) st.name = st.code !== null ? st.code : st.id;
      st.clientId = clientId;
      if (st.id !== null) out.push(st);
    }
  }
  out.sort((a, b) => viCompare(a.name, b.name));
  return out;
}

export function parseQr(text) {
  const d = getObject(parseObject(text), "data");
  const q = QrInfo();
  q.productId = optLong(d, "product_id", -1);
  if (q.productId === 0) q.productId = -1;
  q.productName = str(d, "product_name");
  q.sku = str(d, "sku");
  q.lot = str(d, "lot");
  q.expiry = str(d, "expired_date");
  q.unit = str(d, "unit_name");
  strings(optArray(d, "image_urls"), q.images);
  return q;
}

export function parseDetail(text) {
  const d = getObject(parseObject(text), "data");
  const p = Detail();
  p.productId = optLong(d, "product_id", -1);
  p.name = str(d, "name");
  p.volumes = str(d, "volumes");
  p.registration = str(d, "registration_number");
  strings(optArray(d, "image_urls"), p.images);
  const units = optArray(d, "retail_units");
  for (let i = 0; units !== null && i < units.length; i++) {
    const u = objAt(units, i);
    if (u === null) continue;
    const x = Unit();
    x.name = str(u, "unit");
    x.rate = optDouble(u, "convert_rate", 0);
    x.base = optBoolean(u, "base_unit", false);
    x.rfid = optBoolean(u, "is_rfid_unit", false);
    if (x.name !== null) p.units.push(x);
  }
  return p;
}

export function parseStock(text, productId) {
  const pid = toId(productId);
  const data = getObject(parseObject(text), "data");
  const s = Stock();
  s.productId = pid;
  const list = optArray(data, "list");
  for (let i = 0; list !== null && i < list.length; i++) {
    const o = getObjectAt(list, i);
    // Belt and braces: never sum another product's stock if the filter is ignored.
    if (optLong(o, "product_id", -1) !== pid) continue;
    const k = SkuStock();
    k.sku = str(o, "sku");
    k.sellerCode = str(o, "seller_code");
    k.onHand = optDouble(o, "on_hand_qty", 0);
    if (s.baseUnit === null) s.baseUnit = str(o, "base_unit");
    const items = optArray(o, "items");
    for (let j = 0; items !== null && j < items.length; j++) {
      const it = getObjectAt(items, j);
      const loc = Location();
      loc.code = str(it, "location_code");
      loc.name = str(it, "location_name");
      loc.onHand = optDouble(it, "on_hand_qty", 0);
      loc.missing = equalsIgnoreCase(MISSING_LOCATION, loc.code);
      if (loc.missing) k.missing += loc.onHand;
      const det = optArray(it, "details");
      for (let m = 0; det !== null && m < det.length; m++) {
        const l = getObjectAt(det, m);
        const lot = Lot();
        lot.lot = str(l, "lot_date");
        const parts = splitLot(lot.lot);
        lot.number = parts[0];
        lot.expiry = parts[1];
        lot.doc = str(l, "doc_code");
        lot.onHand = optDouble(l, "on_hand_qty", 0);
        loc.lots.push(lot);
      }
      k.locations.push(loc);
    }
    k.onHand -= k.missing;
    s.onHand += k.onHand;
    s.missing += k.missing;
    s.available += optDouble(o, "available_qty", 0);
    s.skus.push(k);
  }
  return s;
}

/**
 * Circa writes a lot as "lot number-ddMMyy" ("429457-080930" expires 08/09/2030).
 * Returns [number, "dd/MM/yyyy"]; [lotDate, null] when there is no valid date suffix.
 */
export function splitLot(lotDate) {
  if (lotDate == null) return [null, null];
  const dash = lotDate.lastIndexOf("-");
  if (dash > 0 && lotDate.length - dash - 1 === 6) {
    const d = lotDate.substring(dash + 1);
    if (/^[0-9]{6}$/.test(d)) {
      const day = parseInt(d.substring(0, 2), 10);
      const month = parseInt(d.substring(2, 4), 10);
      if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
        return [lotDate.substring(0, dash), d.substring(0, 2) + "/" + d.substring(2, 4) + "/20" + d.substring(4)];
      }
    }
  }
  return [lotDate, null];
}

/** "dd/MM/yyyy" -> yyyyMMdd, or INT_MAX so unknown dates sort last. */
function expiryKey(expiry) {
  if (expiry == null || expiry.length !== 10) return INT_MAX;
  const y = javaInt(expiry.substring(6));
  const m = javaInt(expiry.substring(3, 5));
  const d = javaInt(expiry.substring(0, 2));
  if (y === null || m === null || d === null) return INT_MAX;
  return y * 10000 + m * 100 + d;
}

/**
 * The stock as a flat list, one row per lot in a location of a SKU, nearest expiry first
 * (the one to pick first). Rows without stock are left out, and so is lost stock: nobody can
 * pick it.
 */
export function lotRows(s) {
  const out = [];
  if (s == null) return out;
  for (const k of s.skus) {
    for (const loc of k.locations) {
      if (loc.missing) continue;
      for (const lot of loc.lots) {
        if (Math.abs(lot.onHand) < 1e-9) continue;
        const r = LotRow();
        r.lot = lot.number != null ? lot.number : lot.lot;
        r.expiry = lot.expiry;
        r.expiryKey = expiryKey(lot.expiry);
        r.sku = k.sku;
        r.location = loc.name != null ? loc.name : loc.code;
        r.onHand = lot.onHand;
        out.push(r);
      }
    }
  }
  out.sort((a, b) => {
    if (a.expiryKey !== b.expiryKey) return a.expiryKey < b.expiryKey ? -1 : 1;
    let c = cmp(a.lot, b.lot);
    if (c !== 0) return c;
    c = cmp(a.sku, b.sku);
    return c !== 0 ? c : cmp(a.location, b.location);
  });
  return out;
}

/** String.compareTo: UTF-16 code unit order; null counts as "". */
function cmp(a, b) {
  const x = a == null ? "" : a;
  const y = b == null ? "" : b;
  return x < y ? -1 : x > y ? 1 : 0;
}

/**
 * Seller codes to ask the history for. A product with no stock left has no SKU row to read
 * the seller from; an empty code is tried then.
 */
export function sellers(stock) {
  const out = [];
  for (const k of stock.skus) {
    let seller = k.sellerCode;
    // SKU codes are "<seller>.<code>" ("CIRCA.NUL-XYZ-001").
    if (seller == null && k.sku != null && k.sku.indexOf(".") > 0) seller = k.sku.substring(0, k.sku.indexOf("."));
    if (seller != null && out.indexOf(seller) < 0) out.push(seller);
  }
  if (out.length === 0) out.push("");
  return out;
}

export function parseHistory(text, productId) {
  const pid = toId(productId);
  const data = getObject(parseObject(text), "data");
  const h = History();
  const rows = optArray(data, "allocations");
  // "ref|sku|lot|sign" of every move in the lost-stock location, to find its other half.
  const lostKeys = new Set();
  const keys = [];
  for (let i = 0; rows !== null && i < rows.length; i++) {
    const o = objAt(rows, i);
    // Same guard as the stock: never mix in another product if the filter is ignored.
    if (o === null || optLong(o, "product_id", pid) !== pid) continue;
    const m = Move();
    let at = str(o, "created_at");
    if (at === null) at = str(o, "updated_at");
    m.time = parseIso(at);
    if (m.time <= 0) continue;
    m.type = str(o, "type");
    const dir = str(o, "quantity_change_direction");
    m.sign = equalsIgnoreCase("INCREASE", dir) ? 1 : equalsIgnoreCase("DECREASE", dir) ? -1 : 0;
    m.qty = optDouble(o, "base_quantity", 0);
    const lotDate = str(o, "lot_date");
    const lot = splitLot(lotDate);
    m.lot = lot[0];
    m.expiry = lot[1];
    m.sku = str(o, "sku_code");
    const loc = optObject(o, "location");
    if (loc !== null) {
      m.location = str(loc, "name");
      const code = str(loc, "code");
      if (m.location === null) m.location = code;
      m.missing = equalsIgnoreCase(MISSING_LOCATION, code);
    }
    m.ref = str(o, "ref_number");
    const sd = optObject(o, "simple_location_detail");
    if (sd !== null) m.doc = str(sd, "doc_code");
    h.moves.push(m);
    // The other half of a move has the same document, SKU and lot, and the opposite direction.
    const key = m.ref === null || m.sign === 0 ? null : m.ref + "|" + m.sku + "|" + lotDate + "|";
    keys.push(key === null ? null : key + m.sign);
    if (key !== null && m.missing) lostKeys.add(key + (-m.sign));
  }
  for (let i = 0; i < h.moves.length; i++) {
    const m = h.moves[i];
    m.lost = !m.missing && isAdjustment(m.type) && keys[i] !== null && lostKeys.has(keys[i]);
  }
  return h;
}

/** A quantity correction (document "ADQ..."): a stock count, or stock moved to / from the lost-stock location. */
export function isAdjustment(type) {
  return type === "CHANGE_QUANTITY_INCREASE" || type === "CHANGE_QUANTITY_DECREASE";
}

/**
 * "2026-11-11T07:49:22.833965Z" (also "+07:00" style offsets) -> epoch ms, 0 when unreadable.
 * Read field by field like the Java; Date.parse is not used (it varies between browsers).
 */
export function parseIso(s) {
  if (s == null || s.length < 19) return 0;
  const y = javaInt(s.substring(0, 4));
  const mo = javaInt(s.substring(5, 7));
  const d = javaInt(s.substring(8, 10));
  const h = javaInt(s.substring(11, 13));
  const mi = javaInt(s.substring(14, 16));
  const se = javaInt(s.substring(17, 19));
  if (y === null || mo === null || d === null || h === null || mi === null || se === null) return 0;
  // setUTCFullYear, not Date.UTC: Date.UTC maps years 0..99 to 1900..1999. Both roll over
  // out-of-range fields like the lenient Java Calendar.
  const t = new Date(0);
  t.setUTCFullYear(y, mo - 1, d);
  t.setUTCHours(h, mi, se, 0);
  let ms = t.getTime();
  if (Number.isNaN(ms)) return 0;
  let i = 19;
  if (i < s.length && s[i] === ".") {
    const start = ++i;
    while (i < s.length && s[i] >= "0" && s[i] <= "9") i++;
    const frac = (s.substring(start, i) + "000").substring(0, 3);
    ms += parseInt(frac, 10);
  }
  if (i < s.length && (s[i] === "+" || s[i] === "-") && s.length >= i + 6) {
    const oh = javaInt(s.substring(i + 1, i + 3));
    const om = javaInt(s.substring(i + 4, i + 6));
    if (oh === null || om === null) return 0;
    const off = oh * 60 + om;
    ms -= (s[i] === "+" ? 1 : -1) * off * 60000;
  }
  return ms;
}

/** Moves that only shift stock inside the store; they do not change what the store holds. */
export function isInternal(type) {
  return type === "COMPLETED_PURCHASE_ORDER" || type === "COMPLETED_PUT"
    || type === "COMPLETED_TRANSFER_IN" || type === "TRANSFER_LOCATION_IN"
    || type === "TRANSFER_LOCATION_OUT";
}

/** Vietnamese name of a movement type; an unknown type is shown as Circa sends it. */
export function moveLabel(type) {
  if (type == null) return "Không rõ loại";
  if (type === "PURCHASE_ORDER") return "Nhận hàng PO";
  if (type === "COMPLETED_PURCHASE_ORDER") return "Rời khu nhận (PO)";
  if (type === "COMPLETED_PUT") return "Cất lên kệ";
  if (type === "SALE_ORDERED") return "Bán hàng";
  if (type === "TRANSFER_OUT") return "Chuyển kho đi";
  if (type === "TRANSFER_IN") return "Nhận chuyển kho";
  if (type === "COMPLETED_TRANSFER_IN") return "Rời khu nhận (chuyển kho)";
  if (type === "TRANSFER_LOCATION_IN") return "Chuyển vị trí (đến)";
  if (type === "TRANSFER_LOCATION_OUT") return "Chuyển vị trí (đi)";
  if (type === "CHANGE_QUANTITY_INCREASE") return "Điều chỉnh tăng";
  if (type === "CHANGE_QUANTITY_DECREASE") return "Điều chỉnh giảm";
  return type;
}

/** Name of a movement line: stock written off as lost, or found again, is said in so many words. */
export function moveTitle(m) {
  if (m.lost && m.sign < 0) return "Chuyển sang thất lạc";
  if (m.lost && m.sign > 0) return "Tìm lại từ thất lạc";
  return moveLabel(m.type);
}

/** "thất lạc 25 viên" when Circa holds lost stock of the product in this store, else null. */
export function missingNote(s) {
  if (s == null || s.missing == null || Math.abs(s.missing) < 1e-9) return null;
  return "thất lạc " + qty(s.missing) + (s.baseUnit != null ? " " + s.baseUnit : "");
}

/**
 * The movements of the last `days` days before `now`, newest first, and the totals:
 * opening = stock now - everything that happened in the period; "in"/"out" count only moves
 * that cross the store's door, so opening + in - out (+ internalNet) = closing.
 * Moves in the lost-stock location are left out: that stock is not the store's (the stock now
 * does not count it either), so stock written off as lost is one "out" from the shelf.
 */
export function historyView(h, now, days) {
  const v = HistoryView();
  v.days = days;
  v.to = now;
  v.from = now - days * 24 * 3600000;
  v.closing = h.onHandNow;
  let net = 0;
  for (const m of h.moves) {
    if (m.time < v.from || m.time > now || m.missing) continue;
    v.moves.push(m);
    net += signed(m);
    if (isInternal(m.type)) v.internalNet += signed(m);
    else if (m.sign > 0) v.in += m.qty;
    else if (m.sign < 0) v.out += m.qty;
  }
  v.opening = h.onHandNow - net;
  v.moves.sort((a, b) => (a.time === b.time ? 0 : a.time > b.time ? -1 : 1));
  return v;
}

/** "+20" / "-10" / "0" for a movement line. */
export function signedQty(v) {
  if (Math.abs(v) < 1e-9) return "0";
  return (v > 0 ? "+" : "-") + qty(Math.abs(v));
}

function strings(a, out) {
  for (let i = 0; a !== null && i < a.length; i++) {
    const v = optStringAt(a, i, "");
    if (v.startsWith("https://")) out.push(v);
  }
}

// ------------------------------------------------------------------ formatting

/** "3.312" / "2,5": Vietnamese grouping, at most one decimal (half to even, like Java Math.rint). */
export function qty(v) {
  const r = rint(v * 10) / 10;
  if (Math.abs(r - rint(r)) < 1e-9) return groupDigits(rint(r).toFixed(0));
  if (!Number.isFinite(r)) return String(r);
  const s = Math.abs(r).toFixed(1);
  const dot = s.indexOf(".");
  return (r < 0 ? "-" : "") + groupDigits(s.substring(0, dot)) + "," + s.substring(dot + 1);
}

/** "-1234567" -> "-1.234.567"; "-0" -> "0". */
function groupDigits(intText) {
  const neg = intText.charAt(0) === "-";
  const digits = neg ? intText.substring(1) : intText;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return neg && /[1-9]/.test(digits) ? "-" + grouped : grouped;
}

/**
 * "3.312 viên = 3 hộp": stock in the base unit, plus the RFID tag unit when the
 * conversion is known and differs from the base unit.
 */
export function stockLine(s, d, rfidUnitName) {
  if (s == null) return null;
  const base = s.baseUnit != null ? s.baseUnit : "";
  const onHand = s.onHand == null ? 0 : s.onHand;
  let b = qty(onHand);
  if (base !== "") b += " " + base;
  let u = d == null ? null : unit(d, rfidUnitName);
  if (u === null && d != null) u = rfidUnit(d);
  if (u !== null && u.rate > 1 && onHand !== 0 && !equalsIgnoreCase(u.name, base)) {
    const n = onHand / u.rate;
    if (qty(Math.abs(n)) === "0") {
      // e.g. 30 viên of a 1104-viên box: "≈ 0 hộp" would read as out of stock
      b += " (< 0,1 " + u.name + ")";
    } else {
      b += (Math.abs(n - rint(n)) < 1e-9 ? " = " : " ≈ ") + qty(n) + " " + u.name;
    }
  }
  return b;
}

// ------------------------------------------------------------------ Java semantics helpers

/** Math.rint: round half to even (Math.round would round 12.5 up to 13). */
function rint(x) {
  if (!Number.isFinite(x)) return x;
  const f = Math.floor(x);
  const frac = x - f;
  if (frac < 0.5) return f;
  if (frac > 0.5) return f + 1;
  return f % 2 === 0 ? f : f + 1;
}

/** Double.compare, for a stable sort by rate. */
function doubleCompare(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  const an = Number.isNaN(a);
  const bn = Number.isNaN(b);
  if (an || bn) return an === bn ? 0 : an ? 1 : -1;
  if (a === 0 && b === 0) {
    const az = Object.is(a, -0);
    const bz = Object.is(b, -0);
    return az === bz ? 0 : az ? -1 : 1;
  }
  return 0;
}

/** String.trim(): strips characters <= U+0020 only (JS trim() also strips U+00A0 and others). */
function jtrim(s) {
  let a = 0;
  let b = s.length;
  while (a < b && s.charCodeAt(a) <= 32) a++;
  while (b > a && s.charCodeAt(b - 1) <= 32) b--;
  return s.substring(a, b);
}

function upper1(c) {
  const u = c.toUpperCase();
  return u.length === 1 ? u : c;
}

function lower1(c) {
  const l = c.toLowerCase();
  return l.length === 1 ? l : c;
}

/** String.equalsIgnoreCase: same length, char by char through upper then lower case. */
function equalsIgnoreCase(a, b) {
  if (a == null || b == null) return false;
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const c1 = a[i];
    const c2 = b[i];
    if (c1 === c2) continue;
    const u1 = upper1(c1);
    const u2 = upper1(c2);
    if (u1 === u2) continue;
    if (lower1(u1) === lower1(u2)) continue;
    return false;
  }
  return true;
}

/** Integer.parseInt for the short fields read here: optional sign then digits, else null. */
function javaInt(s) {
  return /^[+-]?[0-9]+$/.test(s) ? parseInt(s, 10) : null;
}

/** Product ids are Java longs; accept a numeric string from callers too. */
function toId(v) {
  return Number(v);
}

// org.json (Android) accessors over JSON.parse output.

function isObj(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function own(o, key) {
  return o != null && Object.prototype.hasOwnProperty.call(o, key) ? o[key] : undefined;
}

function show(v) {
  return v !== null && typeof v === "object" ? JSON.stringify(v) : String(v);
}

/** new JSONObject(text) */
function parseObject(text) {
  const v = JSON.parse(text);
  if (!isObj(v)) throw new Error("Value " + show(v) + " cannot be converted to JSONObject");
  return v;
}

/** JSONObject.getJSONObject(key) */
function getObject(o, key) {
  const v = own(o, key);
  if (v === undefined) throw new Error("No value for " + key);
  if (!isObj(v)) throw new Error("Value " + show(v) + " at " + key + " cannot be converted to JSONObject");
  return v;
}

/** JSONArray.getJSONObject(i) */
function getObjectAt(a, i) {
  const v = a[i];
  if (!isObj(v)) throw new Error("Value " + show(v) + " at " + i + " cannot be converted to JSONObject");
  return v;
}

/** JSONArray.optJSONObject(i) */
function objAt(a, i) {
  const v = a[i];
  return isObj(v) ? v : null;
}

function optArray(o, key) {
  const v = own(o, key);
  return Array.isArray(v) ? v : null;
}

function optObject(o, key) {
  const v = own(o, key);
  return isObj(v) ? v : null;
}

/** Double.parseDouble on a string field; null when Java would throw NumberFormatException. */
function javaDouble(s) {
  const t = jtrim(s);
  if (!/^[+-]?(NaN|Infinity|([0-9]+\.?[0-9]*|\.[0-9]+)([eE][+-]?[0-9]+)?[fFdD]?)$/.test(t)) return null;
  return Number(t.replace(/[fFdD]$/, ""));
}

/** (long) of a double: truncates, NaN -> 0. */
function toLong(d) {
  if (Number.isNaN(d)) return 0;
  const t = Math.trunc(d);
  return t === 0 ? 0 : t;
}

/** optLong: numbers truncated, numeric strings parsed, anything else the fallback. */
function optLong(o, key, fallback) {
  const v = own(o, key);
  if (typeof v === "number") return toLong(v);
  if (typeof v === "string") {
    const d = javaDouble(v);
    return d === null ? fallback : toLong(d);
  }
  return fallback;
}

function optDouble(o, key, fallback) {
  const v = own(o, key);
  if (typeof v === "number") return v;
  if (typeof v === "string") {
    const d = javaDouble(v);
    return d === null ? fallback : d;
  }
  return fallback;
}

/** optBoolean: true/false, or the strings "true"/"false" in any case. */
function optBoolean(o, key, fallback) {
  const v = own(o, key);
  if (typeof v === "boolean") return v;
  if (typeof v === "string") {
    const l = v.toLowerCase();
    if (l === "true") return true;
    if (l === "false") return false;
  }
  return fallback;
}

/** JSONArray.optString(i, fallback): JSON null reads as "null", other values as their text. */
function optStringAt(a, i, fallback) {
  const v = a[i];
  if (v === undefined) return fallback;
  return typeof v === "string" ? v : show(v);
}

/** The Java str(o, key): trimmed text of a field, null when missing, JSON null or blank. */
function str(o, key) {
  const v = own(o, key);
  if (v === undefined || v === null) return null;
  const s = jtrim(typeof v === "string" ? v : show(v));
  return s === "" ? null : s;
}
