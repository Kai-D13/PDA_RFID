// Tests for web/js/resolver.js: Resolver.java without the local table, plus the result-applying
// code of MainActivity (loadExtra / loadNw / loadParent). Fake fetch routed by URL, fake clock.
// Run: node --test web/test/resolver.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as R from "../js/resolver.js";
import * as L from "../js/result.js";
import * as C from "../js/circa.js";
import * as NW from "../js/nextwaves.js";
import { createSettings, buildSetupLink } from "../js/settings.js";

const T0 = 1800000000000;
const CIRCA = "https://api.v2.circa.vn";
const CK = "ck_u_test.secret";
const NK = "nwc_pk_test:nwc_sk_test";
const WH = NW.WH_LUMINA;
const FULL = { circaKey: CK, nwKey: NK, storeId: "s-1", storeCode: "POS0012", storeName: "CIRCA LUMINA", clientId: 1 };
const CODE_URL = "https://qr.v2.circa.vn/item/1757390400000MC011";
const CODE = "1757390400000MC011";

// ------------------------------------------------------------------ payloads (from circa.test.mjs / nextwaves.test.mjs)

const QR_BODY = '{"success":true,"data":{"product_id":1467,"product_name":"Vita c glucose mekophar (lốc/46 túi/24 viên)",'
  + '"sku":"CIRCA.MEK-VIT-001","lot":"25055KN","vat":5,"expired_date":"23-08-2027","unit_name":"túi",'
  + '"lot_detail":null,"retail_unit_detail":{"unit":"túi","convert_rate":24,"is_rfid_unit":false},'
  + '"image_urls":["https://cdn-gcs.thuocsi.vn/thuocsi-live/images/a","","http://insecure/b"]}}';

const STOCK_1467 = '{"success":true,"data":{"list":['
  + '{"sku":"CIRCA.MEK-VIT-001","product_id":1467,"product_name":"Vita C","base_unit":"viên",'
  + '"on_hand_qty":3312,"available_qty":0,"seller_code":"CIRCA","items":[{"location_id":"l1",'
  + '"location_code":"WH-INBOUND","location_name":"Kho Inbound","on_hand_qty":3312,"details":['
  + '{"lot_date":"25074KN-181027","on_hand_qty":1104,"doc_code":"PO00060467","available_qty":1104},'
  + '{"lot_date":"25048KN-140727","on_hand_qty":2208,"doc_code":"PO00044608","available_qty":2208}]}]},'
  + '{"sku":"CIRCA.HXYV84FW","product_id":108439,"base_unit":"viên","on_hand_qty":180,"items":[]}'
  + '],"total":2,"limit":50,"page":1}}';

const DETAIL_1467 = '{"success":true,"data":{"product_id":1467,"name":"Vita C Glucose Mekophar (Hộp/46 túi/24 viên)",'
  + '"volumes":"Hộp 46 túi x 24 viên ngậm","code":"MEK-VIT-001","registration_number":"893100929424",'
  + '"image_urls":["https://cdn-gcs.thuocsi.vn/thuocsi-live/images/x"],"skus":[],"retail_units":['
  + '{"unit":"hộp","base_unit":false,"convert_rate":1104,"is_rfid_unit":true},'
  + '{"unit":"túi","base_unit":false,"convert_rate":24,"is_rfid_unit":false},'
  + '{"unit":"viên","base_unit":true,"convert_rate":1,"is_rfid_unit":false}]}}';

const STOCK_4751 = '{"success":true,"data":{"list":['
  + '{"sku":"CIRCA.AAA-001","product_id":4751,"base_unit":"viên","on_hand_qty":29,"available_qty":29,'
  + '"seller_code":"CIRCA","items":['
  + '{"location_code":"General","location_name":"General","on_hand_qty":29,"details":['
  + '{"lot_date":"429457-080930","on_hand_qty":20,"doc_code":"PO2"},'
  + '{"lot_date":"416797-140330","on_hand_qty":9,"doc_code":"PO1"},'
  + '{"lot_date":"400000-010129","on_hand_qty":0,"doc_code":"PO0"}]},'
  + '{"location_code":"2C","location_name":"2C","on_hand_qty":0,"details":[]}]},'
  + '{"sku":"OTHER.BBB-002","product_id":4751,"base_unit":"viên","on_hand_qty":5,"available_qty":5,'
  + '"items":[{"location_code":"3D","location_name":"3D","on_hand_qty":5,"details":['
  + '{"lot_date":"NODATE","on_hand_qty":5,"doc_code":"PO9"}]}]}'
  + '],"total":2,"limit":50,"page":1}}';

function move(at, type, dir, qty, lot, loc, ref, doc) {
  return '{"id":"x","product_id":4751,"base_quantity":' + qty + ',"lot_date":"' + lot + '",'
    + '"type":"' + type + '","ref_number":"' + ref + '","location":{"name":"' + loc + '","code":"c"},'
    + '"created_at":"' + at + '","updated_at":"' + at + '",'
    + '"simple_location_detail":{"doc_code":"' + doc + '","seller_code":"CIRCA","sku_code":""},'
    + '"sku_code":"CIRCA.AAA-001","location_detail":{"on_hand_qty":0},'
    + '"quantity_change_direction":"' + dir + '"}';
}

const HISTORY = '{"success":true,"data":{"allocations":['
  + move("2026-11-11T07:49:22.833965Z", "COMPLETED_PURCHASE_ORDER", "DECREASE", 20, "429457-080930", "Kho Inbound", "PUT1", "PO2") + ","
  + move("2026-11-11T07:49:22.833965Z", "COMPLETED_PUT", "INCREASE", 20, "429457-080930", "General", "PUT1", "PO2") + ","
  + move("2026-11-11T07:49:18.368567Z", "PURCHASE_ORDER", "INCREASE", 20, "429457-080930", "Kho Inbound", "GR1", "PO2")
  + "]}}";

const STORES_BODY = '{"success":true,"data":{"principal_id":"p","clients":[{"client_id":1,"name":"CIRCA",'
  + '"stores":['
  + '{"id":"s-2","code":"POS0084","name":"CIRCA KHO BẮC NINH","capabilities":[]},'
  + '{"id":"s-1","code":"POS0009","name":"CIRCA CENTRAL","capabilities":["inventory.view"]}]}]}}';

function unitJson(id, name, master, code, rate, base, rfid) {
  return '{"id":"' + id + '","unit":"' + name + '","base_unit":' + base + ',"convert_rate":' + rate.toFixed(1)
    + ',"code":"' + code + '","master_unit_code":"' + master + '","status":"ACTIVE",'
    + '"is_rfid_unit":' + rfid + "}";
}

/** Global list: units in "rfid_unit_options", ids differ from the chain's units (TagConfigTest). */
const GLOBAL = '{"success":true,"data":{"items":[{"product_id":2009922,'
  + '"type_tag":"temgap","configured":true,"rfid_unit_code":"lot","rfid_unit_name":"lốc",'
  + '"rfid_config_scope":"GLOBAL","retail_units":[],"rfid_unit_options":['
  + unitJson("63adcb41", "lốc", "lot", "", 4, false, true) + ","
  + unitJson("bcbf7663", "hộp", "box", "", 1, true, false) + "]}]}}";

/** Chain list: units in "retail_units" (TagConfigTest). */
const CLIENT = '{"success":true,"data":{"items":[{"product_id":2009922,'
  + '"type_tag":"temthuong","configured":true,"rfid_unit_code":"box","rfid_unit_name":"hộp",'
  + '"rfid_config_scope":"CUSTOMER","retail_units":['
  + unitJson("d99933d6", "hộp", "box", "QwuBYMCJb", 1, true, true) + ","
  + unitJson("657207f9", "lốc", "lot", "EBhVqLvUf", 4, false, false) + ","
  + '{"id":"old","unit":"thùng","convert_rate":24,"status":"INACTIVE"}'
  + '],"rfid_unit_options":[]}]}}';

/** Tag list answer for any product: typeTag null = Circa has the product but no tag type. */
function tagList(pid, typeTag, unitName, scope) {
  return JSON.stringify({ success: true, data: { items: [{
    product_id: pid, type_tag: typeTag == null ? "" : typeTag, configured: typeTag != null,
    rfid_unit_name: unitName == null ? "" : unitName, rfid_config_scope: scope, retail_units: [],
  }] } });
}

const NOT_FOUND_LIST = '{"success":true,"data":{"items":[]}}';
const ERR_500 = '{"success":false,"errors":[{"code":"UNKNOWN","message":"boom","status":"UNKNOWN"}]}';

const PID_NW = "45bd0fc9-c0cc-4ac5-8bee-d9b84468845e";
const NW_PRODUCT = JSON.stringify({ id: PID_NW, productIdentifier: "CIRCA-1467", title: "Vita C", baseUnitOfMeasure: "viên" });
const NW_SUMMARY = JSON.stringify({ systemStock: 6, rfidStock: 6, untaggedStock: 0 });
function nwLedger(wh) {
  return JSON.stringify({ data: [{ ledgerNumber: 1, warehouseId: wh, quantity: 6, epcs: ["E2", "E1"] }], nextAfter: 1 });
}
const NW_EMPTY_PAGE = JSON.stringify({ data: [], nextAfter: 1 });

function child(uid, epc) {
  return '{"unitUid":"' + uid + '","mapped":' + (epc != null) + ',"epc":'
    + (epc == null ? "null" : '"' + epc + '"') + ',"tagStatus":' + (epc == null ? "null" : '"active"')
    + ',"productId":"c736f7a0","warehouseId":"3f7bd541","printJobId":"","printState":null}';
}

/** A Circa item label reprinted from a parent QR: three labels, one not yet bound to an EPC (ParentQrTest). */
const RUN = '{"code":"1794363702000C11","source":"tags","generationId":"",'
  + '"parentQr":"1792663313190C187","state":"tagged","superseded":false,"attempt":0,'
  + '"expectedCount":3,"mintedCount":3,"errorCode":null,"message":null,'
  + '"summary":{"total":3,"mapped":2,"unmapped":1},"children":['
  + child("1794363557039C11", "E280691500004029AFE145CF") + ","
  + child("1794363702000C11", "E280691500005029AFE121CF") + ","
  + child("1794363615015C11", null) + "]}";

// ------------------------------------------------------------------ fakes

function memStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

function makeSettings(cfg) {
  const s = createSettings(memStorage());
  if (cfg) s.applyConfig(JSON.stringify(cfg));
  return s;
}

function classify(url) {
  if (url.startsWith(CIRCA)) {
    const p = url.slice(CIRCA.length);
    if (/^\/v1\/pos\/[^/]+\/qr\//.test(p)) return "qr";
    if (p === "/v1/product/admin/client-rfid-tag-types/list") return "clientTag";
    if (p === "/v1/product/admin/rfid-tag-types/list") return "globalTag";
    if (/^[/]v1[/]product[/]admin[/][0-9]+[/]client-rfid-tag-type$/.test(p)) return "clientSave";
    if (/^[/]v1[/]product[/]admin[/][0-9]+[/]rfid-tag-type$/.test(p)) return "globalSave";
    if (p.startsWith("/v1/product?")) return "search";
    if (p.startsWith("/v1/inventory/admin/stock/search")) return "stock";
    if (/^\/v1\/pos\/[^/]+\/product\//.test(p)) return "detail";
    if (p === "/v1/inventory/history") return "history";
    if (p === "/v1/authz/me") return "stores";
  } else if (url.startsWith(NW.BASE_URL)) {
    const p = url.slice(NW.BASE_URL.length);
    if (p.startsWith("/products/by-external/")) return "nwProduct";
    if (p === "/warehouses") return "nwWarehouses";
    if (p.startsWith("/stock/summary?")) return "nwSummary";
    if (p.startsWith("/stock/ledger?")) return "nwLedger";
    if (p.startsWith("/printing/labels/generations/")) return "nwRun";
  }
  return "unknown";
}

const ok = (body) => ({ status: 200, body });
const status = (code, body) => ({ status: code, body: body === undefined ? "" : body });
const offline = () => {
  throw new TypeError("Failed to fetch");
};

/** Product id of a tag list call (its JSON body). */
function tagPid(call) {
  return JSON.parse(call.init.body).product_ids[0];
}

/** Handlers per endpoint; a handler gets {kind, url, init, n} and returns {status, body}, a Response, or throws. */
function defaults() {
  return {
    qr: () => ok(QR_BODY),
    clientTag: (c) => ok(tagList(tagPid(c), "temthuong", "hộp", "CUSTOMER")),
    globalTag: (c) => ok(tagList(tagPid(c), "temgap", "lốc", "GLOBAL")),
    stock: () => ok(STOCK_1467),
    detail: () => ok(DETAIL_1467),
    history: () => ok(HISTORY),
    stores: () => ok(STORES_BODY),
    nwProduct: () => ok(NW_PRODUCT),
    nwWarehouses: () => ok("[]"),
    nwSummary: () => ok(NW_SUMMARY),
    nwLedger: (c) => (c.url.endsWith("afterLedgerNumber=0") ? ok(nwLedger(new URL(c.url).searchParams.get("warehouseId"))) : ok(NW_EMPTY_PAGE)),
    nwRun: () => ok(RUN),
  };
}

function fakeServer(overrides) {
  const handlers = Object.assign(defaults(), overrides || {});
  const calls = [];
  const fetch = async (url, init) => {
    const kind = classify(url);
    const call = { kind, url, init, n: calls.filter((c) => c.kind === kind).length + 1 };
    calls.push(call);
    const h = handlers[kind];
    if (!h) throw new Error("unexpected call " + url);
    const out = await h(call);
    if (out instanceof Response) return out;
    return new Response(out.body, { status: out.status });
  };
  const count = (kind) => calls.filter((c) => c.kind === kind).length;
  const reset = () => {
    calls.length = 0;
  };
  return { fetch, calls, handlers, count, reset };
}

function setup(cfg, overrides, extra) {
  const clock = { t: T0 };
  const srv = fakeServer(overrides);
  const settings = makeSettings(cfg === undefined ? FULL : cfg);
  const resolver = R.createResolver(settings, Object.assign({
    fetch: srv.fetch,
    now: () => clock.t,
    onLine: true,
    sleep: async () => {},
  }, extra || {}));
  return { clock, srv, settings, resolver };
}

/** A promise with its resolve function, to hold a fake answer until the test releases it. */
function gate() {
  let open;
  const p = new Promise((r) => {
    open = r;
  });
  return { p, open };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

async function until(cond) {
  for (let i = 0; i < 200 && !cond(); i++) await tick();
  assert.ok(cond(), "condition not reached");
}

// ------------------------------------------------------------------ constants and applyTag

test("constants are the Java ones", () => {
  assert.equal(R.STOCK_TTL_MS, 60000);
  assert.equal(R.DETAIL_RETRY_MS, 600000);
  assert.equal(R.TAG_TTL_MS, 600000);
  assert.equal(R.TAG_DOWN_MS, 30000);
  assert.equal(R.STOCK_CACHE_SIZE, 200);
  assert.equal(R.HISTORY_CACHE_SIZE, 20);
  assert.equal(R.DETAIL_CACHE_SIZE, 300);
  assert.equal(R.NW_STOCK_CACHE_SIZE, 200);
  assert.equal(R.NW_PRODUCT_CACHE_SIZE, 300);
  assert.equal(R.RUN_CACHE_SIZE, 500);
  assert.equal(R.TAG_CACHE_SIZE, 500);
  assert.equal(R.QR_CACHE_SIZE, 500);
});

/** TagConfigTest.putsCircasConfigurationOnTheScanResult, without the local table. */
test("putsCircasConfigurationOnTheScanResult", () => {
  const g = C.parseTagConfigs(GLOBAL, true)[0];
  let r = L.LookupResult(T0);
  assert.equal(R.applyTag(r, g, 1), true);
  assert.equal(r.status, L.TEM_GAP);
  assert.equal(r.tagType, "temgap");
  assert.equal(r.rfidUnit, "lốc");
  assert.equal(r.tagSource, "Circa · Global");
  assert.equal(r.localTag, null);

  const c = C.parseTagConfigs(CLIENT, false)[0];
  r = L.LookupResult(T0);
  assert.equal(R.applyTag(r, c, 1), true);
  assert.equal(r.status, L.TEM_THUONG);
  assert.equal(r.tagSource, "Circa · Client 1");
  assert.equal(r.rfidUnit, "hộp");
  assert.equal(r.localTag, null);

  r = L.LookupResult(T0);
  assert.equal(R.applyTag(r, c, 7), true);
  assert.equal(r.tagSource, "Circa · Client 7");

  // A tag type Circa may add later.
  const other = C.TagConfig();
  other.typeTag = "temkhac";
  r = L.LookupResult(T0);
  assert.equal(R.applyTag(r, other, 1), true);
  assert.equal(r.status, L.OTHER_TAG);
  assert.equal(r.rfidUnit, null);

  // Nothing configured on Circa: nothing changes.
  r = L.LookupResult(T0);
  assert.equal(R.applyTag(r, C.TagConfig(), 1), false);
  assert.equal(R.applyTag(r, null, 1), false);
  assert.equal(R.applyTag(r, undefined, 1), false);
  assert.equal(r.tagType, null);
  assert.equal(r.tagSource, null);
  assert.equal(r.status, 0);
});

// ------------------------------------------------------------------ resolve

test("resolve: an empty scan is an error, no call", async () => {
  const { srv, resolver } = setup();
  const r = await resolver.resolve(" \u200b ");
  assert.equal(r.status, L.ERROR);
  assert.equal(r.error, "Mã quét rỗng");
  assert.equal(r.input, "");
  assert.equal(r.time, T0);
  assert.equal(r.storeLabel, "POS0012 · CIRCA LUMINA");
  assert.equal(srv.calls.length, 0);
  assert.equal((await resolver.resolve(null)).status, L.ERROR);
});

test("resolve: a typed product id reads the tag configuration, both scopes asked at once", async () => {
  const { srv, resolver, clock } = setup();
  const r = await resolver.resolve("1467");
  assert.equal(r.byProductId, true);
  assert.equal(r.source, "Product ID");
  assert.equal(r.productId, 1467);
  assert.equal(r.code, null);
  assert.equal(r.status, L.TEM_THUONG);
  assert.equal(r.tagType, "temthuong");
  assert.equal(r.rfidUnit, "hộp");
  assert.equal(r.tagSource, "Circa · Client 1");
  assert.equal(r.productName, null);
  assert.equal(r.warning, null);
  assert.equal(r.storeLabel, "POS0012 · CIRCA LUMINA");
  assert.equal(L.hasProduct(r), true);
  assert.equal(srv.count("qr"), 0);
  assert.equal(srv.count("clientTag"), 1);
  assert.equal(srv.count("globalTag"), 1);
  const call = srv.calls.find((c) => c.kind === "clientTag");
  assert.equal(call.init.body, '{"product_ids":[1467]}');
  assert.equal(call.init.headers.Authorization, "Bearer " + CK);
  assert.equal(r.elapsedMs, 0);
  assert.equal(clock.t, T0);
});

test("resolve: p= in a link is a product id", async () => {
  const { srv, resolver } = setup();
  const r = await resolver.resolve("thuocsi.vn/qr/1787548411337B731?p=1101363");
  assert.equal(r.byProductId, true);
  assert.equal(r.productId, 1101363);
  assert.equal(r.code, null);
  assert.equal(r.parentSelf, false);
  assert.equal(srv.count("qr"), 0);
  assert.equal(r.status, L.TEM_THUONG);
});

test("resolve: QR code -> Circa QR lookup -> the chain's configuration", async () => {
  const { srv, resolver, settings } = setup();
  settings.saveStore("s-1", "POS0012", "CIRCA LUMINA", 3);
  const r = await resolver.resolve(CODE_URL);
  assert.equal(srv.count("qr"), 1);
  const q = srv.calls.find((c) => c.kind === "qr");
  assert.equal(q.url, CIRCA + "/v1/pos/s-1/qr/" + CODE);
  assert.equal(q.init.headers["X-Client-Id"], "3");
  assert.equal(r.code, CODE);
  assert.equal(r.input, CODE_URL);
  assert.equal(r.byProductId, false);
  assert.equal(r.productId, 1467);
  assert.equal(r.sku, "CIRCA.MEK-VIT-001");
  assert.equal(r.lot, "25055KN");
  assert.equal(r.expiry, "23-08-2027");
  assert.equal(r.qrUnit, "túi");
  assert.deepEqual(r.images, ["https://cdn-gcs.thuocsi.vn/thuocsi-live/images/a"]);
  assert.equal(r.productName, "Vita c glucose mekophar (lốc/46 túi/24 viên)");
  assert.equal(r.source, "Circa · đã lưu cache");
  assert.equal(r.status, L.TEM_THUONG);
  assert.equal(r.tagSource, "Circa · Client 3");
  assert.equal(r.parentQr, null);
  assert.equal(r.parentSelf, false);
  assert.equal(R.wantsParent(r, false), true);
});

test("resolve: Global answers when the chain has none; Client and Global are asked in parallel", async () => {
  const events = [];
  const slow = (kind, body) => async (c) => {
    events.push("start:" + kind);
    await new Promise((r) => setTimeout(r, 5));
    events.push("end:" + kind);
    return ok(body(c));
  };
  const { resolver, srv } = setup(FULL, {
    clientTag: slow("client", (c) => tagList(tagPid(c), null, null, "CUSTOMER")),
    globalTag: slow("global", (c) => tagList(tagPid(c), "temgap", "lốc", "GLOBAL")),
  });
  const r = await resolver.resolve(CODE);
  assert.equal(r.status, L.TEM_GAP);
  assert.equal(r.rfidUnit, "lốc");
  assert.equal(r.tagSource, "Circa · Global");
  assert.equal(r.warning, null);
  const firstEnd = Math.min(events.indexOf("end:client"), events.indexOf("end:global"));
  assert.ok(events.indexOf("start:client") < firstEnd, events.join(","));
  assert.ok(events.indexOf("start:global") < firstEnd, events.join(","));
  assert.equal(srv.count("clientTag"), 1);
  assert.equal(srv.count("globalTag"), 1);

  // Product unknown to the chain list (NOT_FOUND): Global still answers.
  srv.handlers.clientTag = () => ok(NOT_FOUND_LIST);
  const r2 = await resolver.resolve("2009922");
  assert.equal(r2.status, L.TEM_GAP);
  assert.equal(r2.tagSource, "Circa · Global");
});

test("resolve: the chain list answering with the inherited Global configuration is labelled Global", async () => {
  const { resolver } = setup(FULL, {
    clientTag: (c) => ok(tagList(tagPid(c), "temgap", "lốc", "GLOBAL")),
    globalTag: (c) => ok(tagList(tagPid(c), "temthuong", "hộp", "GLOBAL")),
  });
  const r = await resolver.resolve("1467");
  assert.equal(r.status, L.TEM_GAP); // the chain's answer wins over the Global list
  assert.equal(r.tagSource, "Circa · Global");
});

test("resolve: Circa answered without a tag type -> UNCONFIGURED, cached like an answer", async () => {
  const { resolver, srv, clock } = setup(FULL, {
    clientTag: (c) => ok(tagList(tagPid(c), null, null, "CUSTOMER")),
    globalTag: () => ok(NOT_FOUND_LIST),
  });
  const r = await resolver.resolve(CODE);
  assert.equal(r.status, L.UNCONFIGURED);
  assert.equal(r.warning, "Product 1467 chưa cấu hình tem trên Circa.");
  assert.equal(r.tagType, null);
  assert.equal(r.tagSource, null);
  assert.equal(r.productId, 1467);
  assert.equal(r.productName, "Vita c glucose mekophar (lốc/46 túi/24 viên)");
  assert.equal(r.sku, "CIRCA.MEK-VIT-001");
  assert.equal(L.hasProduct(r), true);
  clock.t += 1000;
  srv.reset();
  const again = await resolver.resolve("1467");
  assert.equal(again.status, L.UNCONFIGURED);
  assert.equal(again.warning, "Product 1467 chưa cấu hình tem trên Circa.");
  assert.equal(srv.calls.length, 0);
});

test("resolve: a network error on the tag call -> TAG_UNKNOWN with the reason; a product without an older answer is still asked", async () => {
  const { resolver, srv, clock } = setup(FULL, { clientTag: offline, globalTag: offline });
  const r = await resolver.resolve(CODE);
  assert.equal(r.status, L.TAG_UNKNOWN);
  assert.equal(r.tagType, null);
  assert.equal(r.warning, "Chưa lấy được loại tem từ Circa, quét lại. "
    + "Không kết nối được tới api.v2.circa.vn. Mạng Wi-Fi có thể đang chặn, thử Wi-Fi khác hoặc 4G.");
  // The product stays identified, so stock can still be fetched.
  assert.equal(r.productId, 1467);
  assert.equal(r.code, CODE);
  assert.equal(r.sku, "CIRCA.MEK-VIT-001");
  assert.equal(r.lot, "25055KN");
  assert.equal(r.expiry, "23-08-2027");
  assert.equal(r.qrUnit, "túi");
  assert.equal(r.images.length, 1);
  assert.equal(r.productName, "Vita c glucose mekophar (lốc/46 túi/24 viên)");
  assert.equal(r.source, "Circa · đã lưu cache");
  assert.equal(L.hasProduct(r), true);
  assert.equal(L.isTag(r), false);

  // Within TAG_DOWN_MS the same product (no older answer) is asked again: scanning again helps.
  srv.reset();
  clock.t += 1000;
  const again = await resolver.resolve("1467");
  assert.equal(srv.count("clientTag"), 1);
  assert.equal(again.status, L.TAG_UNKNOWN);
  assert.equal(again.warning, r.warning);

  // A blip on product A does not block product B: asked, and it answers.
  srv.handlers.clientTag = defaults().clientTag;
  srv.handlers.globalTag = defaults().globalTag;
  clock.t += 1000;
  const b = await resolver.resolve("2009922");
  assert.equal(srv.count("clientTag"), 2);
  assert.equal(b.status, L.TEM_THUONG);
  assert.equal(b.warning, null);
  const a = await resolver.resolve("1467");
  assert.equal(srv.count("clientTag"), 3);
  assert.equal(a.status, L.TEM_THUONG);
});

test("resolve: within TAG_DOWN_MS a product with an older answer uses it without a call; Circa answering ends the window", async () => {
  const { resolver, srv, clock } = setup();
  assert.equal((await resolver.resolve("1467")).status, L.TEM_THUONG);
  clock.t += R.TAG_TTL_MS; // the answer is now old
  srv.handlers.clientTag = offline;
  srv.handlers.globalTag = offline;
  let r = await resolver.resolve("1467");
  assert.equal(r.status, L.TEM_THUONG); // the older answer, no warning
  assert.equal(r.warning, null);
  srv.reset();
  clock.t += R.TAG_DOWN_MS - 1;
  r = await resolver.resolve("1467");
  assert.equal(srv.calls.length, 0);
  assert.equal(r.status, L.TEM_THUONG);
  clock.t += 1;
  await resolver.resolve("1467");
  assert.equal(srv.count("clientTag"), 1); // window over: asked again

  // Down again; another product answers, which ends the window at once.
  srv.reset();
  clock.t += 1000;
  await resolver.resolve("1467");
  assert.equal(srv.count("clientTag"), 0);
  srv.handlers.clientTag = defaults().clientTag;
  srv.handlers.globalTag = defaults().globalTag;
  assert.equal((await resolver.resolve("2009922")).status, L.TEM_THUONG);
  assert.equal(srv.count("clientTag"), 1);
  assert.equal((await resolver.resolve("1467")).status, L.TEM_THUONG);
  assert.equal(srv.count("clientTag"), 2);
});

test("resolve: HTTP 5xx on a tag call -> TAG_UNKNOWN with Circa's message, nothing cached", async () => {
  const { resolver, srv, clock } = setup(FULL, { clientTag: () => status(500, ERR_500) });
  const r = await resolver.resolve("1467");
  assert.equal(r.status, L.TAG_UNKNOWN);
  assert.equal(r.warning, "Chưa lấy được loại tem từ Circa, quét lại. Circa lỗi HTTP 500: boom");
  srv.reset();
  clock.t += 1000;
  assert.equal((await resolver.resolve("1467")).status, L.TAG_UNKNOWN);
  assert.equal(srv.count("clientTag"), 1);

  // Global failing while the chain has nothing: same.
  const g = setup(FULL, {
    clientTag: (c) => ok(tagList(tagPid(c), null, null, "CUSTOMER")),
    globalTag: () => status(503, "<html>down</html>"),
  });
  const r2 = await g.resolver.resolve("1467");
  assert.equal(r2.status, L.TAG_UNKNOWN);
  assert.equal(r2.warning, "Chưa lấy được loại tem từ Circa, quét lại. Circa lỗi HTTP 503");
  g.srv.reset();
  g.clock.t += 1000;
  g.srv.handlers.globalTag = defaults().globalTag;
  const back = await g.resolver.resolve("1467");
  assert.equal(g.srv.count("globalTag"), 1);
  assert.equal(back.status, L.TEM_GAP);
});

test("resolve: a key refused on tag configurations (403 / 401) -> TAG_UNKNOWN naming the HTTP code; not asked again while denied", async () => {
  const { resolver, srv, clock } = setup(FULL, {
    clientTag: () => status(403, '{"success":false,"errors":[{"code":"PERMISSION_DENIED"}]}'),
    globalTag: () => status(403, '{"success":false,"errors":[{"code":"PERMISSION_DENIED"}]}'),
  });
  const r = await resolver.resolve(CODE);
  assert.equal(r.status, L.TAG_UNKNOWN);
  assert.equal(r.warning, "Chưa lấy được loại tem từ Circa, quét lại. "
    + "Khóa API Circa không đọc được cấu hình tem RFID (HTTP 403).");
  assert.equal(r.productName, "Vita c glucose mekophar (lốc/46 túi/24 viên)");
  // circa.js tries a 403 once more as "admin".
  assert.equal(srv.count("clientTag"), 2);

  srv.reset();
  clock.t += R.TAG_TTL_MS + R.TAG_DOWN_MS;
  const again = await resolver.resolve("1467");
  assert.equal(again.status, L.TAG_UNKNOWN);
  assert.equal(again.warning, r.warning);
  assert.equal(srv.count("clientTag") + srv.count("globalTag"), 0);

  // A new key (clearStockCache) asks again.
  srv.handlers.clientTag = defaults().clientTag;
  resolver.clearStockCache();
  assert.equal((await resolver.resolve("1467")).status, L.TEM_THUONG);

  const u = setup(FULL, { clientTag: () => status(401, '{"success":false,"errors":[{"code":"invalid_token"}]}') });
  const r401 = await u.resolver.resolve("1467");
  assert.equal(r401.status, L.TAG_UNKNOWN);
  assert.equal(r401.warning, "Chưa lấy được loại tem từ Circa, quét lại. "
    + "Khóa API Circa không đọc được cấu hình tem RFID (HTTP 401).");
});

const PREFIX = "Chưa lấy được loại tem từ Circa, quét lại. ";
const CLIENT_NONE = (c) => ok(tagList(tagPid(c), null, null, "CUSTOMER"));

/** Global failures that are not network / 5xx: the answer is unknown, never "unconfigured". */
const GLOBAL_FAILURES = [
  { name: "HTTP 429", h: () => status(429, ""), reason: "Circa đang giới hạn số lần gọi. Đợi vài giây rồi quét lại." },
  { name: "HTTP 400", h: () => status(400, '{"success":false,"errors":[{"code":"BAD_REQUEST","message":"product_ids sai"}]}'),
    reason: "Circa lỗi HTTP 400: product_ids sai" },
  { name: "HTML with HTTP 200", h: () => status(200, "<html>captive portal</html>"), reason: "Circa lỗi HTTP 200" },
  { name: "success:false with HTTP 200", h: () => status(200, '{"success":false,"errors":[{"code":"X","message":"tạm lỗi"}]}'),
    reason: "Circa lỗi HTTP 200: tạm lỗi" },
  { name: "success:true without data", h: () => status(200, '{"success":true}'), reason: "Phản hồi Circa không hợp lệ: No value for data" },
  { name: "HTTP 404 whose body says NOT_FOUND", h: () => status(404, '{"success":false,"errors":[{"code":"NOT_FOUND","message":"no route"}]}'),
    reason: "Circa lỗi HTTP 404: no route" },
  { name: "HTTP 403", h: () => status(403, ""), reason: "Khóa API Circa không đọc được cấu hình tem RFID Global (HTTP 403).", denied: true },
  { name: "HTTP 401", h: () => status(401, ""), reason: "Khóa API Circa không đọc được cấu hình tem RFID Global (HTTP 401).", denied: true },
];

for (const f of GLOBAL_FAILURES) {
  test("resolve: the chain has no tag type and Global fails (" + f.name + ") -> TAG_UNKNOWN, nothing cached", async () => {
    const { resolver, srv, clock } = setup(FULL, { clientTag: CLIENT_NONE, globalTag: f.h });
    const r = await resolver.resolve(CODE);
    assert.equal(r.status, L.TAG_UNKNOWN, f.name);
    assert.equal(r.warning, PREFIX + f.reason);
    assert.equal(r.tagType, null);
    assert.equal(r.productId, 1467);
    assert.equal(L.hasProduct(r), true);

    // Nothing was cached as an answer: the next scan asks again at once.
    srv.reset();
    clock.t += 1000;
    const again = await resolver.resolve("1467");
    assert.equal(srv.count("clientTag"), 1);
    assert.equal(again.status, L.TAG_UNKNOWN);
    if (f.denied) {
      // Refused: Global is not asked again until the key changes, and the answer stays unknown.
      assert.equal(srv.count("globalTag"), 0);
      assert.equal(again.warning, PREFIX + f.reason);
    } else {
      assert.ok(srv.count("globalTag") >= 1);
      srv.handlers.globalTag = (c) => ok(tagList(tagPid(c), "temgap", "lốc", "GLOBAL"));
      const fixed = await resolver.resolve("1467");
      assert.equal(fixed.status, L.TEM_GAP);
    }
  });

  test("forced refresh: the chain has no tag type and Global fails (" + f.name + ") -> never turned into UNCONFIGURED", async () => {
    const { resolver, srv, settings } = setup(FULL, { clientTag: CLIENT_NONE, globalTag: f.h });
    const r = await resolver.resolve("1467");
    assert.equal(r.status, L.TAG_UNKNOWN);
    srv.reset();
    const x = await resolver.fetchExtra(1467, true);
    assert.ok(srv.count("globalTag") >= 1); // a forced refresh asks Global even when refused before
    assert.equal(x.tag, null);
    assert.equal(R.applyExtra(r, x, settings), false);
    assert.equal(r.status, L.TAG_UNKNOWN);
    assert.equal(r.warning, PREFIX + f.reason);

    // A product shown with the chain's tag type, then the chain drops it while Global fails:
    // the card keeps what Circa last said instead of claiming "not configured".
    const t = setup(FULL, { globalTag: f.h });
    const tagged = await t.resolver.resolve("1467");
    assert.equal(tagged.status, L.TEM_THUONG);
    t.srv.handlers.clientTag = CLIENT_NONE;
    const y = await t.resolver.fetchExtra(1467, true);
    R.applyExtra(tagged, y, t.settings);
    assert.equal(tagged.status, L.TEM_THUONG);
    assert.equal(tagged.tagType, "temthuong");
  });
}

test("resolve: Global refused once is skipped for the session; products the chain has no tag type for stay TAG_UNKNOWN", async () => {
  const { resolver, srv, clock } = setup(FULL, {
    clientTag: (c) => ok(tagPid(c) === 2009922 ? CLIENT : tagList(tagPid(c), null, null, "CUSTOMER")),
    globalTag: () => status(403, ""),
  });
  const denied = PREFIX + "Khóa API Circa không đọc được cấu hình tem RFID Global (HTTP 403).";
  assert.equal((await resolver.resolve("1467")).warning, denied);
  srv.reset();
  clock.t += R.TAG_TTL_MS;
  const other = await resolver.resolve("1468");
  assert.equal(other.status, L.TAG_UNKNOWN);
  assert.equal(other.warning, denied);
  assert.equal(srv.count("clientTag"), 1);
  assert.equal(srv.count("globalTag"), 0); // skipped: refused before
  // The chain's own tag type still shows without Global.
  const own = await resolver.resolve("2009922");
  assert.equal(own.status, L.TEM_THUONG);
  assert.equal(own.tagSource, "Circa · Client 1");
  // Nothing was cached for 1468: asked again on the next scan.
  await resolver.resolve("1468");
  assert.equal(srv.count("clientTag"), 3);

  // A forced refresh asks Global again; if it now answers, Global is read again on scans too.
  srv.handlers.globalTag = (c) => ok(tagList(tagPid(c), null, null, "GLOBAL"));
  const x = await resolver.fetchExtra(1468, true);
  assert.equal(x.tag.typeTag, null);
  assert.equal(x.tag.productId, 1468);
  srv.reset();
  const next = await resolver.resolve("1469");
  assert.equal(srv.count("globalTag"), 1);
  assert.equal(next.status, L.UNCONFIGURED);
});

test("forced refresh: unknown at scan time, then both scopes answer without a tag type -> UNCONFIGURED", async () => {
  const { resolver, srv, settings } = setup(FULL, { clientTag: CLIENT_NONE, globalTag: () => status(429, "") });
  const r = await resolver.resolve("1467");
  assert.equal(r.status, L.TAG_UNKNOWN);
  srv.handlers.globalTag = () => ok(NOT_FOUND_LIST);
  const x = await resolver.fetchExtra(1467, true);
  assert.equal(R.applyExtra(r, x, settings), true);
  assert.equal(r.status, L.UNCONFIGURED);
  assert.equal(r.warning, "Product 1467 chưa cấu hình tem trên Circa.");
});

test("resolve: an expired configuration is still used when Circa fails", async () => {
  const { resolver, srv, clock } = setup();
  assert.equal((await resolver.resolve("1467")).status, L.TEM_THUONG);
  srv.handlers.clientTag = () => status(500, ERR_500);
  clock.t += R.TAG_TTL_MS;
  const r = await resolver.resolve("1467");
  assert.equal(r.status, L.TEM_THUONG);
  assert.equal(r.warning, null);
});

test("resolve: the tag configuration is cached TAG_TTL_MS per client and product", async () => {
  const { resolver, srv, clock, settings } = setup();
  await resolver.resolve("1467");
  assert.equal(srv.count("clientTag"), 1);
  clock.t += R.TAG_TTL_MS - 1;
  await resolver.resolve("1467");
  assert.equal(srv.count("clientTag"), 1);
  clock.t += 1;
  await resolver.resolve("1467");
  assert.equal(srv.count("clientTag"), 2);
  // Another product, another client: asked again.
  await resolver.resolve("1468");
  assert.equal(srv.count("clientTag"), 3);
  settings.saveStore("s-1", "POS0012", "CIRCA LUMINA", 2);
  const r = await resolver.resolve("1468");
  assert.equal(srv.count("clientTag"), 4);
  assert.equal(r.tagSource, "Circa · Client 2");
});

test("resolve: a code scanned before in this session skips the QR call", async () => {
  const { resolver, srv } = setup();
  const first = await resolver.resolve(CODE_URL);
  const second = await resolver.resolve(CODE);
  assert.equal(srv.count("qr"), 1);
  assert.equal(second.source, "Circa · mã đã quét trong phiên");
  for (const f of ["productId", "sku", "lot", "expiry", "qrUnit", "productName", "status", "tagSource", "code"]) {
    assert.deepEqual(second[f], first[f], f);
  }
  assert.deepEqual(second.images, first.images);
  assert.notEqual(second.images, first.images); // each result has its own list
  resolver.clearStockCache();
  await resolver.resolve(CODE);
  assert.equal(srv.count("qr"), 2);
});

test("resolve: the QR session cache keeps the last QR_CACHE_SIZE codes", async () => {
  const { resolver, srv } = setup();
  for (let i = 0; i <= R.QR_CACHE_SIZE; i++) await resolver.resolve("17573904" + String(i).padStart(5, "0") + "MC0");
  assert.equal(srv.count("qr"), R.QR_CACHE_SIZE + 1);
  await resolver.resolve("17573904" + "00001" + "MC0");
  assert.equal(srv.count("qr"), R.QR_CACHE_SIZE + 1);
  await resolver.resolve("17573904" + "00000" + "MC0"); // the oldest was dropped
  assert.equal(srv.count("qr"), R.QR_CACHE_SIZE + 2);
});

test("resolve: a thuocsi.vn link is its own parent QR", async () => {
  const { resolver } = setup();
  const r = await resolver.resolve("https://thuocsi.vn/qr/1787548411337B731");
  assert.equal(r.code, "1787548411337B731");
  assert.equal(r.parentQr, "1787548411337B731");
  assert.equal(r.parentSelf, true);
  assert.equal(R.wantsParent(r, false), false);
  assert.equal(R.wantsParent(r, true), false);
});

test("resolve: the QR lookup failing gives Circa's message and the TÌM ID hint", async () => {
  const { resolver, srv } = setup(FULL, { qr: () => status(500, ERR_500) });
  const r = await resolver.resolve(CODE);
  assert.equal(r.status, L.ERROR);
  assert.equal(r.error, "Circa không tra được mã này (mã chưa có trên Circa, hoặc hệ thống Circa đang lỗi). "
    + "Hoặc bấm TÌM ID để nhập product ID.");
  assert.equal(r.source, "Circa");
  assert.equal(r.code, CODE);
  assert.equal(r.productId, -1);
  assert.equal(L.hasProduct(r), false);
  assert.equal(srv.count("clientTag"), 0);
  // A code no service resolved is most likely a misread: no parent lookup unless forced.
  assert.equal(R.wantsParent(r, false), false);
  assert.equal(R.wantsParent(r, true), true);

  srv.handlers.qr = offline;
  const n = await resolver.resolve(CODE);
  assert.equal(n.error, "Không kết nối được tới api.v2.circa.vn. Mạng Wi-Fi có thể đang chặn, thử Wi-Fi khác hoặc 4G. "
    + "Hoặc bấm TÌM ID để nhập product ID.");
  // A failed lookup is not remembered.
  srv.handlers.qr = defaults().qr;
  assert.equal((await resolver.resolve(CODE)).productId, 1467);
});

test("resolve: no Circa key", async () => {
  const { resolver, srv } = setup({ nwKey: NK, storeId: "s-1", storeName: "A" });
  const r = await resolver.resolve(CODE);
  assert.equal(r.status, L.ERROR);
  assert.equal(r.error, "Mã QR chưa có trong cache và chưa có khóa API Circa. "
    + "Quét QR cài đặt hoặc mở link cài đặt do quản lý gửi, hoặc bấm TÌM ID để nhập product ID.");
  assert.equal(srv.calls.length, 0);

  // A typed product id: the product is known, the tag type is not.
  const p = await resolver.resolve("1467");
  assert.equal(p.status, L.TAG_UNKNOWN);
  assert.equal(p.productId, 1467);
  assert.equal(p.warning, "Chưa lấy được loại tem từ Circa, quét lại. "
    + "Chưa có khóa API Circa (mở link cài đặt do quản lý gửi)");
  assert.equal(srv.calls.length, 0);
});

test("resolve: no store chosen", async () => {
  const { resolver, srv } = setup({ circaKey: CK });
  const r = await resolver.resolve(CODE);
  assert.equal(r.status, L.ERROR);
  assert.equal(r.error, "Chưa chọn kho Circa. Bấm dòng \"Kho\" ở đầu màn hình để chọn, hoặc bấm TÌM ID để nhập product ID.");
  assert.equal(srv.calls.length, 0);
  assert.equal(r.storeLabel, "");
  // The tag configuration does not need a store.
  const p = await resolver.resolve("1467");
  assert.equal(p.status, L.TEM_THUONG);
  const call = srv.calls.find((c) => c.kind === "clientTag");
  assert.equal("X-Store-Id" in call.init.headers, false);
});

test("resolve: a settings QR is applied and the caches are cleared", async () => {
  const { resolver, srv, settings } = setup();
  await resolver.resolve(CODE);
  assert.equal(srv.count("qr"), 1);
  assert.equal(srv.count("clientTag"), 1);
  const r = await resolver.resolve("RFIDCFG:" + JSON.stringify({ circaKey: "ck_u_other.secret", storeId: "s-2", storeName: "B" }));
  assert.equal(r.status, L.CONFIG);
  assert.equal(r.source, "QR cài đặt: đã áp dụng 2 mục");
  assert.equal(r.input, "RFIDCFG");
  assert.equal(r.storeLabel, "POS0012 · CIRCA LUMINA"); // the store when it was scanned
  assert.equal(L.hasProduct(r), false);
  assert.equal(R.wantsParent(r, true), false);
  assert.equal(settings.circaKey(), "ck_u_other.secret");
  assert.equal(settings.storeId(), "s-2");
  // QR and tag caches were dropped: asked again with the new key and store.
  await resolver.resolve(CODE);
  assert.equal(srv.count("qr"), 2);
  assert.equal(srv.count("clientTag"), 2);
  const last = srv.calls.filter((c) => c.kind === "qr")[1];
  assert.equal(last.url, CIRCA + "/v1/pos/s-2/qr/" + CODE);
  assert.equal(last.init.headers.Authorization, "Bearer ck_u_other.secret");
});

test("resolve: a bad settings QR is an error and changes nothing", async () => {
  const { resolver, settings } = setup();
  const r = await resolver.resolve("rfidcfg:" + JSON.stringify({ circaKey: "ck_u_x.y", nwWarehouseId: "abc" }));
  assert.equal(r.status, L.ERROR);
  assert.equal(r.error, "QR cài đặt không hợp lệ: nwWarehouseId phải là UUID");
  assert.equal(r.input, "RFIDCFG");
  assert.equal(settings.circaKey(), CK);
  const j = await resolver.resolve("RFIDCFG:{oops");
  assert.equal(j.error, "QR cài đặt không hợp lệ: nội dung không phải JSON hợp lệ");
});

test("resolve never rejects: an unexpected failure comes back as an error result", async () => {
  const { settings } = setup();
  const broken = Object.create(settings);
  broken.storeLabel = () => {
    throw new Error("boom");
  };
  const resolver = R.createResolver(broken, { fetch: offline, now: () => T0 });
  const r = await resolver.resolve("1467");
  assert.equal(r.status, L.ERROR);
  assert.equal(r.error, "Lỗi xử lý: Error: boom");
  assert.equal(r.input, "1467");
});

test("resolve: a Circa QR error without a full stop gets one before the TÌM ID hint", async () => {
  const { resolver, srv } = setup(FULL, {
    qr: () => status(404, '{"success":false,"errors":[{"code":"NOT_FOUND","message":"Không tìm thấy mã QR 1757390400000MC011  "}]}'),
  });
  let r = await resolver.resolve(CODE);
  assert.equal(r.error, "Circa lỗi HTTP 404: Không tìm thấy mã QR 1757390400000MC011. Hoặc bấm TÌM ID để nhập product ID.");
  // Already ending a sentence: left as it is.
  srv.handlers.qr = () => status(429, "");
  r = await resolver.resolve(CODE);
  assert.equal(r.error, "Circa đang giới hạn số lần gọi. Đợi vài giây rồi quét lại. Hoặc bấm TÌM ID để nhập product ID.");
  srv.handlers.qr = () => status(404, '{"success":false,"errors":[{"code":"X","message":"Mã lạ?"}]}');
  r = await resolver.resolve(CODE);
  assert.equal(r.error, "Circa lỗi HTTP 404: Mã lạ? Hoặc bấm TÌM ID để nhập product ID.");
});

// ------------------------------------------------------------------ setup link scanned as a code

const LINK_KEY = "ck_u_linkid.SECRETLINKVALUE";
const LINK_NW_KEY = "nwc_pk_linkid:nwc_sk_SECRETNWVALUE";
const PAGE = "https://example.github.io/rfid/";
const LINK_CONFIG = { circaKey: LINK_KEY, nwKey: LINK_NW_KEY, storeId: "s-2", storeCode: "POS0068", storeName: "CIRCA FLORITA", clientId: 2 };

/** No part of a key, nor the encoded payload, anywhere on the result. */
function assertNoSecret(r, extra) {
  const text = JSON.stringify(r);
  for (const s of ["SECRET", "linkid", "nwc_", "ck_u_"].concat(extra || [])) assert.ok(!text.includes(s), s + " in " + text);
}

test("isSetupCode: settings QRs and setup links, readable or not", () => {
  const link = buildSetupLink(PAGE, LINK_CONFIG);
  const yes = [
    "RFIDCFG:{}", "rfidcfg:" + JSON.stringify({ circaKey: "x" }), link, link + "&x=1", "]Q1" + link, "  " + link + "\n",
    PAGE + "#x=1&k=abc", PAGE + "#k=", PAGE + "#k=!!!", "#k=abc",
  ];
  for (const s of yes) assert.equal(R.isSetupCode(s), true, s);
  const no = [
    null, undefined, "", "   ", "1467", CODE, CODE_URL, "https://thuocsi.vn/qr/1787548411337B731?p=1101363",
    PAGE, PAGE + "#x=1", PAGE + "?k=abc", "k=abc", PAGE + "#kk=1", PAGE + "#K=abc",
  ];
  for (const s of no) assert.equal(R.isSetupCode(s), false, String(s));
});

test("resolve: a scanned setup link is applied like a settings QR; nothing of the keys stays on the result", async () => {
  const { resolver, srv, settings } = setup();
  await resolver.resolve(CODE);
  assert.equal(srv.count("qr"), 1);
  const link = buildSetupLink(PAGE, LINK_CONFIG);
  const before = srv.calls.length;
  const r = await resolver.resolve(link);
  assert.equal(r.status, L.CONFIG);
  assert.equal(r.input, "Link cài đặt");
  assert.equal(r.source, "Link cài đặt: đã áp dụng 3 mục");
  assert.equal(r.code, null);
  assert.equal(r.error, null);
  assert.equal(r.warning, null);
  assert.equal(r.productId, -1);
  assert.equal(r.storeLabel, "POS0012 · CIRCA LUMINA");
  assert.equal(L.hasProduct(r), false);
  assert.equal(R.wantsParent(r, true), false);
  assertNoSecret(r, [link.slice(link.indexOf("#k=") + 3, link.indexOf("#k=") + 20)]);
  assert.equal(srv.calls.length, before); // applying makes no call
  assert.equal(settings.circaKey(), LINK_KEY);
  assert.equal(settings.nwKey(), LINK_NW_KEY);
  assert.equal(settings.storeId(), "s-2");
  assert.equal(settings.circaClientId(), 2);
  // Caches were cleared: the next scan asks again, with the new key and store.
  await resolver.resolve(CODE);
  assert.equal(srv.count("qr"), 2);
  const last = srv.calls.filter((c) => c.kind === "qr")[1];
  assert.equal(last.url, CIRCA + "/v1/pos/s-2/qr/" + CODE);
  assert.equal(last.init.headers.Authorization, "Bearer " + LINK_KEY);
});

test("resolve: an unreadable or invalid setup link is an error that changes nothing and shows no key", async () => {
  const { resolver, settings, srv } = setup();
  const link = buildSetupLink(PAGE, LINK_CONFIG);
  const cut = link.slice(0, link.length - 9); // cut short by a messenger
  for (const bad of [cut, PAGE + "#k=", PAGE + "#x=1&k=!!!"]) {
    const r = await resolver.resolve(bad);
    assert.equal(r.status, L.ERROR, bad);
    assert.equal(r.error, "Link cài đặt không hợp lệ. Xin quản lý gửi lại link.");
    assert.equal(r.input, "Link cài đặt");
    assert.equal(r.code, null);
    assertNoSecret(r, [cut.slice(cut.indexOf("#k=") + 3, cut.indexOf("#k=") + 20)]);
  }
  const wrong = buildSetupLink(PAGE, { circaKey: LINK_KEY, nwWarehouseId: "kho-" + LINK_KEY });
  const r = await resolver.resolve(wrong);
  assert.equal(r.status, L.ERROR);
  assert.equal(r.error, "Link cài đặt không hợp lệ: nwWarehouseId phải là UUID");
  assertNoSecret(r);
  assert.equal(settings.circaKey(), CK);
  assert.equal(settings.storeId(), "s-1");
  assert.equal(srv.calls.length, 0);
});

test("resolve: a settings QR never shows its keys either, even when settings throw something unexpected", async () => {
  const { resolver } = setup();
  const qrs = [
    "RFIDCFG:" + JSON.stringify({ circaKey: LINK_KEY, nwWarehouseId: LINK_KEY }),
    'RFIDCFG:{"circaKey":"' + LINK_KEY + '"',
    "RFIDCFG:" + LINK_KEY,
  ];
  for (const q of qrs) {
    const r = await resolver.resolve(q);
    assert.equal(r.status, L.ERROR);
    assert.equal(r.input, "RFIDCFG");
    assert.ok(r.error.startsWith("QR cài đặt không hợp lệ: "), r.error);
    assertNoSecret(r);
  }

  // A settings object whose applyConfig fails with the payload in its message.
  const base = makeSettings(FULL);
  const leaky = Object.create(base);
  leaky.applyConfig = (text) => {
    throw new Error("cannot apply " + text);
  };
  const lr = R.createResolver(leaky, { fetch: offline, now: () => T0 });
  const a = await lr.resolve("RFIDCFG:" + JSON.stringify({ circaKey: LINK_KEY }));
  assert.equal(a.error, "QR cài đặt không hợp lệ");
  assertNoSecret(a);
  const b = await lr.resolve(buildSetupLink(PAGE, LINK_CONFIG));
  assert.equal(b.error, "Link cài đặt không hợp lệ. Xin quản lý gửi lại link.");
  assertNoSecret(b);
});

test("resolve never rejects on a setup code either, and keeps the payload out of the result", async () => {
  const base = makeSettings(FULL);
  const broken = Object.create(base);
  broken.storeLabel = () => {
    throw new Error("boom");
  };
  const resolver = R.createResolver(broken, { fetch: offline, now: () => T0 });
  const link = await resolver.resolve(buildSetupLink(PAGE, LINK_CONFIG));
  assert.equal(link.status, L.ERROR);
  assert.equal(link.input, "Link cài đặt");
  assert.equal(link.error, "Lỗi xử lý: Error");
  assertNoSecret(link);
  const qr = await resolver.resolve("RFIDCFG:" + JSON.stringify({ circaKey: LINK_KEY }));
  assert.equal(qr.input, "RFIDCFG");
  assert.equal(qr.error, "Lỗi xử lý: Error");
  assertNoSecret(qr);
});

test("now defaults to Date.now", async () => {
  const settings = makeSettings({});
  const resolver = R.createResolver(settings, { fetch: offline });
  const before = Date.now();
  const r = await resolver.resolve("");
  assert.ok(r.time >= before && r.time <= Date.now());
});

// ------------------------------------------------------------------ fetchExtra

test("fetchExtra: no key, no store", async () => {
  const none = setup({});
  let x = await none.resolver.fetchExtra(1467, false);
  assert.deepEqual(x, { stock: null, detail: null, error: "Chưa có khóa API Circa (mở link cài đặt do quản lý gửi)", tag: null });
  assert.equal(none.srv.calls.length, 0);

  const noStore = setup({ circaKey: CK });
  x = await noStore.resolver.fetchExtra(1467, false);
  assert.deepEqual(x, { stock: null, detail: null, error: "Chưa chọn kho", tag: null });
  assert.equal(noStore.srv.calls.length, 0);
  // LÀM MỚI re-reads the tag configuration even without a store.
  x = await noStore.resolver.fetchExtra(1467, true);
  assert.equal(x.error, "Chưa chọn kho");
  assert.equal(x.tag.typeTag, "temthuong");
  assert.equal(noStore.srv.count("stock"), 0);
});

test("fetchExtra: stock cached STOCK_TTL_MS per store, details for the session, force refreshes", async () => {
  const { resolver, srv, clock } = setup();
  let x = await resolver.fetchExtra(1467, false);
  assert.equal(x.error, null);
  assert.equal(x.tag, null);
  assert.equal(x.stock.onHand, 3312);
  assert.equal(x.stock.storeId, "s-1");
  assert.equal(x.stock.storeName, "CIRCA LUMINA");
  assert.equal(x.stock.fetchedAt, T0);
  assert.equal(x.detail.volumes, "Hộp 46 túi x 24 viên ngậm");
  assert.equal(srv.count("stock"), 1);
  assert.equal(srv.count("detail"), 1);
  assert.equal(srv.calls.find((c) => c.kind === "stock").url, CIRCA + C.stockPath("s-1", 1467));
  const firstStock = x.stock;

  clock.t += R.STOCK_TTL_MS - 1;
  x = await resolver.fetchExtra(1467, false);
  assert.equal(x.stock, firstStock);
  assert.equal(srv.count("stock"), 1);
  assert.equal(srv.count("detail"), 1);

  clock.t += 1;
  x = await resolver.fetchExtra(1467, false);
  assert.notEqual(x.stock, firstStock);
  assert.equal(srv.count("stock"), 2);
  assert.equal(srv.count("detail"), 1);
  assert.equal(srv.count("clientTag"), 0);

  x = await resolver.fetchExtra(1467, true);
  assert.equal(srv.count("stock"), 3);
  assert.equal(srv.count("detail"), 1);
  assert.equal(srv.count("clientTag"), 1);
  assert.equal(x.tag.typeTag, "temthuong");
  assert.equal(x.tag.productId, 1467);
});

test("fetchExtra: a product Circa has no details for is not asked again for DETAIL_RETRY_MS", async () => {
  const { resolver, srv, clock } = setup(FULL, { detail: () => status(404, '{"success":false,"errors":[{"code":"NOT_FOUND"}]}') });
  let x = await resolver.fetchExtra(1467, false);
  assert.equal(x.detail, null);
  assert.equal(x.stock.onHand, 3312);
  assert.equal(x.error, null);
  clock.t += R.DETAIL_RETRY_MS - 1;
  await resolver.fetchExtra(1467, true);
  assert.equal(srv.count("detail"), 1);
  clock.t += 1;
  srv.handlers.detail = defaults().detail;
  x = await resolver.fetchExtra(1467, false);
  assert.equal(srv.count("detail"), 2);
  assert.equal(x.detail.productId, 1467);

  // A network failure of the detail call is not remembered as missing.
  const n = setup(FULL, { detail: offline });
  await n.resolver.fetchExtra(1467, false);
  n.srv.handlers.detail = defaults().detail;
  const y = await n.resolver.fetchExtra(1467, false);
  assert.equal(n.srv.count("detail"), 2);
  assert.equal(y.detail.productId, 1467);
});

test("fetchExtra: the stock call failing gives its message; details are not asked when the network is down", async () => {
  const { resolver, srv } = setup(FULL, { stock: offline });
  let x = await resolver.fetchExtra(1467, false);
  assert.equal(x.stock, null);
  assert.equal(x.error, "Không kết nối được tới api.v2.circa.vn. Mạng Wi-Fi có thể đang chặn, thử Wi-Fi khác hoặc 4G.");
  assert.equal(srv.count("detail"), 0);

  srv.handlers.stock = () => status(403, "");
  x = await resolver.fetchExtra(1467, false);
  assert.equal(x.error, "Khóa API Circa không có quyền với kho này. Chọn kho khác hoặc xin cấp quyền.");
  assert.equal(srv.count("detail"), 1);
  assert.equal(x.detail.productId, 1467);
});

test("fetchExtra / applyExtra: the store switched while the stock call was in flight", async () => {
  const hold = gate();
  const { resolver, srv, settings } = setup(FULL, {
    stock: async () => {
      await hold.p;
      return ok(STOCK_1467);
    },
  });
  const r = await resolver.resolve("1467");
  r.stockLoading = true;
  const pending = resolver.fetchExtra(1467, false);
  await until(() => srv.count("stock") === 1);
  settings.saveStore("s-2", "POS0068", "CIRCA FLORITA", 1);
  hold.open();
  const x = await pending;
  assert.equal(x.stock.storeId, "s-1");
  const changed = R.applyExtra(r, x, settings);
  assert.equal(changed, false);
  assert.equal(r.stock, null); // numbers of another store are never shown
  assert.notEqual(r.detail, null);
  assert.equal(r.stockLoading, false);
  assert.equal(r.stockError, null);

  // Cached under the store it was asked for.
  srv.handlers.stock = defaults().stock;
  settings.saveStore("s-1", "POS0012", "CIRCA LUMINA", 1);
  const back = await resolver.fetchExtra(1467, false);
  assert.equal(srv.count("stock"), 1);
  assert.equal(back.stock, x.stock);
  settings.saveStore("s-2", "POS0068", "CIRCA FLORITA", 1);
  const other = await resolver.fetchExtra(1467, false);
  assert.equal(srv.count("stock"), 2);
  assert.equal(other.stock.storeId, "s-2");
});

test("fetchExtra never rejects", async () => {
  const { settings } = setup();
  const broken = Object.create(settings);
  broken.circaAuth = () => {
    throw new Error("boom");
  };
  const resolver = R.createResolver(broken, { fetch: offline, now: () => T0 });
  const x = await resolver.fetchExtra(1467, false);
  assert.equal(x.error, "Lỗi khi lấy tồn kho: Error: boom");
  assert.equal(x.stock, null);
});

// ------------------------------------------------------------------ fetchNw

test("fetchNw: no key is a setup message", async () => {
  const { resolver, srv } = setup({ circaKey: CK, storeId: "s-1", storeCode: "POS0012", storeName: "CIRCA LUMINA" });
  const x = await resolver.fetchNw(1467, false);
  assert.deepEqual(x, { stock: null, error: "chưa có khóa Nextwaves (mở link cài đặt do quản lý gửi)", setup: true });
  assert.equal(srv.calls.length, 0);
});

test("fetchNw: built-in warehouse of the store, cached STOCK_TTL_MS, force refreshes", async () => {
  const { resolver, srv, clock } = setup();
  let x = await resolver.fetchNw(1467, false);
  assert.equal(x.error, null);
  assert.equal(x.setup, false);
  assert.equal(x.stock.found, true);
  assert.equal(x.stock.warehouseId, WH);
  assert.equal(x.stock.warehouseName, "LUMINA");
  assert.equal(x.stock.epcCount, 2);
  assert.equal(x.stock.fetchedAt, T0);
  assert.equal(srv.count("nwWarehouses"), 0);
  assert.equal(srv.count("nwProduct"), 1);
  assert.equal(srv.count("nwSummary"), 1);
  const p = srv.calls.find((c) => c.kind === "nwProduct");
  assert.equal(p.url, NW.BASE_URL + "/products/by-external/1467");
  assert.equal(p.init.headers.Authorization, "Bearer " + NK);
  const first = x.stock;

  clock.t += R.STOCK_TTL_MS - 1;
  x = await resolver.fetchNw(1467, false);
  assert.equal(x.stock, first);
  assert.equal(srv.count("nwSummary"), 1);

  clock.t += 1;
  x = await resolver.fetchNw(1467, false);
  assert.notEqual(x.stock, first);
  assert.equal(srv.count("nwSummary"), 2);
  assert.equal(srv.count("nwProduct"), 1); // NW product kept for the session

  await resolver.fetchNw(1467, true);
  assert.equal(srv.count("nwSummary"), 3);
  assert.equal(srv.count("nwProduct"), 1);
});

test("fetchNw: a store not in the built-in table is found by name on NW and saved for that store", async () => {
  const MOI = "97563c80-bc03-4991-adb9-9663c7040ac1";
  const list = JSON.stringify([
    { id: MOI.toUpperCase(), name: "CIRCA MỚI MỞ", code: "407052", locationType: "warehouse", closedAt: null },
    { id: "e7c83efa-1af1-4b92-8431-538af304e8de", name: "In transit", locationType: "transit" },
  ]);
  const { resolver, srv, settings, clock } = setup(
    { circaKey: CK, nwKey: NK, storeId: "s-9", storeCode: "POS0999", storeName: "Circa Moi Mo" },
    { nwWarehouses: () => ok(list) },
  );
  const x = await resolver.fetchNw(1467, false);
  assert.equal(srv.count("nwWarehouses"), 1);
  assert.equal(x.error, null);
  assert.equal(x.stock.warehouseId, MOI);
  assert.equal(x.stock.warehouseName, "MỚI MỞ");
  assert.equal(settings.nwWarehouseMatched(), MOI);
  assert.equal(settings.nwWarehouseLabel(), "MỚI MỞ");
  assert.ok(srv.calls.find((c) => c.kind === "nwSummary").url.includes("warehouseId=" + MOI));
  await resolver.fetchNw(1468, false);
  assert.equal(srv.count("nwWarehouses"), 1);

  // Another store NW does not have: the session list answers for DETAIL_RETRY_MS.
  settings.saveStore("s-10", "POS0998", "CIRCA KHÁC", 1);
  let y = await resolver.fetchNw(1467, false);
  assert.deepEqual(y, { stock: null, error: "không tìm thấy kho Nextwaves trùng tên CIRCA KHÁC", setup: true });
  assert.equal(srv.count("nwWarehouses"), 1);
  clock.t += R.DETAIL_RETRY_MS;
  y = await resolver.fetchNw(1467, false);
  assert.equal(srv.count("nwWarehouses"), 2);
  y = await resolver.fetchNw(1467, true);
  assert.equal(srv.count("nwWarehouses"), 3);
  assert.equal(y.setup, true);
});

test("fetchNw: the warehouse list failing; a typed warehouse is the fallback", async () => {
  const cfg = { circaKey: CK, nwKey: NK, storeId: "s-9", storeCode: "POS0999", storeName: "CIRCA MỚI MỞ" };
  const a = setup(cfg, { nwWarehouses: () => status(500, JSON.stringify({ message: "down" })) });
  const x = await a.resolver.fetchNw(1467, false);
  assert.deepEqual(x, { stock: null, error: "Nextwaves lỗi HTTP 500: down", setup: false });

  const typed = "0a1b2c3d-0000-4000-8000-000000000001";
  const b = setup(Object.assign({ nwWarehouseId: typed }, cfg), { nwWarehouses: offline });
  const y = await b.resolver.fetchNw(1467, false);
  assert.equal(y.error, null);
  assert.equal(y.stock.warehouseId, typed);
  assert.equal(y.stock.warehouseName, "0a1b2c3d…");

  const c = setup({ nwKey: NK });
  const z = await c.resolver.fetchNw(1467, false);
  assert.deepEqual(z, { stock: null, error: "chưa chọn kho", setup: true });
  assert.equal(c.srv.calls.length, 0);
});

test("fetchNw: a product NW does not have is zero tags, not asked again for DETAIL_RETRY_MS", async () => {
  const { resolver, srv, clock } = setup(FULL, { nwProduct: () => status(404, JSON.stringify({ code: "NOT_FOUND" })) });
  let x = await resolver.fetchNw(1467, false);
  assert.equal(x.error, null);
  assert.equal(x.setup, false);
  assert.equal(x.stock.found, false);
  assert.equal(x.stock.consistent, true);
  assert.equal(x.stock.epcCount, 0);
  assert.equal(x.stock.warehouseId, WH);
  assert.equal(x.stock.warehouseName, "LUMINA");
  assert.equal(x.stock.fetchedAt, T0);
  assert.equal(NW.line(x.stock), "0 thẻ (sản phẩm chưa có trên NW)");
  assert.equal(srv.count("nwSummary"), 0);

  clock.t += R.DETAIL_RETRY_MS - 1;
  x = await resolver.fetchNw(1467, false);
  assert.equal(srv.count("nwProduct"), 1);
  assert.equal(x.stock.found, false);
  assert.equal(x.stock.fetchedAt, T0 + R.DETAIL_RETRY_MS - 1);
  await resolver.fetchNw(1467, true);
  assert.equal(srv.count("nwProduct"), 2);
  clock.t += R.DETAIL_RETRY_MS;
  srv.handlers.nwProduct = defaults().nwProduct;
  x = await resolver.fetchNw(1467, false);
  assert.equal(srv.count("nwProduct"), 3);
  assert.equal(x.stock.found, true);

  const e = setup(FULL, { nwProduct: () => status(401, JSON.stringify({ code: "UNAUTHORIZED" })) });
  const y = await e.resolver.fetchNw(1467, false);
  assert.equal(y.stock, null);
  assert.equal(y.setup, false);
  assert.ok(y.error.startsWith("Khóa Nextwaves sai hoặc đã hết hạn."), y.error);
});

test("fetchNw / applyNw: the warehouse switched while counting", async () => {
  const hold = gate();
  const { resolver, srv, settings } = setup(FULL, {
    nwSummary: async () => {
      await hold.p;
      return ok(NW_SUMMARY);
    },
  });
  const r = await resolver.resolve("1467");
  r.nwLoading = true;
  const pending = resolver.fetchNw(1467, false);
  await until(() => srv.count("nwSummary") === 1);
  settings.saveStore("s-68", "POS0068", "CIRCA FLORITA", 1);
  hold.open();
  const x = await pending;
  assert.equal(x.stock.warehouseId, WH);
  R.applyNw(r, x, settings);
  assert.equal(r.nw, null);
  assert.equal(r.nwError, null);
  assert.equal(r.nwSetup, false);
  assert.equal(r.nwLoading, false);
  // Kept for the warehouse it was counted in.
  settings.saveStore("s-12", "POS0012", "CIRCA LUMINA", 1);
  const back = await resolver.fetchNw(1467, false);
  assert.equal(back.stock, x.stock);
  R.applyNw(r, back, settings);
  assert.equal(r.nw, x.stock);
});

// ------------------------------------------------------------------ fetchParent

test("fetchParent: no NW key is a setup message", async () => {
  const { resolver } = setup({ circaKey: CK });
  assert.deepEqual(await resolver.fetchParent(CODE, false),
    { run: null, error: "chưa có khóa Nextwaves (mở link cài đặt do quản lý gửi)", setup: true });
});

test("fetchParent: a run whose label carries its EPC is settled and kept for the session", async () => {
  const { resolver, srv, clock } = setup();
  const x = await resolver.fetchParent("1794363702000C11", false);
  assert.equal(x.error, null);
  assert.equal(x.setup, false);
  assert.equal(x.run.found, true);
  assert.equal(x.run.parentQr, "1792663313190C187");
  assert.equal(x.run.epc, "E280691500005029AFE121CF");
  assert.equal(srv.calls[0].url, NW.BASE_URL + "/printing/labels/generations/1794363702000C11");
  clock.t += R.DETAIL_RETRY_MS * 5;
  const y = await resolver.fetchParent("1794363702000C11", false);
  assert.equal(y.run, x.run);
  assert.equal(srv.count("nwRun"), 1);
  await resolver.fetchParent("1794363702000C11", true);
  assert.equal(srv.count("nwRun"), 2);
});

test("fetchParent: a label not bound to an EPC yet, or a code NW does not know, is asked again after DETAIL_RETRY_MS", async () => {
  const { resolver, srv, clock } = setup();
  const x = await resolver.fetchParent("1794363615015C11", false);
  assert.equal(x.run.found, true);
  assert.equal(x.run.unitUid, "1794363615015C11");
  assert.equal(x.run.epc, null);
  clock.t += R.DETAIL_RETRY_MS - 1;
  await resolver.fetchParent("1794363615015C11", false);
  assert.equal(srv.count("nwRun"), 1);
  clock.t += 1;
  await resolver.fetchParent("1794363615015C11", false);
  assert.equal(srv.count("nwRun"), 2);

  srv.handlers.nwRun = () => status(404, JSON.stringify({ code: "CIRCA_LABEL_GENERATION_NOT_FOUND" }));
  const n = await resolver.fetchParent("X1", false);
  assert.equal(n.run.found, false);
  assert.equal(n.error, null);
  await resolver.fetchParent("X1", false);
  assert.equal(srv.count("nwRun"), 3);
  clock.t += R.DETAIL_RETRY_MS;
  await resolver.fetchParent("X1", false);
  assert.equal(srv.count("nwRun"), 4);
});

test("fetchParent: a failed refresh keeps what was known", async () => {
  const { resolver, srv } = setup();
  const x = await resolver.fetchParent("1794363702000C11", false);
  srv.handlers.nwRun = () => status(500, JSON.stringify({ code: "X", message: "boom" }));
  const y = await resolver.fetchParent("1794363702000C11", true);
  assert.equal(y.error, "Nextwaves lỗi HTTP 500: boom");
  assert.equal(y.run, x.run);
  const z = await resolver.fetchParent("NEW1", false);
  assert.equal(z.run, null);
  assert.equal(z.error, "Nextwaves lỗi HTTP 500: boom");
});

// ------------------------------------------------------------------ fetchHistory

test("fetchHistory: no key, no store", async () => {
  assert.deepEqual(await setup({}).resolver.fetchHistory(4751, false),
    { history: null, error: "Chưa có khóa API Circa (mở link cài đặt do quản lý gửi)" });
  assert.deepEqual(await setup({ circaKey: CK }).resolver.fetchHistory(4751, false),
    { history: null, error: "Chưa chọn kho" });
});

test("fetchHistory: every seller of the current stock, merged, cached STOCK_TTL_MS", async () => {
  const { resolver, srv, clock } = setup(FULL, { stock: () => ok(STOCK_4751) });
  await resolver.fetchExtra(4751, false);
  assert.equal(srv.count("stock"), 1);
  clock.t += 1000;
  let x = await resolver.fetchHistory(4751, false);
  assert.equal(x.error, null);
  // The fresh stock from fetchExtra is reused.
  assert.equal(srv.count("stock"), 1);
  const bodies = srv.calls.filter((c) => c.kind === "history").map((c) => JSON.parse(c.init.body));
  assert.deepEqual(bodies, [
    { pos_id: "s-1", product_id: 4751, seller_code: "CIRCA" },
    { pos_id: "s-1", product_id: 4751, seller_code: "OTHER" },
  ]);
  assert.equal(x.history.moves.length, 6);
  assert.equal(x.history.onHandNow, 34);
  assert.equal(x.history.baseUnit, "viên");
  assert.equal(x.history.storeId, "s-1");
  assert.equal(x.history.storeName, "CIRCA LUMINA");
  assert.equal(x.history.fetchedAt, T0 + 1000);
  const first = x.history;

  clock.t += R.STOCK_TTL_MS - 1;
  x = await resolver.fetchHistory(4751, false);
  assert.equal(x.history, first);
  assert.equal(srv.count("history"), 2);

  clock.t += 1;
  x = await resolver.fetchHistory(4751, false);
  assert.equal(srv.count("history"), 4);
  assert.equal(srv.count("stock"), 2); // the stock was stale too

  await resolver.fetchHistory(4751, true);
  assert.equal(srv.count("history"), 6);
  assert.equal(srv.count("stock"), 3);
});

test("fetchHistory: 401/403 says the key cannot read the history; other failures give their message", async () => {
  const { resolver, srv } = setup(FULL, { stock: () => ok(STOCK_4751), history: () => status(403, "") });
  let x = await resolver.fetchHistory(4751, false);
  assert.equal(x.history, null);
  assert.equal(x.error, "Khóa API Circa không xem được lịch sử tồn kho (HTTP 403). "
    + "Tồn kho vẫn xem được; cần Circa cấp quyền lịch sử cho khóa này.");
  srv.handlers.history = () => status(401, "");
  x = await resolver.fetchHistory(4751, false);
  assert.ok(x.error.startsWith("Khóa API Circa không xem được lịch sử tồn kho (HTTP 401)."), x.error);
  srv.handlers.history = () => status(500, ERR_500);
  x = await resolver.fetchHistory(4751, false);
  assert.equal(x.error, "Circa lỗi HTTP 500: boom");
  srv.handlers.stock = offline;
  x = await resolver.fetchHistory(4751, true);
  assert.ok(x.error.startsWith("Không kết nối được tới"), x.error);
});

// ------------------------------------------------------------------ fetchStores, clearStockCache

test("fetchStores: the stores the key can see; no key is a failed reply, not a call", async () => {
  const { resolver, srv } = setup({ circaKey: CK });
  const r = await resolver.fetchStores();
  assert.equal(r.ok, true);
  assert.deepEqual(r.value.map((s) => s.id), ["s-1", "s-2"]);
  assert.equal(srv.calls[0].init.headers.Authorization, "Bearer " + CK);
  const none = setup({});
  const n = await none.resolver.fetchStores();
  assert.equal(n.ok, false);
  assert.equal(n.value, null);
  assert.equal(n.message, "Chưa có khóa API Circa (mở link cài đặt do quản lý gửi)");
  assert.equal(none.srv.calls.length, 0);
});

test("clearStockCache drops stock, NW, runs, tag and QR caches; details stay", async () => {
  const { resolver, srv } = setup();
  await resolver.resolve(CODE);
  await resolver.fetchExtra(1467, false);
  await resolver.fetchNw(1467, false);
  await resolver.fetchParent("1794363702000C11", false);
  resolver.clearStockCache();
  srv.reset();
  await resolver.resolve(CODE);
  await resolver.fetchExtra(1467, false);
  await resolver.fetchNw(1467, false);
  await resolver.fetchParent("1794363702000C11", false);
  assert.equal(srv.count("qr"), 1);
  assert.equal(srv.count("clientTag"), 1);
  assert.equal(srv.count("stock"), 1);
  assert.equal(srv.count("detail"), 0);
  assert.equal(srv.count("nwProduct"), 1);
  assert.equal(srv.count("nwSummary"), 1);
  assert.equal(srv.count("nwRun"), 1);
});

test("an answer started before clearStockCache is not cached and does not deny the new key", async () => {
  const hold = gate();
  const { resolver, srv, settings } = setup(FULL, {
    clientTag: async () => {
      await hold.p;
      return status(401, "");
    },
    globalTag: async () => {
      await hold.p;
      return status(401, "");
    },
  });
  const pending = resolver.resolve("1467");
  await until(() => srv.count("clientTag") === 1);
  settings.applyConfig(JSON.stringify({ circaKey: "ck_u_new.secret" }));
  resolver.clearStockCache();
  hold.open();
  assert.equal((await pending).status, L.TAG_UNKNOWN);
  srv.handlers.clientTag = defaults().clientTag;
  srv.handlers.globalTag = defaults().globalTag;
  const r = await resolver.resolve("1467");
  assert.equal(r.status, L.TEM_THUONG);
});

// ------------------------------------------------------------------ tag screen (TagConfigActivity)

const SEARCH_TWO = JSON.stringify({ success: true, data: { products: [
  { product_id: 2009922, name: "Sữa PediaSure", volumes: "Lốc 4 hộp x 180ml" },
  { product_id: 15, name: "B", volumes: "" },
] } });
const SEARCH_ONE = JSON.stringify({ success: true, data: { products: [
  { product_id: 2009922, name: "Sữa PediaSure", volumes: "Lốc 4 hộp x 180ml" },
] } });
const SEARCH_NONE = JSON.stringify({ success: true, data: { products: [] } });
const LOC = Object.assign(C.TagUnit(), { id: "657207f9", name: "lốc", code: "lot", rate: 4 });

/** PUT answer: data is the item as Circa stored it. */
function savedItem(pid, typeTag, unitName, scope) {
  return JSON.stringify({ success: true, data: {
    product_id: pid, type_tag: typeTag, configured: true, rfid_unit_name: unitName, rfid_config_scope: scope, retail_units: [],
  } });
}

const BOOM = () => {
  throw new Error("boom");
};

test("tellsScannedCodesFromTypedNames", () => {
  assert.equal(R.looksLikeCode("1763012345678ABCD12"), true);
  assert.equal(R.looksLikeCode("pediasure"), false);
  assert.equal(R.looksLikeCode("sữa 180ml"), false);
  assert.equal(R.looksLikeCode("abc12"), false);
  assert.equal(R.looksLikeCode("abcdefg1"), true); // 8 chars with a digit
  assert.equal(R.looksLikeCode("abcdef1"), false); // 7 chars
  assert.equal(R.looksLikeCode("abcdefgh"), false); // no digit
  assert.equal(R.looksLikeCode(CODE_URL), true);
  assert.equal(R.looksLikeCode("12345678 9"), false);
  assert.equal(R.looksLikeCode("1234567đ8"), false);
  assert.equal(R.looksLikeCode(""), false);
  assert.equal(R.looksLikeCode(null), false);
});

test("tagLookup: empty input is nothing to do; without a key it says so", async () => {
  const { resolver, srv } = setup();
  for (const raw of ["", "  ", null, undefined, "///"]) assert.deepEqual(await resolver.tagLookup(raw), { kind: "none" }, String(raw));
  assert.equal(srv.calls.length, 0);
  const none = setup({});
  assert.deepEqual(await none.resolver.tagLookup("1467"),
    { kind: "message", message: "Chưa có khóa API Circa (mở link cài đặt do quản lý gửi)", bad: true });
  assert.deepEqual(await none.resolver.tagLookup("sữa"),
    { kind: "message", message: "Chưa có khóa API Circa (mở link cài đặt do quản lý gửi)", bad: true });
  assert.deepEqual(await none.resolver.tagLookup(""), { kind: "none" });
  assert.equal(none.srv.calls.length, 0);
});

test("tagLookup: a settings QR or a setup link is not applied on this screen", async () => {
  const { resolver, srv, settings } = setup();
  const msg = { kind: "message", message: "Đây là QR cài đặt. Quay về màn quét rồi quét lại mã này.", bad: true };
  assert.deepEqual(await resolver.tagLookup("RFIDCFG:" + JSON.stringify({ circaKey: "ck_u_other.secret" })), msg);
  assert.deepEqual(await resolver.tagLookup(buildSetupLink(PAGE, LINK_CONFIG)), msg);
  assert.deepEqual(await resolver.tagLookup(PAGE + "#k=!!!"), msg);
  assert.equal(settings.circaKey(), CK);
  assert.equal(srv.calls.length, 0);
});

test("tagLookup: a product id, typed or carried in the text, opens it without a call", async () => {
  const { resolver, srv } = setup();
  assert.deepEqual(await resolver.tagLookup("1467"), { kind: "product", productId: 1467, name: null, volumes: null });
  assert.deepEqual(await resolver.tagLookup("thuocsi.vn/qr/1787548411337B731?p=1101363"),
    { kind: "product", productId: 1101363, name: null, volumes: null });
  assert.equal(srv.calls.length, 0);
});

test("tagLookup: a scanned code goes through resolve(), with the session cache", async () => {
  const { resolver, srv } = setup();
  const a = await resolver.tagLookup(CODE_URL);
  assert.deepEqual(a, { kind: "product", productId: 1467, name: "Vita c glucose mekophar (lốc/46 túi/24 viên)", volumes: null });
  assert.equal(srv.count("qr"), 1);
  assert.equal(srv.count("search"), 0);
  // Scanned before (here or on the scan screen): no second QR call.
  const b = await resolver.tagLookup(CODE);
  assert.deepEqual(b, a);
  assert.equal(srv.count("qr"), 1);
  // Identified even when its tag type cannot be read.
  const t = setup(FULL, { clientTag: offline, globalTag: offline });
  assert.equal((await t.resolver.tagLookup(CODE)).productId, 1467);
  assert.equal(t.srv.count("search"), 0);
});

test("tagLookup: a code resolve() cannot identify falls back to the search by name, and a single hit is offered, not opened", async () => {
  const { resolver, srv } = setup(FULL, { qr: () => status(500, ERR_500), search: () => ok(SEARCH_ONE) });
  const r = await resolver.tagLookup(" " + CODE_URL + " ");
  // A name search for a scanned code can match the wrong product: the operator confirms it.
  assert.deepEqual(r, { kind: "hits", text: CODE_URL, hits: [
    { productId: 2009922, name: "Sữa PediaSure", volumes: "Lốc 4 hộp x 180ml" },
  ] });
  assert.equal(srv.count("qr"), 1);
  const s = srv.calls.find((c) => c.kind === "search");
  assert.equal(s.url, CIRCA + "/v1/product?page=1&limit=20&query=" + C.enc("order-product-id=asc,name_or_id=" + CODE_URL));
  assert.equal(s.init.method, "GET");

  // No store: resolve() cannot look the code up, the search still can.
  const n = setup({ circaKey: CK }, { search: () => ok(SEARCH_ONE) });
  const h = await n.resolver.tagLookup(CODE);
  assert.equal(h.kind, "hits");
  assert.equal(h.text, CODE);
  assert.deepEqual(h.hits.map((x) => x.productId), [2009922]);
  assert.equal(n.srv.count("qr"), 0);
  assert.equal(n.srv.count("search"), 1);

  // Several hits for a code: the list, as before.
  srv.handlers.search = () => ok(SEARCH_TWO);
  const two = await resolver.tagLookup(CODE_URL + "X");
  assert.equal(two.kind, "hits");
  assert.equal(two.hits.length, 2);
});

test("tagLookup: a typed name with exactly one hit opens that product", async () => {
  const { resolver, srv } = setup(FULL, { search: () => ok(SEARCH_ONE) });
  assert.deepEqual(await resolver.tagLookup("  pediasure "),
    { kind: "product", productId: 2009922, name: "Sữa PediaSure", volumes: "Lốc 4 hộp x 180ml" });
  assert.equal(srv.count("qr"), 0);
  assert.equal(srv.count("search"), 1);
});

test("tagLookup: a typed name is searched directly; several hits, none, or a failed search", async () => {
  const { resolver, srv } = setup(FULL, { search: () => ok(SEARCH_TWO) });
  const h = await resolver.tagLookup("  sữa pediasure ");
  assert.equal(h.kind, "hits");
  assert.equal(h.text, "sữa pediasure");
  assert.deepEqual(h.hits.map((x) => x.productId), [2009922, 15]);
  assert.equal(h.hits[1].volumes, null);
  assert.equal(srv.count("qr"), 0); // a name is not looked up as a code
  assert.ok(srv.calls[0].url.endsWith(C.enc("order-product-id=asc,name_or_id=sữa pediasure")), srv.calls[0].url);

  srv.handlers.search = () => ok(SEARCH_NONE);
  assert.deepEqual(await resolver.tagLookup("sữa pediasure"),
    { kind: "message", message: "Không tìm thấy sản phẩm nào cho “sữa pediasure”.", bad: true });

  srv.handlers.search = () => status(403, "{}");
  assert.deepEqual(await resolver.tagLookup("sữa pediasure"),
    { kind: "message", message: "Khóa API Circa không có quyền tìm sản phẩm theo tên. Nhập product ID.", bad: true });

  srv.handlers.search = offline;
  const net = await resolver.tagLookup("sữa pediasure");
  assert.equal(net.kind, "message");
  assert.equal(net.bad, true);
  assert.equal(net.message, "Không kết nối được tới api.v2.circa.vn. Mạng Wi-Fi có thể đang chặn, thử Wi-Fi khác hoặc 4G.");
});

test("tagLookup never rejects", async () => {
  const broken = Object.create(makeSettings(FULL));
  broken.circaAuth = BOOM;
  const resolver = R.createResolver(broken, { fetch: offline, now: () => T0 });
  assert.deepEqual(await resolver.tagLookup("sữa"), { kind: "message", message: "Lỗi trong app: Error: boom.", bad: true });
});

test("loadTagConfig: one scope, read fresh every time, never from the scan cache", async () => {
  const { resolver, srv } = setup();
  const known = { name: "Vita C", volumes: "Hộp 46 túi" };
  const a = await resolver.loadTagConfig(1467, false, known);
  assert.equal(a.reply.ok, true);
  assert.equal(a.reply.value.typeTag, "temthuong");
  assert.equal(a.reply.value.global, false);
  assert.equal(a.name, "Vita C");
  assert.equal(a.volumes, "Hộp 46 túi");
  assert.equal(srv.calls[0].init.body, '{"product_ids":[1467]}');
  await resolver.loadTagConfig(1467, false, known);
  assert.equal(srv.count("clientTag"), 2);
  assert.equal(srv.count("globalTag"), 0);
  assert.equal(srv.count("detail"), 0); // name and volumes were known
  const g = await resolver.loadTagConfig(1467, true, known);
  assert.equal(srv.count("globalTag"), 1);
  assert.equal(g.reply.value.global, true);
  assert.equal(g.reply.value.typeTag, "temgap");
  await resolver.resolve("1467");
  const n = srv.count("clientTag");
  await resolver.loadTagConfig(1467, false, known);
  assert.equal(srv.count("clientTag"), n + 1);
});

test("loadTagConfig: missing name / volumes come from the product details, only with a store", async () => {
  const { resolver, srv, settings } = setup();
  let x = await resolver.loadTagConfig(1467, false, null);
  assert.equal(srv.count("detail"), 1);
  assert.equal(x.name, "Vita C Glucose Mekophar (Hộp/46 túi/24 viên)");
  assert.equal(x.volumes, "Hộp 46 túi x 24 viên ngậm");
  // A known name is kept; only the missing volumes are filled (from the session's details).
  x = await resolver.loadTagConfig(1467, false, { name: "Tên từ QR", volumes: null });
  assert.equal(x.name, "Tên từ QR");
  assert.equal(x.volumes, "Hộp 46 túi x 24 viên ngậm");
  assert.equal(srv.count("detail"), 1);
  // No store: no detail call, unknown stays null.
  settings.saveStore("", "", "", 1);
  x = await resolver.loadTagConfig(1468, false, { name: "Tên", volumes: null });
  assert.equal(srv.count("detail"), 1);
  assert.equal(x.name, "Tên");
  assert.equal(x.volumes, null);
  x = await resolver.loadTagConfig(1468, false, undefined);
  assert.equal(x.name, null);
  assert.equal(x.volumes, null);
  assert.equal(x.reply.ok, true);
});

test("loadTagConfig: details already fetched for the scan are reused", async () => {
  const { resolver, srv } = setup();
  await resolver.fetchExtra(1467, false);
  assert.equal(srv.count("detail"), 1);
  const x = await resolver.loadTagConfig(1467, false, { name: "Vita c", volumes: null });
  assert.equal(srv.count("detail"), 1);
  assert.equal(x.volumes, "Hộp 46 túi x 24 viên ngậm");
});

test("loadTagConfig: a failed read asks nothing more; a failed detail call does not fail the load", async () => {
  const { resolver, srv } = setup(FULL, { clientTag: () => status(500, ERR_500) });
  let x = await resolver.loadTagConfig(1467, false, null);
  assert.equal(x.reply.ok, false);
  assert.equal(x.reply.message, "Circa lỗi HTTP 500: boom");
  assert.equal(srv.count("detail"), 0);
  assert.equal(x.name, null);

  srv.handlers.clientTag = () => ok(NOT_FOUND_LIST);
  x = await resolver.loadTagConfig(1467, false, { name: "A", volumes: null });
  assert.equal(x.reply.ok, false);
  assert.equal(x.reply.message, "Circa không có sản phẩm 1467.");
  assert.equal(x.name, "A");

  const d = setup(FULL, { detail: () => status(404, '{"success":false,"errors":[{"code":"NOT_FOUND"}]}') });
  x = await d.resolver.loadTagConfig(1467, false, { name: "A", volumes: null });
  assert.equal(x.reply.ok, true);
  assert.equal(x.name, "A");
  assert.equal(x.volumes, null);
  const o = setup(FULL, { detail: offline });
  x = await o.resolver.loadTagConfig(1467, true, null);
  assert.equal(x.reply.ok, true);
  assert.equal(x.name, null);
});

test("loadTagConfig: no key, or something unexpected, is a failed reply, not a rejection", async () => {
  const none = setup({});
  const x = await none.resolver.loadTagConfig(1467, false, { name: "A", volumes: "B" });
  assert.equal(x.reply.ok, false);
  assert.equal(x.reply.value, null);
  assert.equal(x.reply.message, "Chưa có khóa API Circa (mở link cài đặt do quản lý gửi)");
  assert.equal(x.name, "A");
  assert.equal(x.volumes, "B");
  assert.equal(none.srv.calls.length, 0);

  const broken = Object.create(makeSettings(FULL));
  broken.circaAuth = BOOM;
  const y = await R.createResolver(broken, { fetch: offline, now: () => T0 }).loadTagConfig(1467, false, null);
  assert.equal(y.reply.ok, false);
  assert.equal(y.reply.message, "Lỗi trong app: Error: boom.");
  assert.equal(y.name, null);
});

/** A unit as Circa lists it; the chain's units and Global's differ in id, as in Circa. */
function unitOf(id, name, master, rate, base) {
  return { id: id, unit: name, base_unit: base, convert_rate: rate, code: "", master_unit_code: master, status: "ACTIVE", is_rfid_unit: false };
}

/** Tag list answer with the units the tag screen offers in that scope. */
function tagListUnits(pid, typeTag, unitName, scope) {
  const global = scope === "GLOBAL";
  const units = global
    ? [unitOf("bcbf7663", "hộp", "box", 1, true), unitOf("63adcb41", "lốc", "lot", 4, false)]
    : [unitOf("d99933d6", "hộp", "box", 1, true), unitOf("657207f9", "lốc", "lot", 4, false)];
  return JSON.stringify({ success: true, data: { items: [{
    product_id: pid, type_tag: typeTag == null ? "" : typeTag, configured: typeTag != null,
    rfid_unit_name: unitName == null ? "" : unitName, rfid_config_scope: scope,
    retail_units: global ? [] : units, rfid_unit_options: global ? units : [],
  }] } });
}

const WITH_UNITS = {
  clientTag: (c) => ok(tagListUnits(tagPid(c), "temthuong", "hộp", "CUSTOMER")),
  globalTag: (c) => ok(tagListUnits(tagPid(c), "temgap", "lốc", "GLOBAL")),
  clientSave: () => ok(savedItem(1467, "temgap", "lốc", "CUSTOMER")),
  globalSave: () => ok(savedItem(1467, "temgap", "lốc", "GLOBAL")),
};

/** Name and pack size already known: loadTagConfig asks no product details. */
const KNOWN = { name: "Vita C", volumes: "Hộp 46 túi" };

/** The unit named `name` of a loaded configuration. */
function unitNamed(loaded, name) {
  const u = loaded.reply.value.units.find((x) => x.name === name);
  assert.ok(u, name + " is not offered");
  return u;
}

const SETTINGS_CHANGED = "Kho hoặc khóa trên máy đã đổi từ lúc mở sản phẩm này. Đã tải lại cấu hình, kiểm tra rồi lưu lại.";

/** The failed reply of a save that was refused before anything was sent. */
function refusedSave(code, message) {
  return { ok: false, http: 0, errorCode: code, message: message, networkError: false, elapsedMs: 0, value: null, uncertain: false };
}

/** Settings sharing one storage, as two tabs of the page do. */
function twoTabs() {
  const storage = memStorage();
  const settings = createSettings(storage);
  settings.applyConfig(JSON.stringify(FULL));
  return { settings, other: createSettings(storage) };
}

test("saveTagConfig: saved -> the next scan of that product reads Circa again and shows the new type", async () => {
  const { resolver, srv } = setup(FULL, WITH_UNITS);
  const before = await resolver.resolve("1467");
  assert.equal(before.status, L.TEM_THUONG);
  assert.equal(srv.count("clientTag"), 1);
  const loaded = await resolver.loadTagConfig(1467, false, KNOWN);
  assert.equal(srv.count("clientTag"), 2);
  const reply = await resolver.saveTagConfig(1467, false, "temgap", unitNamed(loaded, "lốc"), loaded.ctx);
  assert.equal(reply.ok, true);
  assert.equal(reply.uncertain, false);
  assert.equal(reply.value.typeTag, "temgap");
  assert.equal(C.unitLabel(reply.value), "lốc");
  const put = srv.calls.find((c) => c.kind === "clientSave");
  assert.equal(put.url, CIRCA + "/v1/product/admin/1467/client-rfid-tag-type");
  assert.equal(put.init.method, "PUT");
  // The id of the chain's unit, as the chain's list gave it.
  assert.equal(put.init.body, '{"product_id":1467,"type_tag":"temgap","rfid_unit_id":"657207f9"}');
  assert.deepEqual(put.init.headers, {
    "Accept": "application/json",
    "Authorization": "Bearer " + CK,
    "X-Circa-App": "pos",
    "X-Client-Id": "1",
    "X-Store-Id": "s-1",
    "Content-Type": "application/json",
  });

  srv.handlers.clientTag = (c) => ok(tagList(tagPid(c), "temgap", "lốc", "CUSTOMER"));
  const after = await resolver.resolve("1467"); // well within TAG_TTL_MS
  assert.equal(srv.count("clientTag"), 3);
  assert.equal(after.status, L.TEM_GAP);
  assert.equal(after.rfidUnit, "lốc");
});

test("saveTagConfig: Global sends the loaded Global unit's code and name to the Global path", async () => {
  const { resolver, srv } = setup(FULL, Object.assign({}, WITH_UNITS, { globalSave: () => ok(savedItem(1467, "temthuong", "lốc", "GLOBAL")) }));
  const loaded = await resolver.loadTagConfig(1467, true, KNOWN);
  const reply = await resolver.saveTagConfig(1467, true, "temthuong", unitNamed(loaded, "lốc"), loaded.ctx);
  assert.equal(reply.ok, true);
  assert.equal(C.fromGlobal(reply.value), true);
  const put = srv.calls.find((c) => c.kind === "globalSave");
  assert.equal(put.url, CIRCA + "/v1/product/admin/1467/rfid-tag-type");
  assert.equal(put.init.method, "PUT");
  assert.equal(put.init.body, '{"product_id":1467,"type_tag":"temthuong","rfid_unit_code":"lot","rfid_unit_name":"lốc"}');
  assert.equal(put.init.headers.Authorization, "Bearer " + CK);
  assert.equal(put.init.headers["X-Client-Id"], "1");
  assert.equal(put.init.headers["X-Store-Id"], "s-1");
});

test("saveTagConfig: not saved -> the cached configuration is left alone", async () => {
  const { resolver, srv } = setup(FULL, Object.assign({}, WITH_UNITS, { clientSave: () => status(403, "{}") }));
  await resolver.resolve("1467");
  const loaded = await resolver.loadTagConfig(1467, false, KNOWN);
  const reply = await resolver.saveTagConfig(1467, false, "temgap", unitNamed(loaded, "lốc"), loaded.ctx);
  assert.equal(reply.ok, false);
  assert.equal(reply.http, 403);
  assert.equal(reply.uncertain, false);
  assert.equal(reply.message, "Khóa API Circa không có quyền với cấu hình tem RFID.");
  assert.equal(srv.count("clientSave"), 2); // tried again as admin
  srv.reset();
  assert.equal((await resolver.resolve("1467")).status, L.TEM_THUONG);
  assert.equal(srv.count("clientTag"), 0);

  // No key: said before anything else.
  const none = setup({});
  const n = await none.resolver.saveTagConfig(1467, false, "temgap", LOC, loaded.ctx);
  assert.equal(n.ok, false);
  assert.equal(n.errorCode, "NO_KEY");
  assert.equal(n.message, "Chưa có khóa API Circa (mở link cài đặt do quản lý gửi)");
  assert.equal(none.srv.calls.length, 0);

  const broken = Object.create(makeSettings(FULL));
  broken.circaAuth = BOOM;
  const b = await R.createResolver(broken, { fetch: offline, now: () => T0 }).saveTagConfig(1467, false, "temgap", LOC, loaded.ctx);
  assert.equal(b.ok, false);
  assert.equal(b.message, "Lỗi trong app: Error: boom.");
});

test("loadTagConfig: ctx is an opaque token without the key, current while the settings are unchanged", async () => {
  const { resolver } = setup(FULL, WITH_UNITS);
  const x = await resolver.loadTagConfig(1467, false, KNOWN);
  assert.equal(typeof x.ctx, "object");
  assert.notEqual(x.ctx, null);
  assert.deepEqual(Reflect.ownKeys(x.ctx), []);
  assert.equal(Object.isFrozen(x.ctx), true);
  assert.equal(JSON.stringify(x.ctx), "{}");
  assert.equal(String(x.ctx).includes("ck_u_"), false);
  assertNoSecret(x);
  assert.equal(resolver.tagContextCurrent(x.ctx), true);
  const g = await resolver.loadTagConfig(1467, true, KNOWN);
  assert.equal(resolver.tagContextCurrent(g.ctx), true);
  assert.equal(resolver.tagContextCurrent(x.ctx), true);

  for (const bad of [null, undefined, {}, Object.freeze({}), "ctx", 1, x]) {
    assert.equal(resolver.tagContextCurrent(bad), false, String(bad));
  }
  const other = setup(FULL, WITH_UNITS);
  const y = await other.resolver.loadTagConfig(1467, false, KNOWN);
  assert.equal(resolver.tagContextCurrent(y.ctx), false); // another resolver's
  const none = setup({});
  assert.equal((await none.resolver.loadTagConfig(1467, false, KNOWN)).ctx, null);
  const broken = Object.create(makeSettings(FULL));
  broken.circaAuth = BOOM;
  const b = R.createResolver(broken, { fetch: offline, now: () => T0 });
  assert.equal((await b.loadTagConfig(1467, false, KNOWN)).ctx, null);
  assert.equal(b.tagContextCurrent(x.ctx), false); // never throws
});

test("tagContextCurrent: a new store name alone keeps the context", async () => {
  const { resolver, settings } = setup(FULL, WITH_UNITS);
  const x = await resolver.loadTagConfig(1467, false, KNOWN);
  settings.saveStore("s-1", "POS0012", "CIRCA LUMINA (mới)", 1);
  assert.equal(resolver.tagContextCurrent(x.ctx), true);
});

const SETTINGS_CHANGES = [
  ["another store", (s) => s.saveStore("s-2", "POS0013", "CIRCA B", 1)],
  ["another client", (s) => s.saveStore("s-1", "POS0012", "CIRCA LUMINA", 2)],
  ["another key", (s) => s.applyConfig(JSON.stringify({ circaKey: "ck_u_test.other" }))],
];

for (const [name, change] of SETTINGS_CHANGES) {
  test("saveTagConfig: " + name + " since the load -> SETTINGS_CHANGED, nothing sent", async () => {
    const { resolver, srv, settings } = setup(FULL, WITH_UNITS);
    const x = await resolver.loadTagConfig(1467, false, KNOWN);
    change(settings);
    assert.equal(resolver.tagContextCurrent(x.ctx), false);
    const r = await resolver.saveTagConfig(1467, false, "temgap", unitNamed(x, "lốc"), x.ctx);
    assert.deepEqual(r, refusedSave("SETTINGS_CHANGED", SETTINGS_CHANGED));
    assert.equal(srv.count("clientSave"), 0);
    // Loaded again, the save goes out with the new settings.
    const y = await resolver.loadTagConfig(1467, false, KNOWN);
    assert.equal(resolver.tagContextCurrent(y.ctx), true);
    assert.equal((await resolver.saveTagConfig(1467, false, "temgap", unitNamed(y, "lốc"), y.ctx)).ok, true);
    const put = srv.calls.find((c) => c.kind === "clientSave");
    const live = settings.circaAuth();
    assert.equal(put.init.headers.Authorization, live.header);
    assert.equal(put.init.headers["X-Client-Id"], String(live.clientId));
    assert.equal(put.init.headers["X-Store-Id"], live.storeId);
  });

  test("saveTagConfig: " + name + " chosen in another tab -> SETTINGS_CHANGED, nothing sent", async () => {
    const tabs = twoTabs();
    const srv = fakeServer(WITH_UNITS);
    const resolver = R.createResolver(tabs.settings, { fetch: srv.fetch, now: () => T0, onLine: true, sleep: async () => {} });
    const x = await resolver.loadTagConfig(1467, false, KNOWN);
    const g = await resolver.loadTagConfig(1467, true, KNOWN);
    change(tabs.other);
    assert.equal(resolver.tagContextCurrent(x.ctx), false);
    assert.equal(resolver.tagContextCurrent(g.ctx), false);
    assert.deepEqual(await resolver.saveTagConfig(1467, false, "temgap", unitNamed(x, "lốc"), x.ctx),
      refusedSave("SETTINGS_CHANGED", SETTINGS_CHANGED));
    const gr = await resolver.saveTagConfig(1467, true, "temgap", unitNamed(g, "lốc"), g.ctx);
    assert.equal(gr.errorCode, "SETTINGS_CHANGED");
    assert.equal(srv.count("clientSave") + srv.count("globalSave"), 0);
  });
}

test("saveTagConfig: key and store cleared since the load -> no key, nothing sent", async () => {
  const { resolver, srv, settings } = setup(FULL, WITH_UNITS);
  const x = await resolver.loadTagConfig(1467, false, KNOWN);
  settings.clear();
  assert.equal(resolver.tagContextCurrent(x.ctx), false);
  const r = await resolver.saveTagConfig(1467, false, "temgap", unitNamed(x, "lốc"), x.ctx);
  assert.equal(r.errorCode, "NO_KEY");
  assert.equal(r.uncertain, false);
  assert.equal(srv.count("clientSave"), 0);
});

test("saveTagConfig: without a context, or with another resolver's -> SETTINGS_CHANGED, nothing sent", async () => {
  const { resolver, srv } = setup(FULL, WITH_UNITS);
  const x = await resolver.loadTagConfig(1467, false, KNOWN);
  const other = setup(FULL, WITH_UNITS);
  const y = await other.resolver.loadTagConfig(1467, false, KNOWN);
  for (const ctx of [undefined, null, {}, y.ctx]) {
    assert.deepEqual(await resolver.saveTagConfig(1467, false, "temgap", unitNamed(x, "lốc"), ctx),
      refusedSave("SETTINGS_CHANGED", SETTINGS_CHANGED));
  }
  assert.deepEqual(await resolver.saveTagConfig(1467, false, "temgap", unitNamed(x, "lốc")),
    refusedSave("SETTINGS_CHANGED", SETTINGS_CHANGED));
  assert.equal(srv.count("clientSave"), 0);
});

test("saveTagConfig: SETTINGS_CHANGED leaves the cached configuration alone", async () => {
  const tabs = twoTabs();
  const srv = fakeServer(WITH_UNITS);
  const resolver = R.createResolver(tabs.settings, { fetch: srv.fetch, now: () => T0, onLine: true, sleep: async () => {} });
  await resolver.resolve("1467");
  const x = await resolver.loadTagConfig(1467, false, KNOWN);
  tabs.other.saveStore("s-2", "POS0013", "CIRCA B", 1); // same client: same cache entry
  const n = srv.count("clientTag");
  assert.equal((await resolver.saveTagConfig(1467, false, "temgap", unitNamed(x, "lốc"), x.ctx)).errorCode, "SETTINGS_CHANGED");
  assert.equal((await resolver.resolve("1467")).status, L.TEM_THUONG);
  assert.equal(srv.count("clientTag"), n);
});

test("saveTagConfig: Global is refused when the device is not on Client 1; nothing sent, cache kept", async () => {
  const { resolver, srv } = setup(Object.assign({}, FULL, { clientId: 2 }), WITH_UNITS);
  await resolver.resolve("1467");
  const g = await resolver.loadTagConfig(1467, true, KNOWN);
  assert.equal(g.reply.ok, true); // reading Global is allowed
  const n = srv.count("clientTag");
  const r = await resolver.saveTagConfig(1467, true, "temgap", unitNamed(g, "lốc"), g.ctx);
  assert.deepEqual(r, refusedSave("GLOBAL_NOT_ALLOWED", "Chỉ Client 1 được lưu cấu hình Global. Máy này đang ở Client 2."));
  assert.equal(srv.count("globalSave"), 0);
  await resolver.resolve("1467");
  assert.equal(srv.count("clientTag"), n);
  // The chain's own configuration still saves, for client 2.
  const c = await resolver.loadTagConfig(1467, false, KNOWN);
  assert.equal((await resolver.saveTagConfig(1467, false, "temgap", unitNamed(c, "lốc"), c.ctx)).ok, true);
  assert.equal(srv.calls.find((x) => x.kind === "clientSave").init.headers["X-Client-Id"], "2");
});

test("saveTagConfig: the PUT goes out with the settings read for the check, not a later read", async () => {
  const base = makeSettings(FULL);
  const s = Object.create(base);
  const srv = fakeServer(WITH_UNITS);
  const resolver = R.createResolver(s, { fetch: srv.fetch, now: () => T0, onLine: true, sleep: async () => {} });
  const x = await resolver.loadTagConfig(1467, false, KNOWN);
  let reads = 0;
  s.circaAuth = () => (reads++ === 0 ? base.circaAuth() : C.Auth.of({ key: "ck_u_test.other", storeId: "s-9", clientId: 7 }));
  const r = await resolver.saveTagConfig(1467, false, "temgap", unitNamed(x, "lốc"), x.ctx);
  assert.equal(r.ok, true);
  const put = srv.calls.find((c) => c.kind === "clientSave");
  assert.equal(put.init.headers.Authorization, "Bearer " + CK);
  assert.equal(put.init.headers["X-Store-Id"], "s-1");
  assert.equal(put.init.headers["X-Client-Id"], "1");
});

/** A 200 whose body sends its first bytes and never ends. */
function stalledBody() {
  return new Response(new ReadableStream({
    start(c) { c.enqueue(new TextEncoder().encode('{"success":')); },
  }), { status: 200 });
}

// The PUT may have reached Circa and its outcome is unknown: the product's cached configuration is dropped.
const UNCERTAIN_SAVES = [
  ["an HTML page with 200", false, { clientSave: () => ok("<html>login</html>") }],
  ["success without the saved item", false, { clientSave: () => ok('{"success":true}') }],
  ["the connection failed", false, { clientSave: offline }],
  ["no answer in time", false, { clientSave: () => new Promise(() => {}) }, { timeoutMs: 20 }],
  ["the body stalls after 200", false, { clientSave: () => stalledBody() }, { timeoutMs: 30 }],
  ["a 502 gateway page", false, { clientSave: () => status(502, "<html>Bad gateway</html>") }],
  ["Global, the connection failed", true, { globalSave: offline }],
];

for (const [name, global, overrides, extra] of UNCERTAIN_SAVES) {
  test("saveTagConfig may have saved (" + name + "): uncertain, and the product is read again", async () => {
    const { resolver, srv } = setup(FULL, Object.assign({}, WITH_UNITS, overrides), extra);
    await resolver.resolve("1467");
    const loaded = await resolver.loadTagConfig(1467, global, KNOWN);
    const n = srv.count("clientTag");
    const r = await resolver.saveTagConfig(1467, global, "temgap", unitNamed(loaded, "lốc"), loaded.ctx);
    assert.equal(r.ok, false);
    assert.equal(r.uncertain, true);
    assert.equal(r.value, null);
    assert.equal(srv.count(global ? "globalSave" : "clientSave"), 1);
    await resolver.resolve("1467");
    assert.equal(srv.count("clientTag"), n + 1);
  });
}

// Circa answered that it did not save, or nothing left the device: the cache is kept.
const CERTAIN_SAVES = [
  ["403 as pos and as admin", { clientSave: () => status(403, "{}") }, 2],
  ["400 with Circa's error", { clientSave: () => status(400, '{"success":false,"errors":[{"code":"INVALID","message":"Sai đơn vị"}]}') }, 1],
  ["500 with Circa's error", { clientSave: () => status(500, ERR_500) }, 1],
  ["success false on 200", { clientSave: () => ok('{"success":false,"errors":[{"code":"NOT_ALLOWED"}]}') }, 1],
];

for (const [name, overrides, puts] of CERTAIN_SAVES) {
  test("saveTagConfig not saved (" + name + "): not uncertain, the cache is kept", async () => {
    const { resolver, srv } = setup(FULL, Object.assign({}, WITH_UNITS, overrides));
    await resolver.resolve("1467");
    const loaded = await resolver.loadTagConfig(1467, false, KNOWN);
    const n = srv.count("clientTag");
    const r = await resolver.saveTagConfig(1467, false, "temgap", unitNamed(loaded, "lốc"), loaded.ctx);
    assert.equal(r.ok, false);
    assert.equal(r.uncertain, false);
    assert.equal(srv.count("clientSave"), puts);
    assert.equal((await resolver.resolve("1467")).status, L.TEM_THUONG);
    assert.equal(srv.count("clientTag"), n);
  });
}

test("saveTagConfig not saved (offline before sending): NO_NETWORK, not uncertain, the cache is kept", async () => {
  let online = true;
  const { resolver, srv } = setup(FULL, Object.assign({}, WITH_UNITS, { clientSave: offline }), { onLine: () => online });
  await resolver.resolve("1467");
  const loaded = await resolver.loadTagConfig(1467, false, KNOWN);
  const n = srv.count("clientTag");
  online = false;
  const r = await resolver.saveTagConfig(1467, false, "temgap", unitNamed(loaded, "lốc"), loaded.ctx);
  assert.equal(r.errorCode, "NO_NETWORK");
  assert.equal(r.uncertain, false);
  online = true;
  await resolver.resolve("1467");
  assert.equal(srv.count("clientTag"), n);
});

test("tagChanged drops that product's cached configuration, from Global or Client, for every client", async () => {
  const { resolver, srv, settings } = setup(FULL, {
    clientTag: (c) => ok(tagPid(c) === 1467 ? tagList(1467, "temthuong", "hộp", "CUSTOMER") : tagList(tagPid(c), null, null, "CUSTOMER")),
    globalTag: (c) => ok(tagList(tagPid(c), "temgap", "lốc", "GLOBAL")),
  });
  assert.equal((await resolver.resolve("1467")).tagSource, "Circa · Client 1");
  assert.equal((await resolver.resolve("2009922")).tagSource, "Circa · Global");
  settings.saveStore("s-1", "POS0012", "CIRCA LUMINA", 2);
  await resolver.resolve("2009922"); // cached for client 2 too
  settings.saveStore("s-1", "POS0012", "CIRCA LUMINA", 1);
  srv.reset();
  await resolver.resolve("1467");
  await resolver.resolve("2009922");
  await resolver.resolve("11467");
  assert.equal(srv.count("clientTag"), 1); // only 11467 was new

  resolver.tagChanged(2009922);
  await resolver.resolve("1467");
  assert.equal(srv.count("clientTag"), 1); // another product: still cached
  await resolver.resolve("2009922");
  assert.equal(srv.count("clientTag"), 2);
  settings.saveStore("s-1", "POS0012", "CIRCA LUMINA", 2);
  await resolver.resolve("2009922");
  assert.equal(srv.count("clientTag"), 3); // dropped for client 2 as well

  settings.saveStore("s-1", "POS0012", "CIRCA LUMINA", 1);
  resolver.tagChanged("1467");
  await resolver.resolve("11467");
  assert.equal(srv.count("clientTag"), 3); // 11467 is not 1467
  await resolver.resolve("1467");
  assert.equal(srv.count("clientTag"), 4);
  resolver.tagChanged(424242); // nothing cached: no effect
});

test("a tag answer in flight when the product was saved is not kept", async () => {
  const hold = gate();
  const { resolver, srv } = setup(FULL, Object.assign({}, WITH_UNITS, {
    clientTag: async (c) => {
      if (c.n === 1) await hold.p; // only the scan's read is held
      return ok(tagListUnits(tagPid(c), "temthuong", "hộp", "CUSTOMER"));
    },
  }));
  const pending = resolver.resolve("1467");
  await until(() => srv.count("clientTag") === 1);
  const loaded = await resolver.loadTagConfig(1467, false, KNOWN);
  assert.equal((await resolver.saveTagConfig(1467, false, "temgap", unitNamed(loaded, "lốc"), loaded.ctx)).ok, true);
  hold.open();
  assert.equal((await pending).status, L.TEM_THUONG); // what was read for that scan
  srv.handlers.clientTag = (c) => ok(tagList(tagPid(c), "temgap", "lốc", "CUSTOMER"));
  const next = await resolver.resolve("1467");
  assert.equal(srv.count("clientTag"), 3);
  assert.equal(next.status, L.TEM_GAP);
});

test("a tag read failing after the product was saved does not fall back to the answer from before the save", async () => {
  const { resolver, srv, clock } = setup();
  assert.equal((await resolver.resolve("1467")).status, L.TEM_THUONG);
  // Control: an old answer and a failing read -> the old answer.
  clock.t += R.TAG_TTL_MS + 1;
  srv.handlers.clientTag = () => status(500, ERR_500);
  assert.equal((await resolver.resolve("1467")).status, L.TEM_THUONG);
  assert.equal(srv.count("clientTag"), 2);

  clock.t += R.TAG_DOWN_MS + 1;
  const hold = gate();
  srv.handlers.clientTag = async () => {
    await hold.p;
    return status(500, ERR_500);
  };
  const pending = resolver.resolve("1467");
  await until(() => srv.count("clientTag") === 3);
  resolver.tagChanged(1467); // saved meanwhile
  hold.open();
  const r = await pending;
  assert.equal(r.status, L.TAG_UNKNOWN);
  assert.equal(r.warning, "Chưa lấy được loại tem từ Circa, quét lại. Circa lỗi HTTP 500: boom");
});

test("a Global read failing after the product was saved does not fall back to the answer from before the save", async () => {
  const { resolver, srv, clock } = setup(FULL, { clientTag: (c) => ok(tagList(tagPid(c), null, null, "CUSTOMER")) });
  assert.equal((await resolver.resolve("1467")).status, L.TEM_GAP); // from Global
  clock.t += R.TAG_TTL_MS + 1;
  const hold = gate();
  srv.handlers.globalTag = async () => {
    await hold.p;
    return offline();
  };
  const pending = resolver.resolve("1467");
  await until(() => srv.count("globalTag") === 2);
  resolver.tagChanged("1467");
  hold.open();
  assert.equal((await pending).status, L.TAG_UNKNOWN);
});

test("Global refused earlier: a chain read answering after the product was saved does not fall back to the answer from before", async () => {
  const { resolver, srv, clock } = setup(FULL, {
    clientTag: (c) => ok(tagPid(c) === 1467 ? tagList(1467, "temthuong", "hộp", "CUSTOMER") : tagList(tagPid(c), null, null, "CUSTOMER")),
    globalTag: () => status(403, "{}"),
  });
  assert.equal((await resolver.resolve("1467")).status, L.TEM_THUONG); // the chain's
  assert.equal((await resolver.resolve("1468")).status, L.TAG_UNKNOWN); // Global refused: skipped from now on
  const globalCalls = srv.count("globalTag");
  clock.t += R.TAG_TTL_MS + 1;
  const hold = gate();
  srv.handlers.clientTag = async (c) => {
    await hold.p;
    return ok(tagList(tagPid(c), null, null, "CUSTOMER")); // no tag type any more
  };
  const pending = resolver.resolve("1467");
  await until(() => srv.count("clientTag") === 3);
  resolver.tagChanged(1467);
  hold.open();
  const r = await pending;
  assert.equal(srv.count("globalTag"), globalCalls); // not asked while refused
  assert.equal(r.status, L.TAG_UNKNOWN);
});

test("a tag read failing after clearStockCache does not fall back to the answer cleared", async () => {
  const { resolver, srv, clock } = setup();
  assert.equal((await resolver.resolve("1467")).status, L.TEM_THUONG);
  clock.t += R.TAG_TTL_MS + 1;
  const hold = gate();
  srv.handlers.clientTag = async () => {
    await hold.p;
    return status(500, ERR_500);
  };
  const pending = resolver.resolve("1467");
  await until(() => srv.count("clientTag") === 2);
  resolver.clearStockCache();
  hold.open();
  assert.equal((await pending).status, L.TAG_UNKNOWN);
});

// ------------------------------------------------------------------ applyExtra / applyNw / applyParent / wantsParent

function scanned(status, extra) {
  const r = L.LookupResult(T0);
  r.productId = 1467;
  r.status = status;
  return Object.assign(r, extra || {});
}

function stockOf(storeId) {
  const s = C.Stock();
  s.storeId = storeId;
  return s;
}

test("applyExtra: stock, detail, error and the loading flag", () => {
  const settings = makeSettings(FULL);
  const r = scanned(L.TEM_THUONG, { stockLoading: true, stockError: "old" });
  const d = C.Detail();
  const s = stockOf("s-1");
  assert.equal(R.applyExtra(r, { stock: s, detail: d, error: null, tag: null }, settings), false);
  assert.equal(r.stock, s);
  assert.equal(r.detail, d);
  assert.equal(r.stockError, null);
  assert.equal(r.stockLoading, false);
  // A failed refresh keeps what was shown and says why.
  r.stockLoading = true;
  assert.equal(R.applyExtra(r, { stock: null, detail: null, error: "Circa lỗi HTTP 500", tag: null }, settings), false);
  assert.equal(r.stock, s);
  assert.equal(r.detail, d);
  assert.equal(r.stockError, "Circa lỗi HTTP 500");
  assert.equal(r.stockLoading, false);
  // Stock of another store is dropped, even one already on the result.
  settings.saveStore("s-2", "", "B", 1);
  R.applyExtra(r, { stock: null, detail: null, error: null, tag: null }, settings);
  assert.equal(r.stock, null);
});

test("applyExtra: a forced refresh that now has a tag type updates the card and drops the stale warning", () => {
  const settings = makeSettings(FULL);
  const g = C.parseTagConfigs(GLOBAL, true)[0];
  const stale = [
    "Product 1467 chưa cấu hình tem trên Circa.",
    "Chưa lấy được loại tem từ Circa, quét lại. Circa lỗi HTTP 500: boom",
    "Circa chưa cấu hình tem cho sản phẩm này; đang hiện theo dữ liệu local.",
  ];
  for (const w of stale) {
    const r = scanned(L.UNCONFIGURED, { warning: w });
    assert.equal(R.applyExtra(r, { stock: null, detail: null, error: null, tag: g }, settings), true, w);
    assert.equal(r.status, L.TEM_GAP);
    assert.equal(r.tagSource, "Circa · Global");
    assert.equal(r.rfidUnit, "lốc");
    assert.equal(r.warning, null, w);
  }
  const keep = scanned(L.TAG_UNKNOWN, { warning: "Một cảnh báo khác" });
  assert.equal(R.applyExtra(keep, { stock: null, detail: null, error: null, tag: g }, settings), true);
  assert.equal(keep.warning, "Một cảnh báo khác");
  // The client number of the label comes from the settings.
  settings.saveStore("s-1", "POS0012", "CIRCA LUMINA", 4);
  const c = C.parseTagConfigs(CLIENT, false)[0];
  const r = scanned(L.TEM_GAP);
  assert.equal(R.applyExtra(r, { stock: null, detail: null, error: null, tag: c }, settings), true);
  assert.equal(r.tagSource, "Circa · Client 4");
  assert.equal(r.status, L.TEM_THUONG);
});

test("applyExtra: a forced refresh where Circa now answers without a tag type", () => {
  const settings = makeSettings(FULL);
  const none = C.TagConfig();
  none.productId = 1467;
  const unknown = scanned(L.TAG_UNKNOWN, { warning: "Chưa lấy được loại tem từ Circa, quét lại." });
  assert.equal(R.applyExtra(unknown, { stock: null, detail: null, error: null, tag: none }, settings), true);
  assert.equal(unknown.status, L.UNCONFIGURED);
  assert.equal(unknown.warning, "Product 1467 chưa cấu hình tem trên Circa.");

  const tagged = scanned(L.TEM_GAP, { tagType: "temgap", rfidUnit: "lốc", tagSource: "Circa · Global" });
  assert.equal(R.applyExtra(tagged, { stock: null, detail: null, error: null, tag: none }, settings), true);
  assert.equal(tagged.status, L.UNCONFIGURED);
  assert.equal(tagged.tagType, null);
  assert.equal(tagged.rfidUnit, null);
  assert.equal(tagged.tagSource, null);
  assert.equal(tagged.warning, "Product 1467 chưa cấu hình tem trên Circa.");

  // Already unconfigured: nothing to change.
  const same = scanned(L.UNCONFIGURED, { warning: "Product 1467 chưa cấu hình tem trên Circa." });
  assert.equal(R.applyExtra(same, { stock: null, detail: null, error: null, tag: none }, settings), false);

  // Circa still not reachable (tag null): the card stays as it is.
  const still = scanned(L.TAG_UNKNOWN, { warning: "Chưa lấy được loại tem từ Circa, quét lại." });
  assert.equal(R.applyExtra(still, { stock: null, detail: null, error: "x", tag: null }, settings), false);
  assert.equal(still.status, L.TAG_UNKNOWN);
});

test("applyExtra: no tag change on a result without a product", () => {
  const settings = makeSettings(FULL);
  const g = C.parseTagConfigs(GLOBAL, true)[0];
  const err = L.LookupResult(T0);
  err.status = L.ERROR;
  assert.equal(R.applyExtra(err, { stock: null, detail: null, error: null, tag: g }, settings), false);
  assert.equal(err.status, L.ERROR);
  const cfg = L.LookupResult(T0);
  cfg.status = L.CONFIG;
  cfg.productId = 5;
  assert.equal(R.applyExtra(cfg, { stock: null, detail: null, error: null, tag: g }, settings), false);
  assert.equal(cfg.status, L.CONFIG);
});

test("applyNw: every branch", () => {
  const settings = makeSettings(FULL);
  const r = scanned(L.TEM_THUONG, { nwLoading: true, nwError: "old" });
  const s = NW.EpcStock();
  s.warehouseId = WH.toUpperCase(); // compared ignoring case
  R.applyNw(r, { stock: s, error: null, setup: false }, settings);
  assert.equal(r.nw, s);
  assert.equal(r.nwError, null);
  assert.equal(r.nwSetup, false);
  assert.equal(r.nwLoading, false);
  // A failed refresh keeps the count.
  R.applyNw(r, { stock: null, error: "Nextwaves lỗi HTTP 500", setup: false }, settings);
  assert.equal(r.nw, s);
  assert.equal(r.nwError, "Nextwaves lỗi HTTP 500");
  // Not configured: the count goes.
  R.applyNw(r, { stock: null, error: "chưa chọn kho", setup: true }, settings);
  assert.equal(r.nw, null);
  assert.equal(r.nwSetup, true);
  assert.equal(r.nwError, "chưa chọn kho");
  // Count of another warehouse.
  const other = NW.EpcStock();
  other.warehouseId = NW.WH_FLORITA;
  R.applyNw(r, { stock: other, error: null, setup: false }, settings);
  assert.equal(r.nw, null);
  assert.equal(r.nwSetup, false);
});

test("applyParent: every branch", () => {
  const r = L.LookupResult(T0);
  r.code = "1794363702000C11";
  r.parentLoading = true;
  const missing = NW.LabelRun();
  R.applyParent(r, { run: missing, error: null, setup: false });
  assert.equal(r.run, missing);
  assert.equal(r.parentQr, null);
  assert.equal(r.parentLoading, false);
  const found = NW.parseLabelRun(RUN, "1794363702000C11");
  R.applyParent(r, { run: found, error: null, setup: false });
  assert.equal(r.parentQr, "1792663313190C187");
  assert.equal(r.parentError, null);
  R.applyParent(r, { run: null, error: "Nextwaves lỗi HTTP 500", setup: false });
  assert.equal(r.run, found);
  assert.equal(r.parentQr, "1792663313190C187");
  assert.equal(r.parentError, "Nextwaves lỗi HTTP 500");
  R.applyParent(r, { run: null, error: "chưa có khóa Nextwaves", setup: true });
  assert.equal(r.parentError, "chưa có khóa Nextwaves");
});

test("wantsParent: the guard of MainActivity.loadParent", () => {
  const r = scanned(L.TEM_THUONG, { code: CODE });
  assert.equal(R.wantsParent(r, false), true);
  assert.equal(R.wantsParent(Object.assign({}, r, { code: null }), true), false); // typed product id
  assert.equal(R.wantsParent(Object.assign({}, r, { parentSelf: true }), true), false);
  assert.equal(R.wantsParent(Object.assign({}, r, { status: L.CONFIG }), true), false);
  assert.equal(R.wantsParent(Object.assign({}, r, { parentLoading: true }), true), false);
  const err = Object.assign({}, r, { status: L.ERROR, productId: -1 });
  assert.equal(R.wantsParent(err, false), false);
  assert.equal(R.wantsParent(err, true), true);
  // An error after the product was known (not possible today) still looks the parent up.
  assert.equal(R.wantsParent(Object.assign({}, r, { status: L.ERROR }), false), true);
  assert.equal(R.wantsParent(Object.assign({}, r, { status: L.TAG_UNKNOWN }), false), true);
});

// ------------------------------------------------------------------ products that get no RFID label

/** What createNoTag gives the resolver, with the list and the loaded flag set by the test. */
function fakeNoTag(ids, opts) {
  const o = Object.assign({ loaded: true }, opts || {});
  const n = {
    ids: new Set(ids), isLoaded: o.loaded, readyCalls: 0, dueCalls: 0, gate: o.gate || null,
    ready() { n.readyCalls++; return n.gate ? n.gate.p : Promise.resolve(); },
    refreshIfDue() { n.dueCalls++; },
    loaded() { return n.isLoaded; },
    contains(id) { return n.isLoaded && n.ids.has(Number(id)); },
    sourceLabel() { return "Danh sách không dán tem · cập nhật 15/12/2026"; },
  };
  return n;
}

test("NO_TAG: the constant is the Java one and is its own status", () => {
  assert.equal(L.NO_TAG, 9);
  const all = [L.TEM_THUONG, L.TEM_GAP, L.OTHER_TAG, L.UNCONFIGURED, L.NOT_IN_DATA, L.ERROR, L.CONFIG, L.TAG_UNKNOWN, L.NO_TAG];
  assert.equal(new Set(all).size, all.length);
  const r = scanned(L.NO_TAG);
  assert.equal(L.isTag(r), false);
  assert.equal(L.hasProduct(r), true, "stock, NW and the parent QR are still shown");
});

test("resolve: a product on the list is NO_TAG and Circa's tag configuration is not asked", async () => {
  const noTag = fakeNoTag([1467]);
  const { srv, resolver } = setup(undefined, undefined, { noTag });
  const r = await resolver.resolve(CODE_URL);
  assert.equal(r.status, L.NO_TAG);
  assert.equal(r.productId, 1467);
  assert.equal(r.tagType, null);
  assert.equal(r.rfidUnit, null);
  assert.equal(r.tagSource, "Danh sách không dán tem · cập nhật 15/12/2026");
  assert.equal(r.localTag, null);
  assert.equal(r.warning, null);
  assert.equal(r.code, CODE);
  assert.equal(r.sku, "CIRCA.MEK-VIT-001", "the QR lookup still fills the label fields");
  assert.equal(r.productName, "Vita c glucose mekophar (lốc/46 túi/24 viên)");
  assert.equal(srv.count("qr"), 1);
  assert.equal(srv.count("clientTag"), 0, "the list wins: nothing to ask");
  assert.equal(srv.count("globalTag"), 0);
  assert.equal(noTag.readyCalls, 1);
  assert.equal(noTag.dueCalls, 1, "every lookup lets the list refresh itself when it is old");
});

test("resolve: a typed product id on the list is NO_TAG without any call", async () => {
  const { srv, resolver } = setup(undefined, undefined, { noTag: fakeNoTag([16731]) });
  const r = await resolver.resolve("16731");
  assert.equal(r.status, L.NO_TAG);
  assert.equal(r.byProductId, true);
  assert.equal(r.productName, null, "the name comes with the product details");
  assert.equal(srv.calls.length, 0);
});

test("resolve: the list wins over a tag type Circa has, in either scope", async () => {
  // defaults(): the chain says tem thường, Global says tem gập.
  const { resolver } = setup(undefined, undefined, { noTag: fakeNoTag([1467]) });
  assert.equal((await resolver.resolve("1467")).status, L.NO_TAG);
  const plain = setup();
  assert.equal((await plain.resolver.resolve("1467")).status, L.TEM_THUONG, "without the list the same product is a tag");
});

test("resolve: a product not on the list is looked up as before", async () => {
  const noTag = fakeNoTag([16731]);
  const { srv, resolver } = setup(undefined, undefined, { noTag });
  const r = await resolver.resolve("1467");
  assert.equal(r.status, L.TEM_THUONG);
  assert.equal(r.tagSource, "Circa · Client 1");
  assert.equal(r.warning, null);
  assert.equal(srv.count("clientTag"), 1);
});

test("resolve: the first lookup waits for the first download of the list", async () => {
  const g = gate();
  const noTag = fakeNoTag([], { gate: g, loaded: false });
  const { srv, resolver } = setup(undefined, undefined, { noTag });
  let done = null;
  resolver.resolve("1467").then((r) => { done = r; });
  await tick();
  await tick();
  assert.equal(done, null, "still waiting for the list");
  assert.equal(srv.count("clientTag"), 0, "Circa is not asked for a tag type the list may overrule");
  noTag.ids.add(1467);
  noTag.isLoaded = true;
  g.open();
  await until(() => done !== null);
  assert.equal(done.status, L.NO_TAG);
  assert.equal(srv.count("clientTag"), 0);
});

test("resolve: without any list the result says so next to Circa's answer", async () => {
  const noTag = fakeNoTag([1467], { loaded: false });
  const { resolver } = setup(undefined, undefined, { noTag });
  const r = await resolver.resolve("1467");
  assert.equal(r.status, L.TEM_THUONG, "shown as Circa says, with a warning");
  assert.equal(r.warning, "Chưa tải được danh sách không dán tem.");
  assert.equal(R.NO_TAG_LIST_MISSING, "Chưa tải được danh sách không dán tem.");
  const un = setup(undefined, { clientTag: () => ok(NOT_FOUND_LIST), globalTag: () => ok(NOT_FOUND_LIST) }, { noTag });
  const u = await un.resolver.resolve("1467");
  assert.equal(u.status, L.UNCONFIGURED);
  assert.equal(u.warning, "Product 1467 chưa cấu hình tem trên Circa. Chưa tải được danh sách không dán tem.");
  const down = setup(undefined, { clientTag: offline, globalTag: offline }, { noTag });
  const d = await down.resolver.resolve("1467");
  assert.equal(d.status, L.TAG_UNKNOWN);
  assert.ok(d.warning.startsWith("Chưa lấy được loại tem từ Circa, quét lại."), d.warning);
  assert.ok(d.warning.endsWith(" Chưa tải được danh sách không dán tem."), d.warning);
});

test("resolve: a code no service knows fails as before, the list is not consulted", async () => {
  const noTag = fakeNoTag([1467]);
  const { resolver } = setup(undefined, { qr: () => status(500, ERR_500) }, { noTag });
  const r = await resolver.resolve(CODE_URL);
  assert.equal(r.status, L.ERROR);
  assert.equal(noTag.readyCalls, 0);
});

test("applyNoTag: clears what a tag type leaves behind", () => {
  const r = scanned(L.TEM_GAP, { tagType: "temgap", rfidUnit: "lốc", tagSource: "Circa · Global", localTag: "Tem thường · hộp", warning: "w" });
  R.applyNoTag(r, "Danh sách không dán tem · cập nhật 15/12/2026");
  assert.equal(r.status, L.NO_TAG);
  assert.equal(r.tagType, null);
  assert.equal(r.rfidUnit, null);
  assert.equal(r.localTag, null);
  assert.equal(r.warning, null);
  assert.equal(r.tagSource, "Danh sách không dán tem · cập nhật 15/12/2026");
});

test("applyExtra: a refresh never turns a NO_TAG result back into Circa's tag type", () => {
  const settings = makeSettings(FULL);
  const g = C.parseTagConfigs(GLOBAL, true)[0];
  const r = scanned(L.NO_TAG, { tagSource: "Danh sách không dán tem · cập nhật 15/12/2026" });
  const st = stockOf("s-1");
  assert.equal(R.applyExtra(r, { stock: st, detail: null, error: null, tag: g }, settings), false);
  assert.equal(r.status, L.NO_TAG);
  assert.equal(r.tagType, null);
  assert.equal(r.rfidUnit, null);
  assert.equal(r.tagSource, "Danh sách không dán tem · cập nhật 15/12/2026");
  assert.equal(r.stock, st, "the stock of the refresh is still applied");
  const none = C.TagConfig();
  none.productId = 1467;
  assert.equal(R.applyExtra(r, { stock: null, detail: null, error: null, tag: none }, settings), false);
  assert.equal(r.status, L.NO_TAG, "nor into CHƯA CẤU HÌNH");
});

test("tagLookup: a scanned code of a product on the list still opens that product", async () => {
  const { resolver } = setup(undefined, undefined, { noTag: fakeNoTag([1467]) });
  const ans = await resolver.tagLookup(CODE_URL);
  assert.equal(ans.kind, "product");
  assert.equal(ans.productId, 1467);
});

// ------------------------------------------------------------------ source rules

test("resolver.js uses browser APIs only, no em dash, LF endings", () => {
  const src = readFileSync(new URL("../js/resolver.js", import.meta.url), "utf8");
  assert.ok(!/\bBuffer\b|\bprocess\.|\brequire\(|from "node:/.test(src));
  assert.ok(!src.includes("\u2014"));
  assert.ok(!src.includes("\r\n"));
});
