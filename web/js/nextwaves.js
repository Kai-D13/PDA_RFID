// Port of NextwavesClient.java: read-only calls to the Nextwaves (NW) public API, answering
// "how many RFID tags (EPCs) of this product are in stock in this NW warehouse". NW has no
// public endpoint returning that count (/tags ignores its product filter; the per-product tag
// endpoints only accept user tokens), so it is counted as in the NW brief of 16/11/2026:
//  1. GET /products/by-external/{circaProductId}               Circa id -> NW product UUID
//  2. GET /stock/summary?productId=&warehouseId=                rfidStock = base units on tags
//  3. GET /stock/ledger?productId=&warehouseId=&limit=1000&afterLedgerNumber=N   (paged)
//     each row's quantity split evenly over its EPCs; an EPC with balance > 0 is in stock
//  4. GET /integrations/circa/epcs/{epc}  per EPC, only when 3 does not add up to 2
// Plus the print run of a label (parent QR): GET /printing/labels/generations/{code}.
//
// Parsing is split from transport so it can be tested without a network. Every call takes the
// key and an optional last `deps` object:
//   fetch            fetch implementation (default globalThis.fetch)
//   now              clock in ms (default Date.now)
//   sleep            async back-off wait in ms (default a real timer)
//   timeoutMs        budget per attempt, connect + read (default 8000 + 20000)
//   connectTimeoutMs, readTimeoutMs   override either half of that default
//   signal           AbortSignal of the caller; aborting gives the "cancelled" reply
//   onLine           boolean or function (default navigator.onLine): offline gives NO_NETWORK
//
// Replies have the fields of CircaClient.Reply:
//   { ok, http, errorCode, message, networkError, elapsedMs, value }
//
// JSON fields are read with org.json semantics (str / optDouble / optInt / optLong /
// optBoolean below), including Java's trim(), so the results match the Android app.

export const BASE_URL = "https://api-circa.nextwaves.app/api/v1/public";
export const WH_LUMINA = "3f7bd541-7370-4ce0-9048-231cf061e91a";
export const WH_FLORITA = "eb5e2b4f-6f92-413b-90ef-6be1730b94c0";

/**
 * Circa POS code, store name, NW warehouse id: the two lists the user gave on 24/11/2026 (21 +
 * 4 stores), checked against GET /warehouses the same day. A store missing here is looked up by
 * name at run time (see warehouses / matchByName), so a new store does not need a new release.
 */
export const WAREHOUSES = Object.freeze([
  Object.freeze(["POS0009", "CIRCA CENTRAL", "4c497495-cdb6-4a20-84ee-7e0c782c89e8"]),
  Object.freeze(["POS0011", "CIRCA URBAN", "97563c80-bc03-4991-adb9-9663c7040ac0"]),
  Object.freeze(["POS0012", "CIRCA LUMINA", WH_LUMINA]),
  Object.freeze(["POS0013", "CIRCA MIZUKI", "8617cafb-d313-4fee-ae83-2f346b7ba913"]),
  Object.freeze(["POS0014", "CIRCA SUNRISE", "6db33055-069d-4253-ade5-39fc73e0555d"]),
  Object.freeze(["POS0015", "CIRCA ELANA", "ccf5fad3-1193-4986-be65-049c428f514c"]),
  Object.freeze(["POS0016", "CIRCA THỐNG NHẤT", "3c945a78-bccb-489f-83b0-bb029762c913"]),
  Object.freeze(["POS0017", "CIRCA MORA", "ec4ace20-ba6a-478d-bf33-214fa8a1543b"]),
  Object.freeze(["POS0018", "CIRCA SIGNATURE", "57394639-c2df-4a35-bb68-ba1aa4ca2809"]),
  Object.freeze(["POS0019", "CIRCA MIRA", "768078f6-cd51-476b-93cb-16f4ec10044e"]),
  Object.freeze(["POS0058", "CIRCA BEVERLY", "2ab5a265-00ca-42f0-95e9-85e16bf9ecfa"]),
  Object.freeze(["POS0059", "CIRCA TAM VIET", "7b9fde8f-a55a-4c48-ac58-0e3b4cdbd2b7"]),
  Object.freeze(["POS0060", "CIRCA TAM AN", "d8bb1a4d-f9f4-4e3e-91fd-c2e7695eed76"]),
  Object.freeze(["POS0062", "CIRCA ASTORIA", "bb291e05-46ce-4500-b3ac-2990d713a9c6"]),
  Object.freeze(["POS0063", "CIRCA MEDLY", "1a885841-79fc-4bc6-85a3-831e15bbb60d"]),
  Object.freeze(["POS0065", "CIRCA SYMPHONY", "e1292fda-e430-4b27-ac08-b8f937755127"]),
  Object.freeze(["POS0066", "CIRCA PHARMA ONE", "e85eca0b-7321-4b22-a6a1-ac11ab61b081"]),
  Object.freeze(["POS0067", "CIRCA CELADON", "94d91f53-fdad-4265-91a0-5a160ed65bee"]),
  Object.freeze(["POS0068", "CIRCA FLORITA", WH_FLORITA]),
  Object.freeze(["POS0069", "CIRCA RAINBOW", "e2c792c1-a4ce-4505-9f4b-5cef40c5a440"]),
  Object.freeze(["POS0070", "CIRCA CITYLAND", "33635b2a-a209-45c6-a57c-66abc3ca8fa8"]),
  Object.freeze(["POS0073", "CIRCA ECO GREEN", "a4405766-c80c-4857-aa40-49a3694b82ff"]),
  Object.freeze(["POS0077", "CIRCA NAM VIET", "dee2bb5c-74ad-4378-a848-d8d6226f458b"]),
  Object.freeze(["POS0079", "CIRCA EHOME", "94d37170-ad6e-4dbf-ac7e-a9381dbf73f2"]),
  Object.freeze(["POS0080", "CIRCA AKARI", "a35b730a-7c92-4bad-833d-61e70f4d858f"]),
]);

/** Step 4 costs one call per EPC ever seen in the ledger; above this it is skipped. */
export const MAX_VERIFY = 200;
/** 1000 ledger rows per page; a cap so a server that never ends paging cannot loop forever. */
export const MAX_LEDGER_PAGES = 50;
/** NW answers 429 when called in bursts: back off 1 s, 2 s, 3 s... (brief: at most 6 tries). */
const MAX_ATTEMPTS = 6;
const EPS = 0.01;
/** Per-call parallelism of step 4. */
const VERIFY_THREADS = 4;
/** Java: connect timeout 8 s + read timeout 20 s; here one budget per attempt. */
const CONNECT_TIMEOUT_MS = 8000;
const READ_TIMEOUT_MS = 20000;
const HOST = BASE_URL.replace(/^[a-z]+:\/\//, "").split("/")[0];

// ------------------------------------------------------------------ models
// Factories return plain objects with the Java field names and defaults; they work with or
// without `new`.

export function Product() {
  return { id: null, identifier: null, title: null, baseUnit: null };
}

export function Summary() {
  return { systemStock: 0, rfidStock: 0, untaggedStock: 0 };
}

/** One RFID tag in stock: its EPC and the base units still on it. */
export function Epc(epc, quantity) {
  return { epc: epc, quantity: quantity };
}

/** A warehouse as listed by GET /warehouses. */
export function Warehouse() {
  return { id: null, name: null, code: null };
}

/**
 * Tag count of one product in one NW warehouse.
 *  found          false: the product does not exist on NW (HTTP 404 in step 1); counts are 0
 *  warehouseName  display name of the warehouse when the caller knows it, else null
 *  epcs           the tags counted in epcCount, sorted by EPC
 *  consistent     epcQuantity matches NW's own rfidStock
 *  verified       counted by asking NW about each EPC (step 4), not from the ledger alone
 */
export function EpcStock() {
  return {
    found: false,
    warehouseId: "",
    warehouseName: null,
    epcs: [],
    baseUnit: null,
    epcCount: 0,
    epcQuantity: 0,
    rfidStock: 0,
    systemStock: 0,
    untaggedStock: 0,
    consistent: false,
    verified: false,
    fetchedAt: 0,
  };
}

/**
 * The print run a scanned code belongs to: the QR every label of the run was made from (the
 * "parent QR", which is what ties a unit UID to its EPC) and what the scanned code is in it.
 *  found            false: NW has no print run for the code
 *  unitUid, epc     of the scanned label; null when the code is the parent of several labels
 *  total, mapped    labels of the run, and how many of them already carry an EPC
 */
export function LabelRun() {
  return { found: false, parentQr: null, unitUid: null, epc: null, tagStatus: null, total: 0, mapped: 0, fetchedAt: 0 };
}

/** Balance per EPC from the ledger of one product in one warehouse (insertion-ordered). */
export class Ledger {
  constructor() {
    this.balance = new Map();
    this.rows = 0;
    this.truncated = false;
  }

  /** EPCs whose balance, rounded to 3 decimals, is above 0. */
  inStockCount() {
    let n = 0;
    for (const v of this.balance.values()) if (round3(v) > 0) n++;
    return n;
  }

  inStockQuantity() {
    let q = 0;
    for (const v of this.balance.values()) {
      const r = round3(v);
      if (r > 0) q += r;
    }
    return round3(q);
  }

  /** Every EPC the ledger mentions (candidates for step 4). */
  epcs() {
    return Array.from(this.balance.keys());
  }

  /** The tags in stock (balance above 0) with what is left on each, sorted by EPC. */
  inStock() {
    const out = [];
    for (const [epc, v] of this.balance) {
      const r = round3(v);
      if (r > 0) out.push(Epc(epc, r));
    }
    sortEpcs(out);
    return out;
  }
}

/** Sorts in place by EPC, comparing UTF-16 code units like Java's String.compareTo. */
export function sortEpcs(list) {
  list.sort((a, b) => (a.epc < b.epc ? -1 : a.epc > b.epc ? 1 : 0));
}

function newReply() {
  return { ok: false, http: 0, errorCode: null, message: null, networkError: false, elapsedMs: 0, value: null };
}

// ------------------------------------------------------------------ warehouses

/** NW warehouse of the Circa store with this POS code ("POS0059"), from the built-in list; "" if unknown. */
export function warehouseByCode(posCode) {
  const c = posCode == null ? "" : javaTrim(String(posCode));
  if (c === "") return "";
  for (const w of WAREHOUSES) if (equalsIgnoreCase(w[0], c)) return w[2];
  return "";
}

/** NW warehouse of the Circa store with exactly this name (case and accents ignored); "" if unknown. */
export function warehouseByName(circaStoreName) {
  const n = nameKey(circaStoreName);
  if (n === "") return "";
  for (const w of WAREHOUSES) if (nameKey(w[1]) === n) return w[2];
  return "";
}

/** Built-in NW warehouse for a Circa store: by POS code, else by name; "" if unknown. */
export function warehouseFor(posCode, circaStoreName) {
  const id = warehouseByCode(posCode);
  return id !== "" ? id : warehouseByName(circaStoreName);
}

/** The warehouse of `list` named like the Circa store, or null. */
export function matchByName(list, circaStoreName) {
  const n = nameKey(circaStoreName);
  if (n === "" || list == null) return null;
  for (const w of list) if (nameKey(w.name) === n) return w;
  return null;
}

/** "TAM VIET" for a built-in warehouse, else the first block of the UUID. */
export function warehouseLabel(id) {
  if (id == null || id === "") return "";
  for (const w of WAREHOUSES) if (equalsIgnoreCase(w[2], id)) return shortName(w[1]);
  const dash = id.indexOf("-");
  return dash > 0 ? id.substring(0, dash) + "…" : id;
}

/** "CIRCA TAM VIET" -> "TAM VIET". */
export function shortName(name) {
  const n = name == null ? "" : javaTrim(String(name));
  return n.length > 6 && equalsIgnoreCase(n.substring(0, 6), "CIRCA ") ? javaTrim(n.substring(6)) : n;
}

/** Lower case, no accents, runs of anything but letters and digits as one space. */
export function nameKey(s) {
  return javaTrim(fold(s).replace(/[^a-z0-9]+/g, " "));
}

export function isUuid(s) {
  return typeof s === "string"
    && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(s);
}

function fold(s) {
  if (s == null) return "";
  const d = String(s).normalize("NFD").replace(/\p{M}+/gu, "");
  return d.replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
}

// ------------------------------------------------------------------ calls

/**
 * Authorization header for a Nextwaves key (Settings.nwAuthorizationHeader): a bare key
 * ("nwc_pk_...:nwc_sk_...") gets the "Bearer " scheme; a value that already has a scheme
 * (a space after the first char) is sent as is.
 */
export function nwAuthorizationHeader(key) {
  const k = key == null ? "" : String(key);
  if (k === "") return k;
  if (k.indexOf(" ") > 0) return k;
  return "Bearer " + k;
}

/** Step 1. On HTTP 404 the reply is ok with a null value: the product is not on NW. */
export async function product(key, circaProductId, deps = {}) {
  const r = newReply();
  // The bare Circa id: "CIRCA-1467" answers 404.
  const text = await get(nwAuthorizationHeader(key), "/products/by-external/" + circaProductId, r, deps);
  if (text === null) {
    if (r.http === 404) {
      r.ok = true;
      r.errorCode = null;
      r.message = null;
    }
    return r;
  }
  try {
    r.value = parseProduct(text);
    r.ok = r.value.id !== null;
    if (!r.ok) bad(r, new Error("thiếu id sản phẩm"));
  } catch (e) {
    bad(r, e);
  }
  return r;
}

/** Every open NW warehouse the key can see (one call). */
export async function warehouses(key, deps = {}) {
  const r = newReply();
  const text = await get(nwAuthorizationHeader(key), "/warehouses", r, deps);
  if (text === null) return r;
  try {
    r.value = parseWarehouses(text);
    r.ok = true;
    r.errorCode = null;
    r.message = null;
  } catch (e) {
    bad(r, e);
  }
  return r;
}

/** Steps 2-4 for a product `p` found in step 1. Several calls. */
export async function epcStock(key, p, warehouseId, deps = {}) {
  const now = deps.now || Date.now;
  const start = now();
  const header = nwAuthorizationHeader(key);
  const r = newReply();
  const wh = warehouseId.toLowerCase();
  try {
    let text = await get(header, "/stock/summary?productId=" + enc(p.id) + "&warehouseId=" + enc(wh), r, deps);
    if (text === null) return r;
    let sum;
    try {
      sum = parseSummary(text);
    } catch (e) {
      bad(r, e);
      return r;
    }

    const led = new Ledger();
    let after = 0;
    for (let page = 0; ; page++) {
      if (page >= MAX_LEDGER_PAGES) {
        led.truncated = true;
        break;
      }
      text = await get(header, ledgerPath(p.id, wh, after), r, deps);
      if (text === null) return r;
      let next;
      try {
        next = parseLedgerPage(text, wh, led);
      } catch (e) {
        bad(r, e);
        return r;
      }
      if (next <= after) break;
      after = next;
    }

    const s = EpcStock();
    s.found = true;
    s.warehouseId = wh;
    s.baseUnit = p.baseUnit;
    s.rfidStock = sum.rfidStock;
    s.systemStock = sum.systemStock;
    s.untaggedStock = sum.untaggedStock;
    s.epcs = led.inStock();
    s.epcCount = led.inStockCount();
    s.epcQuantity = led.inStockQuantity();
    s.consistent = Math.abs(s.epcQuantity - s.rfidStock) <= EPS;
    if (!s.consistent && led.balance.size <= MAX_VERIFY) {
      const v = await verify(header, led.epcs(), wh, deps);
      if (v !== null) {
        let q = 0;
        for (const e of v) q += e.quantity;
        s.epcs = v;
        s.epcCount = v.length;
        s.epcQuantity = round3(q);
        s.verified = true;
        s.consistent = Math.abs(s.epcQuantity - s.rfidStock) <= EPS;
      }
    }
    s.fetchedAt = now();
    r.value = s;
    r.ok = true;
    r.errorCode = null;
    r.message = null;
    return r;
  } finally {
    r.elapsedMs = now() - start;
  }
}

export function ledgerPath(productId, wh, after) {
  // afterLedgerNumber must always be sent: without it NW returns the latest 200 rows as a
  // bare array instead of paging from the start.
  return "/stock/ledger?productId=" + enc(productId) + "&warehouseId=" + enc(wh)
    + "&limit=1000&afterLedgerNumber=" + after;
}

/**
 * Step 4: the active tags and the base quantity on each, asking NW about each EPC, 4 at a
 * time. null when any call fails, so the caller keeps the ledger count instead of a partial one.
 * After a failure no new call is started; calls already running are awaited.
 */
async function verify(header, epcs, wh, deps) {
  if (epcs.length === 0) return [];
  const results = new Array(epcs.length);
  let next = 0;
  let failed = false;

  async function one(epc) {
    const rr = newReply();
    const text = await get(header, "/integrations/circa/epcs/" + enc(epc), rr, deps);
    if (text === null) return rr.http === 404 ? [0, 0] : null;
    try {
      return parseEpc(text, wh);
    } catch (e) {
      return null;
    }
  }

  async function worker() {
    while (!failed && next < epcs.length) {
      const i = next++;
      let v;
      try {
        v = await one(epcs[i]);
      } catch (e) {
        v = null;
      }
      if (v === null) {
        failed = true;
        return;
      }
      results[i] = v;
    }
  }

  const workers = [];
  for (let k = 0; k < Math.min(VERIFY_THREADS, epcs.length); k++) workers.push(worker());
  await Promise.all(workers);
  if (failed) return null;

  const active = [];
  for (let i = 0; i < epcs.length; i++) {
    const v = results[i];
    if (v[0] > 0) active.push(Epc(epcs[i], round3(v[1])));
  }
  sortEpcs(active);
  return active;
}

// ------------------------------------------------------------------ parent QR of a label

export function labelRunPath(code) {
  return "/printing/labels/generations/" + enc(code);
}

/**
 * Parent QR of a scanned label: its code, its URL, or the EPC it was bound to. One call. A
 * code NW has no run for (HTTP 404, CIRCA_LABEL_GENERATION_NOT_FOUND) is an ok reply with
 * `found` false.
 */
export async function labelRun(key, code, deps = {}) {
  const now = deps.now || Date.now;
  const r = newReply();
  const text = await get(nwAuthorizationHeader(key), labelRunPath(code), r, deps);
  if (text === null) {
    if (r.http === 404) {
      r.ok = true;
      r.errorCode = null;
      r.message = null;
      r.value = LabelRun();
      r.value.fetchedAt = now();
    }
    return r;
  }
  try {
    r.value = parseLabelRun(text, code);
    r.value.fetchedAt = now();
    r.ok = true;
  } catch (e) {
    bad(r, e);
  }
  return r;
}

export function parseLabelRun(text, code) {
  const o = body(text);
  const run = LabelRun();
  run.parentQr = str(o, "parentQr");
  run.found = run.parentQr !== null;
  const children = optJSONArray(o, "children");
  const n = children === null ? 0 : children.length;
  let mine = null;
  for (let i = 0; i < n; i++) {
    const c = isObject(children[i]) ? children[i] : null;
    if (c === null) continue;
    run.total++;
    if (optBoolean(c, "mapped", false) && str(c, "epc") !== null) run.mapped++;
    if (mine === null && (sameCode(code, str(c, "unitUid")) || sameCode(code, str(c, "epc")))) mine = c;
  }
  const summary = optJSONObject(o, "summary");
  if (summary !== null) {
    run.total = Math.max(run.total, optInt(summary, "total", 0));
    run.mapped = Math.max(run.mapped, optInt(summary, "mapped", 0));
  }
  // Scanning the parent of a single label names that label too.
  if (mine === null && n === 1 && sameCode(code, run.parentQr)) mine = isObject(children[0]) ? children[0] : null;
  if (mine !== null) {
    run.unitUid = str(mine, "unitUid");
    run.epc = str(mine, "epc");
    run.tagStatus = str(mine, "tagStatus");
  }
  return run;
}

/** Same label code; a scan may carry the URL, NW answers the bare code. */
export function sameCode(scanned, code) {
  if (scanned == null || code == null) return false;
  let s = javaTrim(String(scanned));
  const cut = s.indexOf("?");
  if (cut >= 0) s = s.substring(0, cut);
  const slash = s.lastIndexOf("/");
  if (slash >= 0) s = s.substring(slash + 1);
  return equalsIgnoreCase(s, javaTrim(String(code)));
}

/** "12 tem · 12 đã gắn EPC" of the run, or null for a run of one label. */
export function runLine(run) {
  if (run == null || !run.found || run.total <= 1) return null;
  return run.total + " tem · " + run.mapped + " đã gắn EPC";
}

/**
 * Rows the detail popup shows for a label run (ScanDetailDialog): UID and EPC of the scanned
 * label, merged into one "UID = EPC" row when the tag's QR is the EPC itself, then the run
 * line. Rows without a value are left out, as the popup does. Each row: {label, value, mono}
 * (mono: show the value in a monospace font).
 */
export function labelRows(run) {
  const rows = [];
  if (run == null || !run.found) return rows;
  const add = (label, value, mono) => {
    if (value != null && value !== "") rows.push({ label: label, value: value, mono: mono });
  };
  if (run.unitUid != null && equalsIgnoreCase(run.unitUid, run.epc)) {
    add("UID = EPC", run.epc, true);
  } else {
    add("UID", run.unitUid, true);
    add("EPC", run.unitUid != null && run.epc == null ? "chưa gắn thẻ" : run.epc, run.epc != null);
  }
  add("Lần in của Parent QR", runLine(run), false);
  return rows;
}

// ------------------------------------------------------------------ transport

/** GET with back-off on 429; the body on HTTP 2xx, otherwise null with the error fields of r filled. */
async function get(header, path, r, deps) {
  const fetchFn = deps.fetch || defaultFetch;
  const sleep = deps.sleep || defaultSleep;
  const signal = deps.signal || null;
  const budget = deps.timeoutMs != null
    ? deps.timeoutMs
    : (deps.connectTimeoutMs != null ? deps.connectTimeoutMs : CONNECT_TIMEOUT_MS)
      + (deps.readTimeoutMs != null ? deps.readTimeoutMs : READ_TIMEOUT_MS);

  // Android's HTTP stack rejects a header value with control or non-ASCII chars.
  if (!headerValueOk(header)) {
    r.ok = false;
    r.errorCode = "BAD_REQUEST";
    r.message = "Khóa Nextwaves có ký tự không hợp lệ. Mở lại link cài đặt do quản lý gửi.";
    return null;
  }

  for (let attempt = 1; ; attempt++) {
    if (signal !== null && signal.aborted) return cancelled(r);
    const ctl = new AbortController();
    let timedOut = false;
    let gotStatus = false;
    let timer = null;
    let onAbort = null;
    // Raced against fetch and the body read, so the budget and a cancel hold even if the fetch
    // implementation ignores the signal.
    const stop = new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        ctl.abort();
        reject(new Error("timeout"));
      }, budget);
      onAbort = () => {
        ctl.abort();
        reject(new Error("cancelled"));
      };
      if (signal !== null) signal.addEventListener("abort", onAbort);
    });
    stop.catch(() => {});
    let text;
    try {
      const res = await Promise.race([fetchFn(BASE_URL + path, {
        method: "GET",
        headers: { Accept: "application/json", Authorization: header },
        cache: "no-store",
        signal: ctl.signal,
      }), stop]);
      r.http = res.status;
      gotStatus = true;
      text = await Promise.race([res.text(), stop]);
      if (text == null) text = "";
    } catch (e) {
      if (!timedOut && signal !== null && signal.aborted) return cancelled(r);
      describeFailure(e, timedOut, gotStatus, r, onLineOf(deps));
      return null;
    } finally {
      clearTimeout(timer);
      if (signal !== null) signal.removeEventListener("abort", onAbort);
    }
    if (r.http === 429 && attempt < MAX_ATTEMPTS) {
      await sleep(1000 * attempt);
      continue;
    }
    if (r.http >= 200 && r.http < 300) return text;
    describeError(r.http, text, r);
    return null;
  }
}

function defaultFetch(url, init) {
  return globalThis.fetch(url, init);
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** okhttp's header value rule: no control chars except tab, nothing from DEL up. */
function headerValueOk(v) {
  for (let i = 0; i < v.length; i++) {
    const c = v.charCodeAt(i);
    if ((c < 0x20 && c !== 0x09) || c >= 0x7f) return false;
  }
  return true;
}

function cancelled(r) {
  r.ok = false;
  r.errorCode = "CANCELLED";
  r.message = "Đã hủy";
  return null;
}

/** deps.onLine (boolean or function), else navigator.onLine; unknown counts as online. */
function onLineOf(deps) {
  if (typeof deps.onLine === "function") return deps.onLine() !== false;
  if (typeof deps.onLine === "boolean") return deps.onLine;
  const nav = globalThis.navigator;
  return !(nav && nav.onLine === false);
}

/**
 * ApiClient.describeFailure for fetch. Browsers do not tell DNS, refused and TLS failures apart
 * (fetch rejects with one TypeError), so: our timeout is TIMEOUT; no HTTP status while the
 * device says it is offline is NO_NETWORK; any other rejected fetch before an HTTP status is
 * CONNECT; anything else, such as a failure while reading the body, is NETWORK with the error text.
 */
function describeFailure(e, timedOut, gotStatus, r, onLine) {
  r.ok = false;
  r.networkError = r.http === 0;
  if (timedOut || (e != null && e.name === "TimeoutError")) {
    r.errorCode = "TIMEOUT";
    r.message = "Nextwaves không phản hồi kịp (mạng yếu hoặc máy chủ chậm). Quét lại sau.";
  } else if (!gotStatus && !onLine) {
    r.errorCode = "NO_NETWORK";
    r.message = "Máy chưa có Internet: không tìm thấy máy chủ " + HOST + ". Kiểm tra Wi-Fi / 4G rồi quét lại.";
  } else if (!gotStatus && e instanceof TypeError) {
    r.errorCode = "CONNECT";
    r.message = "Không kết nối được tới " + HOST + ". Mạng Wi-Fi có thể đang chặn, thử Wi-Fi khác hoặc 4G.";
  } else {
    r.errorCode = "NETWORK";
    r.message = "Không gọi được Nextwaves: " + (e != null && e.message !== undefined ? e.message : String(e));
  }
}

export function describeError(http, text, r) {
  r.ok = false;
  let code = null;
  let msg = null;
  try {
    const o = newJSONObject(text);
    code = str(o, "code");
    msg = str(o, "message");
    const err = optJSONObject(o, "error");
    if (err !== null) {
      if (code === null) code = str(err, "code");
      if (msg === null) msg = str(err, "message");
    } else if (msg === null) {
      msg = str(o, "error");
    }
  } catch (ignored) {
    // non-JSON body (proxy page etc.)
  }
  r.errorCode = code !== null ? code : "HTTP_" + http;
  if (http === 401) {
    r.message = "Khóa Nextwaves sai hoặc đã hết hạn. Mở lại link cài đặt do quản lý gửi.";
  } else if (http === 403) {
    r.message = "Khóa Nextwaves không có quyền với kho này.";
  } else if (http === 429) {
    r.message = "Nextwaves đang giới hạn số lần gọi. Bấm LÀM MỚI sau ít giây.";
  } else {
    r.message = "Nextwaves lỗi " + (http > 0 ? "HTTP " + http : "") + (msg !== null ? ": " + msg : "");
  }
}

function bad(r, e) {
  r.ok = false;
  r.value = null;
  r.errorCode = "BAD_RESPONSE";
  r.message = "Phản hồi Nextwaves không hợp lệ: " + (e != null && e.message !== undefined ? e.message : String(e));
}

// ------------------------------------------------------------------ parsing

/** The object itself, or its "data" member when NW wraps it. */
function body(text) {
  const o = newJSONObject(text);
  const d = optJSONObject(o, "data");
  return d !== null && !has(o, "id") && !has(o, "rfidStock") && !has(o, "status") ? d : o;
}

export function parseProduct(text) {
  const o = body(text);
  const p = Product();
  p.id = str(o, "id");
  p.identifier = str(o, "productIdentifier");
  p.title = str(o, "title");
  p.baseUnit = str(o, "baseUnitOfMeasure");
  return p;
}

/** GET /warehouses: a bare array (or {data:[...]}); transit and closed locations are left out. */
export function parseWarehouses(text) {
  const t = javaTrim(text);
  const rows = t.startsWith("[") ? newJSONArray(t) : optJSONArray(newJSONObject(t), "data");
  const out = [];
  if (rows === null) return out;
  for (const item of rows) {
    if (!isObject(item)) continue;
    const id = str(item, "id");
    const name = str(item, "name");
    if (!isUuid(id) || name === null || str(item, "closedAt") !== null) continue;
    const type = str(item, "locationType");
    if (type !== null && !equalsIgnoreCase("warehouse", type)) continue;
    const w = Warehouse();
    w.id = id.toLowerCase();
    w.name = name;
    w.code = str(item, "code");
    out.push(w);
  }
  return out;
}

export function parseSummary(text) {
  const o = body(text);
  const s = Summary();
  s.systemStock = optDouble(o, "systemStock", 0);
  s.rfidStock = optDouble(o, "rfidStock", 0);
  s.untaggedStock = optDouble(o, "untaggedStock", 0);
  if (Number.isNaN(s.systemStock)) s.systemStock = 0;
  if (Number.isNaN(s.rfidStock)) s.rfidStock = 0;
  if (Number.isNaN(s.untaggedStock)) s.untaggedStock = 0;
  return s;
}

/**
 * Adds one ledger page to `led`: each row of warehouse `wh` splits its quantity (positive in,
 * negative out) evenly over its EPCs. Returns the cursor for the next page, or -1 when there is
 * none (empty page, or a bare array without a cursor).
 */
export function parseLedgerPage(text, wh, led) {
  const t = javaTrim(text);
  let rows;
  let next = -1;
  if (t.startsWith("[")) {
    rows = newJSONArray(t);
  } else {
    const o = newJSONObject(t);
    rows = optJSONArray(o, "data");
    if (!isNull(o, "nextAfter")) next = optLong(o, "nextAfter", -1);
  }
  if (rows === null || rows.length === 0) return -1;
  for (const row of rows) {
    if (!isObject(row)) continue;
    led.rows++;
    if (!equalsIgnoreCase(wh, optString(row, "warehouseId", ""))) continue;
    const epcs = optJSONArray(row, "epcs");
    if (epcs === null || epcs.length === 0) continue;
    const per = optDouble(row, "quantity", 0) / epcs.length;
    if (Number.isNaN(per)) continue;
    for (const e of epcs) {
      const epc = isObject(e) ? str(e, "epc") : e == null ? null : javaTrim(javaString(e));
      if (epc === null || epc === "" || epc === "null") continue;
      const prev = led.balance.get(epc);
      led.balance.set(epc, (prev === undefined ? 0 : prev) + per);
    }
  }
  return next;
}

/** Step 4 answer: [1, baseQuantity] for an active tag in `wh`, else [0, 0]. */
export function parseEpc(text, wh) {
  const o = body(text);
  const active = equalsIgnoreCase("active", optString(o, "status", ""))
    && equalsIgnoreCase(wh, optString(o, "warehouseId", ""));
  if (!active) return [0, 0];
  const q = optDouble(o, "baseQuantity", 0);
  return [1, Number.isNaN(q) ? 0 : q];
}

/** Java Math.round(v * 1000) / 1000.0: ties toward +infinity, NaN gives 0, never -0. */
export function round3(v) {
  const x = v * 1000;
  if (Number.isNaN(x)) return 0;
  if (x >= 9223372036854775807) return 9223372036854775807 / 1000;
  if (x <= -9223372036854775808) return -9223372036854775808 / 1000;
  return Math.round(x) / 1000 + 0;
}

// ------------------------------------------------------------------ formatting

/** "31 thẻ · 93 cái", "0 thẻ (sản phẩm chưa có trên NW)". */
export function line(s) {
  if (s == null) return null;
  if (!s.found) return "0 thẻ (sản phẩm chưa có trên NW)";
  let b = s.epcCount + " thẻ";
  if (s.epcQuantity > 0) {
    b += " · " + qty(s.epcQuantity);
    if (s.baseUnit != null) b += " " + s.baseUnit;
  }
  if (!s.consistent) b += " (chưa khớp NW)";
  return b;
}

/**
 * CircaClient.qty: one decimal at most, rounded half to even (Math.rint), "." for thousands and
 * "," for decimals: 1234567 -> "1.234.567", 1234.5 -> "1.234,5", 2.96 -> "3".
 */
function qty(v) {
  const r = rint(v * 10) / 10;
  if (Math.abs(r - rint(r)) < 1e-9) {
    const n = rint(r);
    return (n < 0 ? "-" : "") + groupThousands(Math.abs(n).toFixed(0));
  }
  if (!Number.isFinite(r)) return String(r);
  const fixed = Math.abs(r).toFixed(1);
  const dot = fixed.indexOf(".");
  return (r < 0 ? "-" : "") + groupThousands(fixed.substring(0, dot)) + "," + fixed.substring(dot + 1);
}

function groupThousands(digits) {
  let out = "";
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += ".";
    out += digits.charAt(i);
  }
  return out;
}

/** Java Math.rint: nearest integer, ties to even. */
function rint(x) {
  if (!Number.isFinite(x)) return x;
  const f = Math.floor(x);
  const d = x - f;
  if (d < 0.5) return f;
  if (d > 0.5) return f + 1;
  return f % 2 === 0 ? f : f + 1;
}

// ------------------------------------------------------------------ helpers (Java / org.json semantics)

/** CircaClient.enc: URLEncoder.encode(s, "UTF-8") with "%20" for spaces. */
function enc(s) {
  const t = s == null ? "" : String(s);
  // URLEncoder turns an unpaired surrogate into "?"; encodeURIComponent would throw.
  let w = "";
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = i + 1 < t.length ? t.charCodeAt(i + 1) : 0;
      if (d >= 0xdc00 && d <= 0xdfff) {
        w += t.charAt(i) + t.charAt(i + 1);
        i++;
      } else {
        w += "?";
      }
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      w += "?";
    } else {
      w += t.charAt(i);
    }
  }
  // URLEncoder leaves only A-Z a-z 0-9 . - * _ as they are.
  return encodeURIComponent(w).replace(/[!'()~]/g, (ch) => "%" + ch.charCodeAt(0).toString(16).toUpperCase());
}

/** Java String.trim(): strips chars <= U+0020 only. */
function javaTrim(s) {
  return String(s).replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, "");
}

/** Java String.equalsIgnoreCase, char by char. */
function equalsIgnoreCase(a, b) {
  if (a == null || b == null) return false;
  const x = String(a);
  const y = String(b);
  if (x.length !== y.length) return false;
  for (let i = 0; i < x.length; i++) {
    const p = x.charAt(i);
    const q = y.charAt(i);
    if (p === q) continue;
    const up = upper1(p);
    const uq = upper1(q);
    if (up === uq || lower1(up) === lower1(uq)) continue;
    return false;
  }
  return true;
}

function upper1(ch) {
  const u = ch.toUpperCase();
  return u.length === 1 ? u : ch;
}

function lower1(ch) {
  if (ch === "İ") return "i";
  const l = ch.toLowerCase();
  return l.length === 1 ? l : ch;
}

function isObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function has(o, key) {
  return Object.prototype.hasOwnProperty.call(o, key);
}

/** org.json isNull: missing or JSON null. */
function isNull(o, key) {
  return !has(o, key) || o[key] === null;
}

/** new JSONObject(text): the text must be one JSON object. */
function newJSONObject(text) {
  const v = JSON.parse(text);
  if (!isObject(v)) throw new Error("Value " + describeJson(v) + " cannot be converted to JSONObject");
  return v;
}

/** new JSONArray(text): the text must be one JSON array. */
function newJSONArray(text) {
  const v = JSON.parse(text);
  if (!Array.isArray(v)) throw new Error("Value " + describeJson(v) + " cannot be converted to JSONArray");
  return v;
}

function describeJson(v) {
  const s = JSON.stringify(v);
  return s === undefined ? String(v) : s.length > 60 ? s.substring(0, 60) + "..." : s;
}

function optJSONObject(o, key) {
  const v = has(o, key) ? o[key] : null;
  return isObject(v) ? v : null;
}

function optJSONArray(o, key) {
  const v = has(o, key) ? o[key] : null;
  return Array.isArray(v) ? v : null;
}

/** Text of a JSON value the way Java's toString gives it (strings as is). */
function javaString(v) {
  if (typeof v === "string") return v;
  if (v !== null && typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function optString(o, key, fallback) {
  if (isNull(o, key)) return fallback;
  return javaString(o[key]);
}

/** A non-empty trimmed string field, or null (missing, JSON null, object, array, blank). */
function str(o, key) {
  if (isNull(o, key)) return null;
  const v = o[key];
  if (typeof v === "object") return null;
  const s = javaTrim(javaString(v));
  return s === "" ? null : s;
}

/**
 * org.json's number coercion (JSON.toDouble on Android): a number as it is, a string parsed
 * like Double.valueOf; null for anything else or an unparsable string.
 */
function optNumber(o, key) {
  const v = has(o, key) ? o[key] : null;
  if (typeof v === "number") return v;
  if (typeof v === "string") return parseJavaDouble(v);
  return null;
}

function optDouble(o, key, fallback) {
  const d = optNumber(o, key);
  return d === null ? fallback : d;
}

function optInt(o, key, fallback) {
  const d = optNumber(o, key);
  return d === null ? fallback : javaToInt(d);
}

function optLong(o, key, fallback) {
  const d = optNumber(o, key);
  return d === null ? fallback : javaToLong(d);
}

function optBoolean(o, key, fallback) {
  const v = has(o, key) ? o[key] : null;
  if (typeof v === "boolean") return v;
  if (typeof v === "string") {
    if (equalsIgnoreCase(v, "true")) return true;
    if (equalsIgnoreCase(v, "false")) return false;
  }
  return fallback;
}

const JAVA_DOUBLE = /^[+-]?(?:NaN|Infinity|(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?[fFdD]?)$/;

/** Double.valueOf for decimal text (Java trim, NaN, Infinity, f/d suffix); null if not a number. */
function parseJavaDouble(s) {
  const t = javaTrim(s);
  if (!JAVA_DOUBLE.test(t)) return null;
  return Number(t.replace(/[fFdD]$/, ""));
}

/** Java (int) cast of a double: truncate, saturate, NaN gives 0. */
function javaToInt(d) {
  if (Number.isNaN(d)) return 0;
  if (d >= 2147483647) return 2147483647;
  if (d <= -2147483648) return -2147483648;
  return Math.trunc(d) + 0;
}

/** Java (long) cast of a double: truncate, saturate, NaN gives 0. */
function javaToLong(d) {
  if (Number.isNaN(d)) return 0;
  if (d >= 9223372036854775807) return 9223372036854775807;
  if (d <= -9223372036854775808) return -9223372036854775808;
  return Math.trunc(d) + 0;
}
