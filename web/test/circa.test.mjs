// Tests for web/js/circa.js, ported from the JUnit tests of CircaClient
// (LogicTest, StockHistoryTest, TagConfigTest) plus tests of the fetch layer.
// Run: node --test web/test/circa.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import * as C from "../js/circa.js";

const DAY = 24 * 3600000;
const BASE = "https://api.v2.circa.vn";

// ------------------------------------------------------------ helpers

/** Fake fetch: each call takes the next handler (the last one repeats) and records url + init. */
function fakeFetch(...handlers) {
  const calls = [];
  const f = async (url, init) => {
    calls.push({ url, init });
    const h = handlers[Math.min(calls.length - 1, handlers.length - 1)];
    return h(url, init);
  };
  f.calls = calls;
  return f;
}

/** Handler answering with a fresh Response every time. */
function respond(status, body) {
  return () => new Response(body, { status });
}

function clock(...times) {
  let i = 0;
  return () => times[Math.min(i++, times.length - 1)];
}

const flush = () => new Promise((r) => setImmediate(r));

const AUTH = { key: "ck_u_test.SECRET", storeId: "s-1", clientId: 1, storeName: "Kho A" };

// ------------------------------------------------------------ LogicTest: Circa POS API parsing
// Shapes copied from real api.v2.circa.vn responses (15/11/2026), trimmed; store ids are fake.

const STORES_BODY = '{"success":true,"data":{"principal_id":"p","clients":[{"client_id":1,"name":"CIRCA",'
  + '"stores":['
  + '{"id":"s-2","code":"POS0084","name":"CIRCA KHO BẮC NINH","capabilities":[]},'
  + '{"id":"s-1","code":"POS0009","name":"CIRCA CENTRAL","capabilities":["inventory.view"]},'
  + '{"id":"s-3","code":"POS0010","name":"KHO TỔNG HUB LÝ THƯỜNG KIỆT"}]}]}}';

test("parsesCircaStoresSortedByName", () => {
  const stores = C.parseStores(STORES_BODY);
  assert.equal(stores.length, 3);
  assert.equal(stores[0].name, "CIRCA CENTRAL");
  assert.equal(stores[1].name, "CIRCA KHO BẮC NINH");
  assert.equal(stores[1].id, "s-2");
  assert.equal(stores[1].clientId, 1);
  assert.equal(C.label(stores[1]), "CIRCA KHO BẮC NINH (POS0084)");
});

const QR_BODY = '{"success":true,"data":{"product_id":1467,"product_name":"Vita c glucose mekophar (lốc/46 túi/24 viên)",'
  + '"sku":"CIRCA.MEK-VIT-001","lot":"25055KN","vat":5,"expired_date":"23-08-2027","unit_name":"túi",'
  + '"lot_detail":null,"retail_unit_detail":{"unit":"túi","convert_rate":24,"is_rfid_unit":false},'
  + '"image_urls":["https://cdn-gcs.thuocsi.vn/thuocsi-live/images/a","","http://insecure/b"]}}';

test("parsesCircaQrLookup", () => {
  const q = C.parseQr(QR_BODY);
  assert.equal(q.productId, 1467);
  assert.equal(q.sku, "CIRCA.MEK-VIT-001");
  assert.equal(q.lot, "25055KN");
  assert.equal(q.expiry, "23-08-2027");
  assert.equal(q.unit, "túi");
  // only https image urls are kept
  assert.equal(q.images.length, 1);

  const none = C.parseQr('{"success":true,"data":{"product_id":0,"lot_detail":null}}');
  assert.equal(none.productId, -1);
  assert.equal(none.lot, null);
});

const STOCK_1467 = '{"success":true,"data":{"list":['
  + '{"sku":"CIRCA.MEK-VIT-001","product_id":1467,"product_name":"Vita C","base_unit":"viên",'
  + '"on_hand_qty":3312,"available_qty":0,"seller_code":"CIRCA","items":[{"location_id":"l1",'
  + '"location_code":"WH-INBOUND","location_name":"Kho Inbound","on_hand_qty":3312,"details":['
  + '{"lot_date":"25074KN-181027","on_hand_qty":1104,"doc_code":"PO00060467","available_qty":1104},'
  + '{"lot_date":"25048KN-140727","on_hand_qty":2208,"doc_code":"PO00044608","available_qty":2208}]}]},'
  + '{"sku":"CIRCA.HXYV84FW","product_id":108439,"base_unit":"viên","on_hand_qty":180,"items":[]}'
  + '],"total":2,"limit":50,"page":1}}';

test("parsesCircaStockAndIgnoresOtherProducts", () => {
  const s = C.parseStock(STOCK_1467, 1467);
  assert.equal(s.skus.length, 1);
  assert.equal(s.onHand, 3312);
  assert.equal(s.baseUnit, "viên");
  const loc = s.skus[0].locations[0];
  assert.equal(loc.code, "WH-INBOUND");
  assert.equal(loc.lots.length, 2);
  assert.equal(loc.lots[1].doc, "PO00044608");

  const empty = C.parseStock('{"success":true,"data":{"list":[],"total":0}}', 14);
  assert.equal(empty.skus.length, 0);
  assert.equal(empty.onHand, 0);
});

const DETAIL_1467 = '{"success":true,"data":{"product_id":1467,"name":"Vita C Glucose Mekophar (Hộp/46 túi/24 viên)",'
  + '"volumes":"Hộp 46 túi x 24 viên ngậm","code":"MEK-VIT-001","registration_number":"893100929424",'
  + '"image_urls":["https://cdn-gcs.thuocsi.vn/thuocsi-live/images/x"],"skus":[],"retail_units":['
  + '{"unit":"hộp","base_unit":false,"convert_rate":1104,"is_rfid_unit":true},'
  + '{"unit":"túi","base_unit":false,"convert_rate":24,"is_rfid_unit":false},'
  + '{"unit":"viên","base_unit":true,"convert_rate":1,"is_rfid_unit":false}]}}';

test("convertsStockToTheRfidUnit", () => {
  const d = C.parseDetail(DETAIL_1467);
  assert.equal(d.volumes, "Hộp 46 túi x 24 viên ngậm");
  assert.equal(C.rfidUnit(d).name, "hộp");
  assert.equal(C.unit(d, "TÚI").rate, 24);
  assert.equal(d.images.length, 1);

  const s = C.Stock();
  s.baseUnit = "viên";
  s.onHand = 3312;
  assert.equal(C.stockLine(s, d, "hộp"), "3.312 viên = 3 hộp");
  assert.equal(C.stockLine(s, d, "túi"), "3.312 viên = 138 túi");
  s.onHand = 1656;
  assert.equal(C.stockLine(s, d, "hộp"), "1.656 viên ≈ 1,5 hộp");
  // no details yet / unit unknown: base unit only
  assert.equal(C.stockLine(s, null, "hộp"), "1.656 viên");
  assert.equal(C.stockLine(s, d, "thùng"), "1.656 viên ≈ 1,5 hộp"); // falls back to Circa's RFID unit
  const none = C.Stock(); // product not in this store: no SKU, no base unit
  assert.equal(C.stockLine(none, d, "hộp"), "0");
  // a few loose units of a big box must not read as "≈ 0 hộp" (= out of stock)
  s.onHand = 30;
  assert.equal(C.stockLine(s, d, "hộp"), "30 viên (< 0,1 hộp)");
  s.onHand = 24;
  assert.equal(C.stockLine(s, d, "túi"), "24 viên = 1 túi");
  // stock counted in the RFID unit itself: nothing to convert
  s.baseUnit = "hộp";
  s.onHand = 5;
  assert.equal(C.stockLine(s, d, "hộp"), "5 hộp");

  assert.equal(C.qty(0), "0");
  assert.equal(C.qty(1234567), "1.234.567");
  assert.equal(C.qty(1234.5), "1.234,5");
  assert.equal(C.qty(2.96), "3");
});

test("explainsCircaErrors", () => {
  const auth = C.Reply();
  C.describeError(401, '{"success":false,"errors":[{"code":"invalid_token",'
    + '"localized_message":{"text":"Token sai"},"message":"Token sai","status":"UNAUTHENTICATED"}]}', auth);
  assert.equal(auth.ok, false);
  assert.equal(auth.errorCode, "invalid_token");
  assert.ok(auth.message.includes("Khóa API Circa sai"));

  const unknown = C.Reply();
  C.describeError(500, '{"success":false,"errors":[{"code":"UNKNOWN",'
    + '"message":"Hệ thống gặp lỗi, vui lòng thử lại sau","status":"UNKNOWN"}]}', unknown);
  assert.equal(unknown.errorCode, "UNKNOWN");
  assert.ok(unknown.message.includes("HTTP 500"));

  const html = C.Reply();
  C.describeError(502, "<html>Bad gateway</html>", html);
  assert.equal(html.errorCode, "HTTP_502");
});

test("buildsTheStockQueryWithAnExactProductFilter", () => {
  const p = C.stockPath("store-1", 1467);
  assert.ok(p.startsWith("/v1/inventory/admin/stock/search?query="), p);
  // "product_id" is silently ignored by the API; "product_ids" filters exactly.
  assert.ok(p.includes("product_ids%3D1467"), p);
  assert.ok(p.includes("pos_id%3Dstore-1"), p);
  assert.equal(C.enc("1764138802830C35"), "1764138802830C35");
  assert.equal(C.enc("a b/c"), "a%20b%2Fc");
});

/** The key ends up in an HTTP header: a pasted newline or non-ASCII char would throw there. */
test("sanitizesTheCircaKey (headerSafe part of sanitizesTheCircaKeyAndSettingsQrFields)", () => {
  assert.equal(C.headerSafe("  ck_u_abc\r\n"), "ck_u_abc");
  assert.equal(C.headerSafe("ck_u_​abc\t"), "ck_u_abc");
  assert.equal(C.headerSafe("ck_u_ábc"), "ck_u_bc"); // non-ASCII dropped, not sent
  assert.equal(C.headerSafe(null), "");
  assert.equal(C.headerSafe("Bearer x"), "Bearer x");
});

test("namesTheServiceInNetworkErrors", () => {
  const timeout = Object.assign(new Error("timeout"), { name: "TimeoutError" });
  const slow = C.Reply();
  C.describeFailure(timeout, "api.v2.circa.vn", "Circa", slow);
  assert.equal(slow.errorCode, "TIMEOUT");
  assert.ok(slow.message.startsWith("Circa không phản hồi kịp"), slow.message);

  const old = C.Reply();
  C.describeFailure(timeout, "h", "API", old);
  assert.ok(old.message.startsWith("API không phản hồi kịp"), old.message);
});

/** What the PDA showed with Wi-Fi off: the failure must read as "no internet". */
test("explainsNetworkFailures (browser equivalents of the Java exceptions)", () => {
  assert.equal(C.hostOf("https://open-apis.buymed.com"), "open-apis.buymed.com");
  assert.equal(C.hostOf("not a url"), "not a url");

  // Browsers report DNS / refused / TLS failures all as one TypeError; offline is told by navigator.onLine.
  const dns = C.Reply();
  C.describeFailure(new TypeError("Failed to fetch"), "open-apis.buymed.com", "API", dns, false);
  assert.equal(dns.ok, false);
  assert.equal(dns.networkError, true);
  assert.equal(dns.errorCode, "NO_NETWORK");
  assert.ok(dns.message.includes("chưa có Internet"));
  assert.ok(dns.message.includes("open-apis.buymed.com"));

  const slow = C.Reply();
  C.describeFailure(Object.assign(new Error("x"), { name: "AbortError" }), "h", "API", slow);
  assert.equal(slow.errorCode, "TIMEOUT");

  const refused = C.Reply();
  C.describeFailure(new TypeError("Load failed"), "h", "API", refused, true);
  assert.equal(refused.errorCode, "CONNECT");

  // Failing while reading the body after an HTTP status is not a connectivity problem.
  const body = C.Reply();
  body.http = 502;
  C.describeFailure(new TypeError("reset"), "h", "API", body, false);
  assert.equal(body.errorCode, "NETWORK");
  assert.equal(body.networkError, false);
});

// ------------------------------------------------------------ StockHistoryTest

test("splitsLotNumberAndExpiry", () => {
  assert.equal(C.splitLot("429457-080930")[0], "429457");
  assert.equal(C.splitLot("429457-080930")[1], "08/09/2030");
  assert.equal(C.splitLot("25074KN-181027")[0], "25074KN");
  assert.equal(C.splitLot("25074KN-181027")[1], "18/10/2027");
  // A dash inside the lot number: only the last 6-digit part is the date.
  assert.equal(C.splitLot("AB-12-010128")[0], "AB-12");
  assert.equal(C.splitLot("AB-12-010128")[1], "01/01/2028");
  // Not a date: keep the text as the lot, no expiry.
  assert.equal(C.splitLot("LOT-2024")[0], "LOT-2024");
  assert.equal(C.splitLot("LOT-2024")[1], null);
  assert.equal(C.splitLot("X-991399")[0], "X-991399");
  assert.equal(C.splitLot("X-991399")[1], null);
  assert.equal(C.splitLot("NOLOT")[0], "NOLOT");
  assert.equal(C.splitLot(null)[0], null);
  assert.equal(C.splitLot(null)[1], null);
});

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

test("listsLotsNearestExpiryFirst", () => {
  const s = C.parseStock(STOCK_4751, 4751);
  assert.equal(s.skus[0].sellerCode, "CIRCA");
  assert.equal(s.skus[1].sellerCode, null);
  const first = s.skus[0].locations[0].lots[0];
  assert.equal(first.lot, "429457-080930");
  assert.equal(first.number, "429457");
  assert.equal(first.expiry, "08/09/2030");

  const rows = C.lotRows(s);
  // The empty lot is left out; the lot without a date goes last.
  assert.equal(rows.length, 3);
  assert.equal(rows[0].lot, "416797");
  assert.equal(rows[0].expiry, "14/03/2030");
  assert.equal(rows[0].sku, "CIRCA.AAA-001");
  assert.equal(rows[0].location, "General");
  assert.equal(rows[0].onHand, 9);
  assert.equal(rows[1].lot, "429457");
  assert.equal(rows[2].lot, "NODATE");
  assert.equal(rows[2].expiry, null);
  assert.equal(rows[2].sku, "OTHER.BBB-002");

  assert.equal(C.lotRows(null).length, 0);
  assert.equal(C.lotRows(C.parseStock('{"success":true,"data":{"list":[]}}', 1)).length, 0);
});

test("asksTheHistoryOfEverySellerOfTheProduct", () => {
  const s = C.parseStock(STOCK_4751, 4751);
  // seller_code when Circa sends it, otherwise the prefix of the SKU code.
  assert.deepEqual(C.sellers(s), ["CIRCA", "OTHER"]);
  const none = C.parseStock('{"success":true,"data":{"list":[]}}', 1);
  assert.equal(C.sellers(none).length, 1);
  assert.equal(C.sellers(none)[0], "");
});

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
  + move("2026-11-11T07:49:18.368567Z", "PURCHASE_ORDER", "INCREASE", 20, "429457-080930", "Kho Inbound", "GR1", "PO2") + ","
  + move("2026-11-07T07:07:01.655045Z", "TRANSFER_OUT", "DECREASE", 30, "421322-220530", "General", "TRF1", "PO1") + ","
  + move("2026-11-05T01:00:00Z", "SOMETHING_NEW", "INCREASE", 2, "421322-220530", "General", "ADJ1", "PO1") + ","
  + move("2026-11-04T01:00:00Z", "STOCK_CHECK", "NEUTRAL", 7, "421322-220530", "General", "CHK1", "PO1") + ","
  + move("2026-04-28T11:07:32.698845Z", "SALE_ORDERED", "DECREASE", 10, "416797-140330", "General", "DHC1", "PO1") + ","
  + '{"id":"other","product_id":999,"base_quantity":5,"type":"SALE_ORDERED",'
  + '"created_at":"2026-11-10T00:00:00Z","quantity_change_direction":"DECREASE"},'
  + '{"id":"nodate","product_id":4751,"base_quantity":5,"type":"SALE_ORDERED",'
  + '"quantity_change_direction":"DECREASE"}'
  + ']}}';

test("parsesHistoryRows", () => {
  const h = C.parseHistory(HISTORY, 4751);
  // Another product's row and a row without a time are dropped.
  assert.equal(h.moves.length, 7);
  const m = h.moves[0];
  assert.equal(m.type, "COMPLETED_PURCHASE_ORDER");
  assert.equal(m.sign, -1);
  assert.equal(m.qty, 20);
  assert.equal(C.signed(m), -20);
  assert.equal(m.lot, "429457");
  assert.equal(m.expiry, "08/09/2030");
  assert.equal(m.location, "Kho Inbound");
  assert.equal(m.ref, "PUT1");
  assert.equal(m.doc, "PO2");
  assert.equal(m.sku, "CIRCA.AAA-001");
  assert.equal(m.time, C.parseIso("2026-11-11T07:49:22.833Z"));
  assert.equal(h.moves[5].sign, 0);

  assert.equal(C.parseHistory('{"success":true,"data":{"allocations":[]}}', 1).moves.length, 0);
  assert.equal(C.parseHistory('{"success":true,"data":{}}', 1).moves.length, 0);
});

test("readsIsoTimes", () => {
  // 2026-11-11T07:49:22Z
  const base = 1794383362000;
  assert.equal(C.parseIso("2026-11-11T07:49:22Z"), base);
  assert.equal(C.parseIso("2026-11-11T07:49:22.833965Z"), base + 833);
  assert.equal(C.parseIso("2026-11-11T07:49:22.5Z"), base + 500);
  assert.equal(C.parseIso("2026-11-11T14:49:22+07:00"), base);
  assert.equal(C.parseIso("2026-11-11T05:49:22.000-02:00"), base);
  assert.equal(C.parseIso(null), 0);
  assert.equal(C.parseIso("hôm qua"), 0);
  assert.equal(C.parseIso("2026-11-11"), 0);
});

test("summarisesTheLastThirtyDays", () => {
  const h = C.parseHistory(HISTORY, 4751);
  h.onHandNow = 29;
  const now = C.parseIso("2026-11-22T10:00:00Z");
  const v = C.historyView(h, now, 30);
  // The April sale is outside the window.
  assert.equal(v.moves.length, 6);
  assert.equal(v.from, now - 30 * DAY);
  assert.equal(v.to, now);
  // Newest first.
  assert.ok(v.moves[0].time >= v.moves[1].time);
  assert.equal(v.moves[5].type, "STOCK_CHECK");
  // In: PO 20 + the unknown type 2. Out: transfer 30. Inbound -> shelf nets to zero.
  assert.equal(v.in, 22);
  assert.equal(v.out, 30);
  assert.equal(v.internalNet, 0);
  assert.equal(v.closing, 29);
  assert.equal(v.opening, 37);
  assert.ok(Math.abs(v.closing - (v.opening + v.in - v.out + v.internalNet)) <= 1e-9);

  // One day back: nothing happened, opening = closing.
  const quiet = C.historyView(h, now, 1);
  assert.equal(quiet.moves.length, 0);
  assert.equal(quiet.opening, 29);
  assert.equal(quiet.in, 0);

  // A half-logged internal move shows up instead of silently bending the totals.
  const broken = C.parseHistory('{"success":true,"data":{"allocations":['
    + move("2026-11-20T00:00:00Z", "COMPLETED_PUT", "INCREASE", 4, "1-010130", "General", "PUT", "PO") + "]}}", 4751);
  broken.onHandNow = 10;
  const b = C.historyView(broken, now, 30);
  assert.equal(b.internalNet, 4);
  assert.equal(b.opening, 6);
  assert.equal(b.in, 0);
});

test("namesMovementTypes", () => {
  assert.equal(C.moveLabel("SALE_ORDERED"), "Bán hàng");
  assert.equal(C.moveLabel("PURCHASE_ORDER"), "Nhận hàng PO");
  assert.equal(C.moveLabel("COMPLETED_PUT"), "Cất lên kệ");
  assert.equal(C.moveLabel("SOMETHING_NEW"), "SOMETHING_NEW");
  assert.equal(C.moveLabel(null), "Không rõ loại");
  assert.equal(C.isInternal("TRANSFER_LOCATION_OUT"), true);
  assert.equal(C.isInternal("COMPLETED_TRANSFER_IN"), true);
  assert.equal(C.isInternal("TRANSFER_OUT"), false);
  assert.equal(C.isInternal("SOMETHING_NEW"), false);
  assert.equal(C.isInternal(null), false);
  assert.equal(C.signedQty(20), "+20");
  assert.equal(C.signedQty(-1250), "-1.250");
  assert.equal(C.signedQty(2.5), "+2,5");
  assert.equal(C.signedQty(0), "0");
});

// ------------------------------------------------------------ TagConfigTest (read side)

function unitJson(id, name, master, code, rate, base, rfid) {
  // Java appends a double: 4 -> "4.0"; JSON reads both the same.
  return '{"id":"' + id + '","unit":"' + name + '","base_unit":' + base + ',"convert_rate":' + rate.toFixed(1)
    + ',"code":"' + code + '","master_unit_code":"' + master + '","status":"ACTIVE",'
    + '"is_rfid_unit":' + rfid + "}";
}

/** Global list: units in "rfid_unit_options", ids differ from the chain's units. */
const GLOBAL = '{"success":true,"data":{"items":[{"product_id":2009922,'
  + '"type_tag":"temgap","configured":true,"rfid_unit_code":"lot","rfid_unit_name":"lốc",'
  + '"rfid_config_scope":"GLOBAL","retail_units":[],"rfid_unit_options":['
  + unitJson("63adcb41", "lốc", "lot", "", 4, false, true) + ","
  + unitJson("bcbf7663", "hộp", "box", "", 1, true, false) + "]}]}}";

/** Chain list: units in "retail_units". */
const CLIENT = '{"success":true,"data":{"items":[{"product_id":2009922,'
  + '"type_tag":"temthuong","configured":true,"rfid_unit_code":"box","rfid_unit_name":"hộp",'
  + '"rfid_config_scope":"CUSTOMER","retail_units":['
  + unitJson("d99933d6", "hộp", "box", "QwuBYMCJb", 1, true, true) + ","
  + unitJson("657207f9", "lốc", "lot", "EBhVqLvUf", 4, false, false) + ","
  + '{"id":"old","unit":"thùng","convert_rate":24,"status":"INACTIVE"}'
  + '],"rfid_unit_options":[]}]}}';

test("parsesTheGlobalConfiguration", () => {
  const all = C.parseTagConfigs(GLOBAL, true);
  assert.equal(all.length, 1);
  const c = all[0];
  assert.equal(c.productId, 2009922);
  assert.equal(c.typeTag, "temgap");
  assert.equal(c.configured, true);
  assert.equal(C.hasTag(c), true);
  assert.equal(C.fromGlobal(c), true);
  assert.equal(C.unitLabel(c), "lốc");
  // Smallest unit first.
  assert.equal(c.units.length, 2);
  assert.equal(c.units[0].name, "hộp");
  assert.equal(c.units[0].base, true);
  assert.equal(c.units[1].name, "lốc");
  assert.equal(c.units[1].code, "lot");
  assert.equal(C.selectedUnit(c), c.units[1]);
});

test("parsesTheChainConfiguration", () => {
  const c = C.parseTagConfigs(CLIENT, false)[0];
  assert.equal(c.typeTag, "temthuong");
  assert.equal(C.fromGlobal(c), false);
  // The inactive unit is not offered.
  assert.equal(c.units.length, 2);
  assert.equal(C.selectedUnit(c).id, "d99933d6");
  assert.equal(C.selectedUnit(c).code, "box");
});

test("readsAnUnconfiguredProductAndAnEmptyList", () => {
  const none = '{"success":true,"data":{"items":[{"product_id":7,"type_tag":"","configured":false,'
    + '"rfid_unit_code":"","rfid_unit_name":"","retail_units":['
    + unitJson("u1", "hộp", "box", "", 1, true, false) + "]}]}}";
  const c = C.parseTagConfigs(none, false)[0];
  assert.equal(c.typeTag, null);
  assert.equal(C.hasTag(c), false);
  assert.equal(c.configured, false);
  assert.equal(C.selectedUnit(c), null);
  assert.equal(C.unitLabel(c), null);
  assert.equal(c.units.length, 1);
  assert.equal(C.tagLine(c.typeTag, C.unitLabel(c)), "Chưa cấu hình");
  assert.equal(C.parseTagConfigs('{"success":true,"data":{"items":[]}}', true).length, 0);
  assert.equal(C.parseTagConfigs('{"success":true,"data":{}}', true).length, 0);
  // The chain list answering with the inherited global configuration.
  const inherited = '{"success":true,"data":{"items":[{"product_id":7,"type_tag":"temgap",'
    + '"rfid_unit_name":"lốc","rfid_config_scope":"GLOBAL","retail_units":[]}]}}';
  const g = C.parseTagConfigs(inherited, false)[0];
  assert.equal(C.hasTag(g), true);
  assert.equal(C.fromGlobal(g), true);
  assert.equal(C.unitLabel(g), "lốc");
});

test("normalizesTagSpellings", () => {
  assert.equal(C.normalizeTag(" TemThuong "), "temthuong");
  assert.equal(C.normalizeTag("Tem thường"), "temthuong");
  assert.equal(C.normalizeTag("1"), "temgap");
  assert.equal(C.normalizeTag("tem gập"), "temgap");
  assert.equal(C.normalizeTag(""), null);
  assert.equal(C.normalizeTag(null), null);
  assert.equal(C.normalizeTag("TemKhac"), "temkhac");
  assert.equal(C.tagLabel("temthuong"), "Tem thường");
  assert.equal(C.tagLine("temgap", "lốc"), "Tem gập · lốc");
  assert.equal(C.tagLine("temgap", null), "Tem gập");
});

test("tagListPath (read part of buildsTheSaveCallsLikeTheAdminPage)", () => {
  assert.equal(C.tagListPath(true), "/v1/product/admin/rfid-tag-types/list");
  assert.equal(C.tagListPath(false), "/v1/product/admin/client-rfid-tag-types/list");
});

test("describesUnits (unitNote part of describesUnitsAndChanges)", () => {
  const g = C.parseTagConfigs(GLOBAL, true)[0];
  const hop = g.units[0], loc = g.units[1];
  assert.equal(C.unitNote(hop, g.units), "đơn vị nhỏ nhất");
  assert.equal(C.unitNote(loc, g.units), "1 lốc = 4 hộp");
  assert.equal(C.unitNote(null, g.units), "");
});

test("theChainConfigurationWinsOverGlobal", () => {
  const g = C.parseTagConfigs(GLOBAL, true)[0];
  const c = C.parseTagConfigs(CLIENT, false)[0];
  const none = C.TagConfig();
  assert.equal(C.effective(c, g), c);
  assert.equal(C.effective(none, g), g);
  assert.equal(C.effective(null, g), g);
  assert.equal(C.effective(c, null), c);
  assert.equal(C.effective(none, none), null);
  assert.equal(C.effective(null, null), null);
});

// ------------------------------------------------------------ JS-only checks of the pure helpers

test("qty rounds half to even like Java Math.rint, never prints -0", () => {
  assert.equal(C.qty(1.25), "1,2"); // 12.5 -> 12
  assert.equal(C.qty(0.25), "0,2");
  assert.equal(C.qty(0.35), "0,4"); // 3.5 -> 4
  assert.equal(C.qty(-0.04), "0");
  assert.equal(C.qty(-1250), "-1.250");
  assert.equal(C.qty(-2.5), "-2,5");
  assert.equal(C.qty(999.95), "1.000"); // 9999.5 -> 10000
  assert.equal(C.qty(12345678.9), "12.345.678,9");
});

test("enc encodes like Java URLEncoder (+ as %20)", () => {
  assert.equal(C.enc("pos_id=s-1,product_ids=1467,include_negative_qty=true,"),
    "pos_id%3Ds-1%2Cproduct_ids%3D1467%2Cinclude_negative_qty%3Dtrue%2C");
  assert.equal(C.enc("a!b'c(d)e~f*g.h-i_j"), "a%21b%27c%28d%29e%7Ef*g.h-i_j");
  assert.equal(C.enc("hộp"), "h%E1%BB%99p");
  assert.equal(C.enc(null), "");
  assert.equal(C.enc("a\uD800b"), "a%3Fb"); // lone surrogate -> "?" like Java
});

test("stockPath is exactly what the Java builds", () => {
  assert.equal(C.stockPath("s-1", 1467),
    "/v1/inventory/admin/stock/search?query=pos_id%3Ds-1%2Cproduct_ids%3D1467%2Cinclude_negative_qty%3Dtrue%2C&limit=50&page=1");
});

test("describeError wording for every status, word for word", () => {
  const cases = [
    [401, "{}", "HTTP_401", "Khóa API Circa sai hoặc đã hết hạn. Mở lại link cài đặt do quản lý gửi."],
    [400, '{"errors":[{"code":"INVALID_TOKEN","message":"x"}]}', "INVALID_TOKEN",
      "Khóa API Circa sai hoặc đã hết hạn. Mở lại link cài đặt do quản lý gửi."],
    [403, "", "HTTP_403", "Khóa API Circa không có quyền với kho này. Chọn kho khác hoặc xin cấp quyền."],
    [429, "<html></html>", "HTTP_429", "Circa đang giới hạn số lần gọi. Đợi vài giây rồi quét lại."],
    [500, '{"success":false,"errors":[{"code":"UNKNOWN","message":"Hệ thống gặp lỗi, vui lòng thử lại sau"}]}',
      "UNKNOWN", "Circa lỗi HTTP 500: Hệ thống gặp lỗi, vui lòng thử lại sau"],
    [502, "<html>Bad gateway</html>", "HTTP_502", "Circa lỗi HTTP 502"],
    [200, '{"success":false}', "HTTP_200", "Circa lỗi HTTP 200"],
    [0, "", "HTTP_0", "Circa lỗi "],
  ];
  for (const [http, text, code, msg] of cases) {
    const r = C.Reply();
    r.ok = true;
    C.describeError(http, text, r);
    assert.equal(r.ok, false);
    assert.equal(r.errorCode, code, String(http));
    assert.equal(r.message, msg, String(http));
  }
});

test("describeFailure wording, word for word", () => {
  const r1 = C.Reply();
  C.describeFailure(new TypeError("Failed to fetch"), "api.v2.circa.vn", "Circa", r1, false);
  assert.equal(r1.message, "Máy chưa có Internet: không tìm thấy máy chủ api.v2.circa.vn. Kiểm tra Wi-Fi / 4G rồi quét lại.");
  const r2 = C.Reply();
  C.describeFailure(new TypeError("Failed to fetch"), "api.v2.circa.vn", "Circa", r2, true);
  assert.equal(r2.message, "Không kết nối được tới api.v2.circa.vn. Mạng Wi-Fi có thể đang chặn, thử Wi-Fi khác hoặc 4G.");
  assert.equal(r2.networkError, true);
  const r3 = C.Reply();
  C.describeFailure(Object.assign(new Error("t"), { name: "TimeoutError" }), "api.v2.circa.vn", "Circa", r3);
  assert.equal(r3.message, "Circa không phản hồi kịp (mạng yếu hoặc máy chủ chậm). Quét lại sau.");
  const r4 = C.Reply();
  r4.http = 200;
  C.describeFailure(new Error("reset"), "api.v2.circa.vn", "Circa", r4);
  assert.equal(r4.errorCode, "NETWORK");
  assert.equal(r4.message, "Không gọi được Circa: reset");
});

test("Auth: constructor defaults, Auth.of sanitises the key like Settings", () => {
  assert.deepEqual(C.Auth(null, null, 0, null), { header: "", storeId: "", clientId: 1, storeName: "" });
  assert.deepEqual(new C.Auth("Bearer k", "s", 7, "Kho"), { header: "Bearer k", storeId: "s", clientId: 7, storeName: "Kho" });
  const a = C.Auth.of({ key: "  ck_u_abc​\r\n", storeId: " s-1\n", clientId: 3, storeName: " Kho A " });
  assert.deepEqual(a, { header: "Bearer ck_u_abc", storeId: "s-1", clientId: 3, storeName: "Kho A" });
  assert.equal(C.circaAuthorizationHeader("Bearer x"), "Bearer x");
  assert.equal(C.circaAuthorizationHeader(""), "");
  assert.equal(C.circaAuthorizationHeader(null), "");
});

test("label, rfidUnit, unit, selectedUnit fallbacks", () => {
  const st = C.Store();
  st.name = "Kho";
  assert.equal(C.label(st), "Kho");
  st.code = "";
  assert.equal(C.label(st), "Kho");
  const d = C.parseDetail('{"success":true,"data":{"retail_units":[{"unit":"viên","base_unit":true,"convert_rate":1}]}}');
  assert.equal(C.rfidUnit(d), null);
  assert.equal(C.unit(d, " VIÊN "), d.units[0]);
  assert.equal(C.unit(d, null), null);
  assert.equal(d.productId, -1);
  // selectedUnit falls back to the unit named like unitName
  const c = C.TagConfig();
  c.unitName = "HỘP";
  const u = C.TagUnit();
  u.name = "hộp";
  c.units.push(u);
  assert.equal(C.selectedUnit(c), u);
  assert.equal(C.unitLabel(c), "HỘP");
});

// ------------------------------------------------------------ fetch layer

function header(call, name) {
  return call.init.headers[name];
}

test("stores: GET /v1/authz/me with the four Circa headers", async () => {
  const f = fakeFetch(respond(200, STORES_BODY));
  const r = await C.stores(AUTH, { fetch: f, now: clock(1000, 1250) });
  assert.equal(r.ok, true);
  assert.equal(r.http, 200);
  assert.equal(r.elapsedMs, 250);
  assert.equal(r.errorCode, null);
  assert.equal(r.networkError, false);
  assert.deepEqual(r.value.map((s) => s.id), ["s-1", "s-2", "s-3"]);
  assert.equal(f.calls.length, 1);
  const c = f.calls[0];
  assert.equal(c.url, BASE + "/v1/authz/me");
  assert.equal(c.init.method, "GET");
  assert.equal(c.init.body, undefined);
  assert.deepEqual(c.init.headers, {
    "Accept": "application/json",
    "Authorization": "Bearer ck_u_test.SECRET",
    "X-Circa-App": "pos",
    "X-Client-Id": "1",
    "X-Store-Id": "s-1",
  });
  assert.ok(c.init.signal, "an AbortSignal is passed");
});

test("no X-Store-Id header when no store is chosen; header given as is", async () => {
  const f = fakeFetch(respond(200, STORES_BODY));
  await C.stores({ header: "Bearer zz", storeId: "", clientId: 0 }, { fetch: f });
  assert.equal("X-Store-Id" in f.calls[0].init.headers, false);
  assert.equal(header(f.calls[0], "Authorization"), "Bearer zz");
  assert.equal(header(f.calls[0], "X-Client-Id"), "1");
});

test("a header value with a character the HTTP stack rejects: BAD_REQUEST, nothing sent", async () => {
  const f = fakeFetch(respond(200, STORES_BODY));
  const r = await C.stores({ header: "Bearer ck_u_á", storeId: "s-1" }, { fetch: f });
  assert.equal(f.calls.length, 0);
  assert.equal(r.ok, false);
  assert.equal(r.errorCode, "BAD_REQUEST");
  assert.equal(r.message, "Khóa API Circa hoặc mã kho có ký tự không hợp lệ. Mở lại link cài đặt do quản lý gửi.");
  const r2 = await C.stores({ header: "Bearer x", storeId: "s-1\n" }, { fetch: f });
  assert.equal(r2.errorCode, "BAD_REQUEST");
  assert.equal(f.calls.length, 0);
});

test("qr: encoded store id and code; value parsed", async () => {
  const f = fakeFetch(respond(200, QR_BODY));
  const r = await C.qr({ key: "k", storeId: "s 1", clientId: 2 }, "a b/c", { fetch: f });
  assert.equal(f.calls[0].url, BASE + "/v1/pos/s%201/qr/a%20b%2Fc");
  assert.equal(header(f.calls[0], "X-Store-Id"), "s 1"); // printable ASCII is kept as is
  assert.equal(header(f.calls[0], "X-Client-Id"), "2");
  assert.equal(r.ok, true);
  assert.equal(r.value.productId, 1467);
});

test("qr: HTTP 500 says both possibilities; product_id 0 is NO_PRODUCT", async () => {
  const f = fakeFetch(respond(500, '{"code":"UNKNOWN","message":"Hệ thống gặp lỗi"}'));
  const r = await C.qr(AUTH, "1764138802830C35", { fetch: f });
  assert.equal(f.calls[0].url, BASE + "/v1/pos/s-1/qr/1764138802830C35");
  assert.equal(r.ok, false);
  assert.equal(r.http, 500);
  assert.equal(r.errorCode, "HTTP_500");
  assert.equal(r.message, "Circa không tra được mã này (mã chưa có trên Circa, hoặc hệ thống Circa đang lỗi).");

  const g = fakeFetch(respond(200, '{"success":true,"data":{"product_id":0}}'));
  const n = await C.qr(AUTH, "X", { fetch: g });
  assert.equal(n.ok, false);
  assert.equal(n.errorCode, "NO_PRODUCT");
  assert.equal(n.message, "Circa không trả về product_id cho mã này.");
  assert.equal(n.value.productId, -1);

  // A network failure keeps its own wording.
  const h = fakeFetch(() => { throw new TypeError("Failed to fetch"); });
  const x = await C.qr(AUTH, "X", { fetch: h, onLine: () => false });
  assert.equal(x.errorCode, "NO_NETWORK");
  assert.equal(x.networkError, true);
  assert.equal(x.http, 0);
});

test("stock: URL from stockPath, other products dropped, store and time stamped", async () => {
  const f = fakeFetch(respond(200, STOCK_1467));
  const r = await C.stock(AUTH, 1467, { fetch: f, now: clock(5000, 5100, 5200) });
  assert.equal(f.calls[0].url, BASE + C.stockPath("s-1", 1467));
  assert.equal(f.calls[0].init.method, "GET");
  assert.equal(r.ok, true);
  assert.equal(r.value.skus.length, 1);
  assert.equal(r.value.onHand, 3312);
  assert.equal(r.value.productId, 1467);
  assert.equal(r.value.storeId, "s-1");
  assert.equal(r.value.storeName, "Kho A");
  assert.ok(r.value.fetchedAt >= 5000 && r.value.fetchedAt <= 5200);
});

test("detail: GET /v1/pos/{store}/product/{id}", async () => {
  const f = fakeFetch(respond(200, DETAIL_1467));
  const r = await C.detail(AUTH, 1467, { fetch: f });
  assert.equal(f.calls[0].url, BASE + "/v1/pos/s-1/product/1467");
  assert.equal(r.ok, true);
  assert.equal(r.value.registration, "893100929424");
  assert.equal(r.value.units.length, 3);
});

test("history: POST with the JSON body of the POS web", async () => {
  const f = fakeFetch(respond(200, HISTORY));
  const r = await C.history(AUTH, 4751, "CIRCA", { fetch: f, now: () => 777 });
  const c = f.calls[0];
  assert.equal(c.url, BASE + "/v1/inventory/history");
  assert.equal(c.init.method, "POST");
  assert.equal(c.init.body, '{"pos_id":"s-1","product_id":4751,"seller_code":"CIRCA"}');
  assert.equal(header(c, "Content-Type"), "application/json");
  assert.equal(header(c, "X-Circa-App"), "pos");
  assert.equal(r.ok, true);
  assert.equal(r.value.moves.length, 7);
  assert.equal(r.value.fetchedAt, 777);
  assert.equal(r.value.storeId, "s-1");
  assert.equal(r.value.storeName, "Kho A");

  const g = fakeFetch(respond(200, HISTORY));
  await C.history(AUTH, 4751, null, { fetch: g });
  assert.equal(g.calls[0].init.body, '{"pos_id":"s-1","product_id":4751,"seller_code":""}');
});

test("history: an answer over 8 MB is refused with its own message", async () => {
  const f = fakeFetch(respond(200, "x".repeat(C.MAX_HISTORY_BYTES + 1)));
  const r = await C.history(AUTH, 4751, "CIRCA", { fetch: f });
  assert.equal(r.ok, false);
  assert.equal(r.errorCode, "TOO_LARGE");
  assert.equal(r.message, "Sản phẩm có quá nhiều giao dịch để tải trên máy này. Xem lịch sử trên Circa POS.");
  assert.equal(r.value, null);
  // Exactly 8 MB is still read (then fails as non-JSON).
  const g = fakeFetch(respond(200, "x".repeat(C.MAX_HISTORY_BYTES)));
  const r2 = await C.history(AUTH, 4751, "CIRCA", { fetch: g });
  assert.equal(r2.errorCode, "HTTP_200");
});

test("tagConfig: POST the one id to the chain or global list", async () => {
  const f = fakeFetch(respond(200, CLIENT));
  const r = await C.tagConfig(AUTH, 2009922, false, true, { fetch: f, now: () => 42 });
  const c = f.calls[0];
  assert.equal(c.url, BASE + "/v1/product/admin/client-rfid-tag-types/list");
  assert.equal(c.init.method, "POST");
  assert.equal(c.init.body, '{"product_ids":[2009922]}');
  assert.equal(header(c, "Content-Type"), "application/json");
  assert.equal(header(c, "X-Circa-App"), "pos");
  assert.equal(r.ok, true);
  assert.equal(r.value.typeTag, "temthuong");
  assert.equal(r.value.global, false);
  assert.equal(r.value.fetchedAt, 42);

  const g = fakeFetch(respond(200, GLOBAL));
  const rg = await C.tagConfig(AUTH, 2009922, true, false, { fetch: g });
  assert.equal(g.calls[0].url, BASE + "/v1/product/admin/rfid-tag-types/list");
  assert.equal(rg.value.typeTag, "temgap");
  assert.equal(C.fromGlobal(rg.value), true);
});

test("tagConfig: product missing from the answer is NOT_FOUND", async () => {
  const f = fakeFetch(respond(200, '{"success":true,"data":{"items":[]}}'));
  const r = await C.tagConfig(AUTH, 2009922, true, false, { fetch: f });
  assert.equal(r.ok, false);
  assert.equal(r.errorCode, "NOT_FOUND");
  assert.equal(r.message, "Circa không có sản phẩm 2009922.");
});

test("tagConfig: a 403 as pos is tried again as admin", async () => {
  const f = fakeFetch(respond(403, '{"success":false,"errors":[{"code":"forbidden"}]}'), respond(200, GLOBAL));
  const r = await C.tagConfig(AUTH, 2009922, true, false, { fetch: f, now: clock(0, 10, 100, 130) });
  assert.equal(f.calls.length, 2);
  assert.equal(header(f.calls[0], "X-Circa-App"), "pos");
  assert.equal(header(f.calls[1], "X-Circa-App"), "admin");
  assert.equal(f.calls[1].init.body, '{"product_ids":[2009922]}');
  assert.equal(r.ok, true);
  assert.equal(r.http, 200);
  assert.equal(r.errorCode, null);
  assert.equal(r.message, null);
  assert.equal(r.elapsedMs, 40);

  const g = fakeFetch(respond(403, "{}"));
  const d = await C.tagConfig(AUTH, 2009922, false, true, { fetch: g });
  assert.equal(g.calls.length, 2);
  assert.equal(d.ok, false);
  assert.equal(d.http, 403);
  assert.equal(d.message, C.TAG_DENIED + ".");
  assert.equal(d.message, "Khóa API Circa không có quyền với cấu hình tem RFID.");
});

test("non-JSON and success:false bodies go through describeError", async () => {
  const html = await C.detail(AUTH, 1, { fetch: fakeFetch(respond(200, "<html>login</html>")) });
  assert.equal(html.ok, false);
  assert.equal(html.http, 200);
  assert.equal(html.errorCode, "HTTP_200");
  assert.equal(html.message, "Circa lỗi HTTP 200");
  assert.equal(html.networkError, false);

  const bad = await C.detail(AUTH, 1, { fetch: fakeFetch(respond(502, "<html>Bad gateway</html>")) });
  assert.equal(bad.errorCode, "HTTP_502");
  assert.equal(bad.message, "Circa lỗi HTTP 502");

  const key = await C.stores(AUTH, { fetch: fakeFetch(respond(401, '{"success":false,"errors":[{"code":"invalid_token","message":"Token sai"}]}')) });
  assert.equal(key.errorCode, "invalid_token");
  assert.equal(key.message, "Khóa API Circa sai hoặc đã hết hạn. Mở lại link cài đặt do quản lý gửi.");

  const empty = await C.stores(AUTH, { fetch: fakeFetch(respond(204, null)) });
  assert.equal(empty.errorCode, "HTTP_204");
});

test("success:true without data is BAD_RESPONSE", async () => {
  const r = await C.stores(AUTH, { fetch: fakeFetch(respond(200, '{"success":true}')) });
  assert.equal(r.ok, false);
  assert.equal(r.value, null);
  assert.equal(r.errorCode, "BAD_RESPONSE");
  assert.ok(r.message.startsWith("Phản hồi Circa không hợp lệ: "), r.message);
});

test("timeout: a fetch that never answers ends as TIMEOUT and is aborted", async () => {
  let signal = null;
  const f = fakeFetch((url, init) => { signal = init.signal; return new Promise(() => {}); });
  const r = await C.stores(AUTH, { fetch: f, timeoutMs: 20 });
  assert.equal(r.ok, false);
  assert.equal(r.http, 0);
  assert.equal(r.errorCode, "TIMEOUT");
  assert.equal(r.networkError, true);
  assert.equal(r.message, "Circa không phản hồi kịp (mạng yếu hoặc máy chủ chậm). Quét lại sau.");
  assert.equal(signal.aborted, true);

  // A fetch that honours the signal (rejects with AbortError) gives the same answer.
  const g = fakeFetch((url, init) => new Promise((res, rej) => {
    init.signal.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" })));
  }));
  const r2 = await C.qr(AUTH, "X", { fetch: g, timeoutMs: 20 });
  assert.equal(r2.errorCode, "TIMEOUT");
  assert.equal(r2.message, "Circa không phản hồi kịp (mạng yếu hoặc máy chủ chậm). Quét lại sau.");
});

test("timeout while reading the body: TIMEOUT, not a network error", async () => {
  const f = fakeFetch(() => new Response(new ReadableStream({
    start(c) { c.enqueue(new TextEncoder().encode('{"success":')); },
  }), { status: 200 }));
  const r = await C.stores(AUTH, { fetch: f, timeoutMs: 30 });
  assert.equal(r.http, 200);
  assert.equal(r.errorCode, "TIMEOUT");
  assert.equal(r.networkError, false);
});

test("fetch rejection: CONNECT when online, NO_NETWORK when offline", async () => {
  const fail = () => fakeFetch(() => Promise.reject(new TypeError("Failed to fetch")));
  const on = await C.stores(AUTH, { fetch: fail(), onLine: () => true });
  assert.equal(on.errorCode, "CONNECT");
  assert.equal(on.networkError, true);
  assert.equal(on.message, "Không kết nối được tới api.v2.circa.vn. Mạng Wi-Fi có thể đang chặn, thử Wi-Fi khác hoặc 4G.");
  const off = await C.stores(AUTH, { fetch: fail(), onLine: () => false });
  assert.equal(off.errorCode, "NO_NETWORK");
  assert.equal(off.message, "Máy chưa có Internet: không tìm thấy máy chủ api.v2.circa.vn. Kiểm tra Wi-Fi / 4G rồi quét lại.");
});

test("body read failing after the status: NETWORK with the error text", async () => {
  const f = fakeFetch(() => ({ status: 502, text: () => Promise.reject(new TypeError("reset")) }));
  const r = await C.stores(AUTH, { fetch: f });
  assert.equal(r.http, 502);
  assert.equal(r.errorCode, "NETWORK");
  assert.equal(r.networkError, false);
  assert.equal(r.message, "Không gọi được Circa: reset");
});

test("without deps the call goes through globalThis.fetch, called with globalThis as this", async () => {
  const saved = globalThis.fetch;
  const seen = [];
  globalThis.fetch = function (url, init) {
    seen.push({ self: this, url, init });
    return Promise.resolve(new Response(STORES_BODY, { status: 200 }));
  };
  try {
    const r = await C.stores(AUTH);
    const r2 = await C.stores(AUTH, null);
    assert.equal(r.ok, true);
    assert.equal(r2.ok, true);
    assert.equal(seen.length, 2);
    assert.equal(seen[0].self, globalThis);
    assert.equal(seen[0].url, BASE + "/v1/authz/me");
  } finally {
    globalThis.fetch = saved;
  }
  const off = await C.stores(AUTH, { fetch: fakeFetch(() => Promise.reject(new TypeError("x"))), onLine: false });
  assert.equal(off.errorCode, "NO_NETWORK");
});

test("default time budgets: connect + read of the Java (GET 18 s, POST 26 s, fast 7 s)", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const never = () => fakeFetch(() => new Promise(() => {}));
  const cases = [
    ["GET", (f) => C.stores(AUTH, { fetch: f }), 18000],
    ["POST history", (f) => C.history(AUTH, 1, "CIRCA", { fetch: f }), 26000],
    ["POST tag", (f) => C.tagConfig(AUTH, 1, true, false, { fetch: f }), 26000],
    ["POST tag fast", (f) => C.tagConfig(AUTH, 1, true, true, { fetch: f }), 7000],
  ];
  for (const [name, call, budget] of cases) {
    let done = null;
    const p = call(never()).then((r) => { done = r; });
    await flush();
    t.mock.timers.tick(budget - 1);
    await flush();
    assert.equal(done, null, name + " still waiting at " + (budget - 1) + " ms");
    t.mock.timers.tick(1);
    await p;
    assert.equal(done.errorCode, "TIMEOUT", name);
  }
});

// ------------------------------------------------------------ TagConfigTest: saving and search (tag screen)

test("buildsTheSaveCallsLikeTheAdminPage (save part)", () => {
  const g = C.parseTagConfigs(GLOBAL, true)[0];
  assert.equal(C.tagSavePath(2009922, true), "/v1/product/admin/2009922/rfid-tag-type");
  assert.equal(C.tagSavePath(2009922, false), "/v1/product/admin/2009922/client-rfid-tag-type");
  assert.equal(C.tagSavePath("15", false), "/v1/product/admin/15/client-rfid-tag-type");

  // Global: {"product_id":2009922,"type_tag":"temthuong","rfid_unit_code":"box","rfid_unit_name":"hộp"}
  const text = C.tagBody(2009922, true, "temthuong", g.units[0]);
  const body = JSON.parse(text);
  assert.equal(Object.keys(body).length, 4);
  assert.equal(body.product_id, 2009922);
  assert.equal(body.type_tag, "temthuong");
  assert.equal(body.rfid_unit_code, "box");
  assert.equal(body.rfid_unit_name, "hộp");
  // Same order as the admin page (docs/API.md).
  assert.equal(text, '{"product_id":2009922,"type_tag":"temthuong","rfid_unit_code":"box","rfid_unit_name":"hộp"}');

  // Chain: {"product_id":2009922,"type_tag":"temgap","rfid_unit_id":"657207f9"}
  const c = C.parseTagConfigs(CLIENT, false)[0];
  const cb = JSON.parse(C.tagBody(2009922, false, "temgap", c.units[1]));
  assert.equal(Object.keys(cb).length, 3);
  assert.equal(cb.type_tag, "temgap");
  assert.equal(cb.rfid_unit_id, "657207f9");
  assert.equal("rfid_unit_code" in cb, false);
  assert.equal(C.tagBody(2009922, false, "temgap", c.units[1]), '{"product_id":2009922,"type_tag":"temgap","rfid_unit_id":"657207f9"}');
});

test("tagBody: missing unit fields are sent empty; a null type tag is left out like org.json put(null)", () => {
  const u = C.TagUnit();
  assert.equal(C.tagBody(7, true, "temgap", u), '{"product_id":7,"type_tag":"temgap","rfid_unit_code":"","rfid_unit_name":""}');
  assert.equal(C.tagBody(7, false, "temgap", u), '{"product_id":7,"type_tag":"temgap","rfid_unit_id":""}');
  assert.equal(C.tagBody(7, false, null, Object.assign(C.TagUnit(), { id: "u1" })), '{"product_id":7,"rfid_unit_id":"u1"}');
  assert.throws(() => C.tagBody(7, true, "temgap", null), Error);
});

test("parsesTheProductSearch", () => {
  const text = '{"success":true,"data":{"page":1,"total":2,"products":['
    + '{"product_id":2009922,"name":"Sữa PediaSure","volumes":"Lốc 4 hộp x 180ml"},'
    + '{"product_id":0,"name":"bỏ"},{"product_id":15,"name":"B","volumes":""}]}}';
  const hits = C.parseProducts(text);
  assert.equal(hits.length, 2);
  assert.equal(hits[0].productId, 2009922);
  assert.equal(hits[0].name, "Sữa PediaSure");
  assert.equal(hits[0].volumes, "Lốc 4 hộp x 180ml");
  assert.equal(hits[1].productId, 15);
  assert.equal(hits[1].volumes, null);
  assert.equal(C.parseProducts('{"success":true,"data":{}}').length, 0);
  assert.deepEqual(C.ProductHit(), { productId: -1, name: null, volumes: null });
  assert.throws(() => C.parseProducts('{"success":true}'), /No value for data/);
});

test("describesUnitsAndChanges (changeSummary / sameUnit part)", () => {
  const g = C.parseTagConfigs(GLOBAL, true)[0];
  const hop = g.units[0], loc = g.units[1];
  assert.equal(C.changeSummary(g, "temgap", loc), "");
  assert.equal(C.changeSummary(g, "temthuong", loc), "Tem gập → Tem thường");
  assert.equal(C.changeSummary(g, "temgap", hop), "lốc → hộp");
  assert.equal(C.changeSummary(g, "temthuong", hop), "Tem gập → Tem thường · lốc → hộp");
  assert.equal(C.changeSummary(g, "TEMGAP", loc), ""); // case ignored like equalsIgnoreCase

  const empty = C.TagConfig();
  assert.equal(C.changeSummary(empty, "temgap", hop), "Chưa cấu hình → Tem gập · chưa chọn → hộp");
  assert.equal(C.changeSummary(null, "temgap", hop), "Chưa cấu hình → Tem gập · chưa chọn → hộp");
  // No unit flagged, but a configured unit name: that name is the old one.
  const named = Object.assign(C.TagConfig(), { typeTag: "temgap", unitName: "thùng" });
  assert.equal(C.changeSummary(named, "temgap", hop), "thùng → hộp");
  assert.equal(C.changeSummary(g, null, null), "");

  assert.equal(C.sameUnit(null, null), true);
  assert.equal(C.sameUnit(hop, null), false);
  assert.equal(C.sameUnit(null, hop), false);
  assert.equal(C.sameUnit(hop, loc), false);
  assert.equal(C.sameUnit(hop, hop), true);
  // Ids when both have one, else names ignoring case.
  assert.equal(C.sameUnit({ id: "a", name: "hộp" }, { id: "b", name: "hộp" }), false);
  assert.equal(C.sameUnit({ id: null, name: "Hộp" }, { id: "b", name: "hộp" }), true);
  assert.equal(C.sameUnit({ id: null, name: null }, { id: null, name: null }), false);
});

const SAVED_GLOBAL = '{"success":true,"data":{"product_id":2009922,"type_tag":"temthuong","configured":true,'
  + '"rfid_unit_code":"box","rfid_unit_name":"hộp","rfid_config_scope":"GLOBAL","retail_units":[],"rfid_unit_options":['
  + unitJson("63adcb41", "lốc", "lot", "", 4, false, false) + ","
  + unitJson("bcbf7663", "hộp", "box", "", 1, true, true) + "]}}";

const SAVED_CLIENT = '{"success":true,"data":{"product_id":2009922,"type_tag":"temgap","configured":true,'
  + '"rfid_unit_code":"lot","rfid_unit_name":"lốc","rfid_config_scope":"CUSTOMER","retail_units":['
  + unitJson("d99933d6", "hộp", "box", "QwuBYMCJb", 1, true, false) + ","
  + unitJson("657207f9", "lốc", "lot", "EBhVqLvUf", 4, false, true) + '],"rfid_unit_options":[]}}';

test("saveTagConfig: PUT the admin page's body to the Global path; value is what Circa stored", async () => {
  const g = C.parseTagConfigs(GLOBAL, true)[0];
  const f = fakeFetch(respond(200, SAVED_GLOBAL));
  const r = await C.saveTagConfig(AUTH, 2009922, true, "temthuong", g.units[0], { fetch: f, now: () => 77 });
  assert.equal(f.calls.length, 1);
  const c = f.calls[0];
  assert.equal(c.url, BASE + "/v1/product/admin/2009922/rfid-tag-type");
  assert.equal(c.init.method, "PUT");
  assert.equal(c.init.body, '{"product_id":2009922,"type_tag":"temthuong","rfid_unit_code":"box","rfid_unit_name":"hộp"}');
  assert.deepEqual(c.init.headers, {
    "Accept": "application/json",
    "Authorization": "Bearer ck_u_test.SECRET",
    "X-Circa-App": "pos",
    "X-Client-Id": "1",
    "X-Store-Id": "s-1",
    "Content-Type": "application/json",
  });
  assert.equal(r.ok, true);
  assert.equal(r.http, 200);
  assert.equal(r.value.typeTag, "temthuong");
  assert.equal(r.value.global, true);
  assert.equal(C.fromGlobal(r.value), true);
  assert.equal(C.unitLabel(r.value), "hộp");
  assert.equal(C.selectedUnit(r.value).code, "box");
  assert.equal(r.value.units.length, 2);
  assert.equal(r.value.fetchedAt, 77);
});

test("saveTagConfig: the chain path sends the unit id", async () => {
  const c = C.parseTagConfigs(CLIENT, false)[0];
  const f = fakeFetch(respond(200, SAVED_CLIENT));
  const r = await C.saveTagConfig({ key: "ck_u_test.SECRET", storeId: "", clientId: 3 }, "2009922", false, "temgap", c.units[1], { fetch: f });
  const call = f.calls[0];
  assert.equal(call.url, BASE + "/v1/product/admin/2009922/client-rfid-tag-type");
  assert.equal(call.init.method, "PUT");
  assert.equal(call.init.body, '{"product_id":2009922,"type_tag":"temgap","rfid_unit_id":"657207f9"}');
  assert.equal(header(call, "X-Client-Id"), "3");
  assert.equal("X-Store-Id" in call.init.headers, false);
  assert.equal(r.ok, true);
  assert.equal(r.uncertain, false);
  assert.equal(r.value.global, false);
  assert.equal(C.fromGlobal(r.value), false);
  assert.equal(C.selectedUnit(r.value).id, "657207f9");
});

test("saveTagConfig: a 403 as pos is tried again as admin, with the same body", async () => {
  const c = C.parseTagConfigs(CLIENT, false)[0];
  const f = fakeFetch(respond(403, '{"success":false,"errors":[{"code":"forbidden"}]}'), respond(200, SAVED_CLIENT));
  const r = await C.saveTagConfig(AUTH, 2009922, false, "temgap", c.units[1], { fetch: f });
  assert.equal(f.calls.length, 2);
  assert.equal(header(f.calls[0], "X-Circa-App"), "pos");
  assert.equal(header(f.calls[1], "X-Circa-App"), "admin");
  assert.equal(f.calls[1].init.method, "PUT");
  assert.equal(f.calls[1].init.body, f.calls[0].init.body);
  assert.equal(r.ok, true);
  assert.equal(r.http, 200);
  assert.equal(r.message, null);
  assert.equal(r.uncertain, false); // the refusal as pos is not the outcome

  const d = fakeFetch(respond(403, "{}"));
  const denied = await C.saveTagConfig(AUTH, 2009922, true, "temgap", c.units[1], { fetch: d });
  assert.equal(d.calls.length, 2);
  assert.equal(denied.ok, false);
  assert.equal(denied.http, 403);
  assert.equal(denied.value, null);
  assert.equal(denied.message, "Khóa API Circa không có quyền với cấu hình tem RFID.");
});

test("saveTagConfig: 401, network failure, HTML and bad answers", async () => {
  const u = C.parseTagConfigs(CLIENT, false)[0].units[1];
  const f401 = fakeFetch(respond(401, '{"success":false,"errors":[{"code":"invalid_token","message":"Token sai"}]}'));
  const a = await C.saveTagConfig(AUTH, 2009922, false, "temgap", u, { fetch: f401 });
  assert.equal(f401.calls.length, 1); // only a 403 is tried again
  assert.equal(a.ok, false);
  assert.equal(a.http, 401);
  assert.equal(a.errorCode, "invalid_token");
  assert.equal(a.message, "Khóa API Circa sai hoặc đã hết hạn. Mở lại link cài đặt do quản lý gửi.");
  assert.equal(a.uncertain, false);

  const net = await C.saveTagConfig(AUTH, 2009922, false, "temgap", u, {
    fetch: fakeFetch(() => { throw new TypeError("Failed to fetch"); }), onLine: true,
  });
  assert.equal(net.ok, false);
  assert.equal(net.networkError, true);
  assert.equal(net.errorCode, "CONNECT");
  assert.equal(net.message, "Không kết nối được tới api.v2.circa.vn. Mạng Wi-Fi có thể đang chặn, thử Wi-Fi khác hoặc 4G.");
  assert.equal(net.uncertain, true); // the PUT may have arrived before the connection dropped

  const html = await C.saveTagConfig(AUTH, 2009922, false, "temgap", u, { fetch: fakeFetch(respond(200, "<html>login</html>")) });
  assert.equal(html.ok, false);
  assert.equal(html.errorCode, "HTTP_200");
  assert.equal(html.message, "Circa lỗi HTTP 200");
  assert.equal(html.uncertain, true);

  const nodata = await C.saveTagConfig(AUTH, 2009922, false, "temgap", u, { fetch: fakeFetch(respond(200, '{"success":true}')) });
  assert.equal(nodata.ok, false);
  assert.equal(nodata.errorCode, "BAD_RESPONSE");
  assert.equal(nodata.message, "Phản hồi Circa không hợp lệ: No value for data");
  assert.equal(nodata.uncertain, true);

  const err500 = await C.saveTagConfig(AUTH, 2009922, false, "temgap", u, {
    fetch: fakeFetch(respond(500, '{"success":false,"errors":[{"code":"UNKNOWN","message":"Hệ thống gặp lỗi"}]}')),
  });
  assert.equal(err500.message, "Circa lỗi HTTP 500: Hệ thống gặp lỗi");
  assert.equal(err500.uncertain, false);

  // No unit chosen: nothing is sent.
  const none = fakeFetch(respond(200, SAVED_CLIENT));
  const n = await C.saveTagConfig(AUTH, 2009922, false, "temgap", null, { fetch: none });
  assert.equal(none.calls.length, 0);
  assert.equal(n.ok, false);
  assert.equal(n.errorCode, "BAD_RESPONSE");
  assert.equal(n.uncertain, false);
});

test("Reply: uncertain is false by default", () => {
  assert.equal(C.Reply().uncertain, false);
});

/** A body that sends its first bytes and then never ends. */
function stalled(status) {
  return () => new Response(new ReadableStream({
    start(c) { c.enqueue(new TextEncoder().encode('{"success":')); },
  }), { status });
}

/** A body that breaks after its first bytes (connection dropped mid-answer). */
function broken(status) {
  return () => new Response(new ReadableStream({
    start(c) {
      c.enqueue(new TextEncoder().encode('{"success":'));
      setTimeout(() => c.error(new TypeError("network error")), 5);
    },
  }), { status });
}

/** onLine that says true the first time (before sending) and false afterwards. */
function wentOffline() {
  let n = 0;
  return () => n++ === 0;
}

const TAG_UNIT = C.parseTagConfigs(CLIENT, false)[0].units[1];

// The PUT may have reached Circa and nobody knows what it did: uncertain, so the caller re-reads.
const UNCERTAIN_SAVES = [
  ["2xx with an HTML page", { fetch: fakeFetch(respond(200, "<html>login</html>")) }, "HTTP_200", 200],
  ["2xx with success but no data", { fetch: fakeFetch(respond(200, '{"success":true}')) }, "BAD_RESPONSE", 200],
  ["2xx with success but unreadable data", { fetch: fakeFetch(respond(200, '{"success":true,"data":7}')) }, "BAD_RESPONSE", 200],
  ["2xx with JSON that is neither success nor an error", { fetch: fakeFetch(respond(201, "{}")) }, "HTTP_201", 201],
  ["2xx whose body stalls", { fetch: fakeFetch(stalled(200)), timeoutMs: 30 }, "TIMEOUT", 200],
  ["2xx whose body breaks off", { fetch: fakeFetch(broken(200)) }, "NETWORK", 200],
  ["no answer before the timeout", { fetch: fakeFetch(() => new Promise(() => {})), timeoutMs: 20 }, "TIMEOUT", 0],
  ["connection failed while online", { fetch: fakeFetch(() => Promise.reject(new TypeError("Failed to fetch"))), onLine: true }, "CONNECT", 0],
  ["went offline while sending", { fetch: fakeFetch(() => Promise.reject(new TypeError("Failed to fetch"))), onLine: wentOffline() }, "NO_NETWORK", 0],
  ["502 gateway page", { fetch: fakeFetch(respond(502, "<html>Bad gateway</html>")) }, "HTTP_502", 502],
  ["504 JSON that is not a Circa error", { fetch: fakeFetch(respond(504, '{"message":"upstream timeout"}')) }, "HTTP_504", 504],
  ["500 whose body stalls", { fetch: fakeFetch(stalled(500)), timeoutMs: 30 }, "TIMEOUT", 500],
  ["403 as pos, then no answer as admin", {
    fetch: fakeFetch(respond(403, '{"success":false,"errors":[{"code":"forbidden"}]}'), () => new Promise(() => {})),
    timeoutMs: 20,
  }, "TIMEOUT", 0],
];

for (const [name, deps, code, http] of UNCERTAIN_SAVES) {
  test("saveTagConfig uncertain: " + name, async () => {
    const r = await C.saveTagConfig(AUTH, 2009922, false, "temgap", TAG_UNIT, deps);
    assert.equal(r.ok, false);
    assert.equal(r.value, null);
    assert.equal(r.errorCode, code);
    assert.equal(r.http, http);
    assert.equal(r.uncertain, true);
    assert.ok(deps.fetch.calls.length >= 1);
  });
}

// Nothing was sent, or Circa (or a proxy) clearly refused it: the saved configuration is unchanged.
const CERTAIN_SAVES = [
  ["header Circa would reject: never sent", { header: "Bearer ck_u_á", storeId: "s-1", clientId: 1 },
    { fetch: fakeFetch(respond(200, SAVED_CLIENT)) }, "BAD_REQUEST", 0, 0],
  ["no unit chosen: never sent", null, { fetch: fakeFetch(respond(200, SAVED_CLIENT)) }, "BAD_RESPONSE", 0, 0],
  ["offline before sending", AUTH, { fetch: fakeFetch(() => Promise.reject(new TypeError("Failed to fetch"))), onLine: false }, "NO_NETWORK", 0, 1],
  ["401 with Circa's error", AUTH, { fetch: fakeFetch(respond(401, '{"success":false,"errors":[{"code":"invalid_token"}]}')) }, "invalid_token", 401, 1],
  ["403 as pos and as admin", AUTH, { fetch: fakeFetch(respond(403, "{}")) }, "HTTP_403", 403, 2],
  ["400 with Circa's error", AUTH, { fetch: fakeFetch(respond(400, '{"success":false,"errors":[{"code":"INVALID","message":"Sai đơn vị"}]}')) }, "INVALID", 400, 1],
  ["404 page of a proxy", AUTH, { fetch: fakeFetch(respond(404, "<html>Not found</html>")) }, "HTTP_404", 404, 1],
  ["400 whose body stalls", AUTH, { fetch: fakeFetch(stalled(400)), timeoutMs: 30 }, "TIMEOUT", 400, 1],
  ["500 with Circa's error", AUTH, { fetch: fakeFetch(respond(500, '{"success":false,"errors":[{"code":"UNKNOWN","message":"Hệ thống gặp lỗi"}]}')) }, "UNKNOWN", 500, 1],
  ["503 with success false", AUTH, { fetch: fakeFetch(respond(503, '{"success":false}')) }, "HTTP_503", 503, 1],
  ["2xx with Circa's error", AUTH, { fetch: fakeFetch(respond(200, '{"success":false,"errors":[{"code":"NOT_ALLOWED","message":"Không được sửa"}]}')) }, "NOT_ALLOWED", 200, 1],
];

for (const [name, auth, deps, code, http, calls] of CERTAIN_SAVES) {
  test("saveTagConfig certain failure: " + name, async () => {
    const unit = name.startsWith("no unit") ? null : TAG_UNIT;
    const r = await C.saveTagConfig(auth || AUTH, 2009922, false, "temgap", unit, deps);
    assert.equal(r.ok, false);
    assert.equal(r.errorCode, code);
    assert.equal(r.http, http);
    assert.equal(r.uncertain, false);
    assert.equal(deps.fetch.calls.length, calls);
  });
}

test("reads never say uncertain: nothing they could have changed", async () => {
  const html = await C.tagConfig(AUTH, 2009922, false, false, { fetch: fakeFetch(respond(200, "<html>login</html>")) });
  assert.equal(html.ok, false);
  assert.equal(html.uncertain, false);
  const slow = await C.stores(AUTH, { fetch: fakeFetch(() => new Promise(() => {})), timeoutMs: 20 });
  assert.equal(slow.errorCode, "TIMEOUT");
  assert.equal(slow.uncertain, false);
  const search = await C.searchProducts(AUTH, "x", { fetch: fakeFetch(respond(502, "<html></html>")) });
  assert.equal(search.uncertain, false);
  // POSTs here are queries too.
  const list = await C.tagConfig(AUTH, 2009922, true, false, { fetch: fakeFetch(() => Promise.reject(new TypeError("Failed to fetch"))), onLine: true });
  assert.equal(list.errorCode, "CONNECT");
  assert.equal(list.uncertain, false);
});

const SEARCH_BODY = '{"success":true,"data":{"page":1,"total":2,"products":['
  + '{"product_id":2009922,"name":"Sữa PediaSure","volumes":"Lốc 4 hộp x 180ml"},'
  + '{"product_id":15,"name":"B","volumes":""}]}}';

test("searchProducts: GET /v1/product with the whole query encoded as one parameter", async () => {
  const f = fakeFetch(respond(200, SEARCH_BODY));
  const r = await C.searchProducts(AUTH, "  sữa, 180ml ", { fetch: f });
  const c = f.calls[0];
  // "," separates the filters, so a comma typed by the user becomes a space.
  assert.equal(c.url, BASE + "/v1/product?page=1&limit=20&query=order-product-id%3Dasc%2Cname_or_id%3Ds%E1%BB%AFa%20%20180ml");
  assert.equal(c.url, BASE + "/v1/product?page=1&limit=20&query=" + C.enc("order-product-id=asc,name_or_id=sữa  180ml"));
  assert.equal(c.init.method, "GET");
  assert.equal(c.init.body, undefined);
  assert.equal(header(c, "X-Circa-App"), "pos");
  assert.equal(r.ok, true);
  assert.deepEqual(r.value.map((h) => h.productId), [2009922, 15]);
  assert.equal(r.value[0].volumes, "Lốc 4 hộp x 180ml");

  const id = fakeFetch(respond(200, SEARCH_BODY));
  await C.searchProducts(AUTH, "2009922", { fetch: id });
  assert.equal(id.calls[0].url, BASE + "/v1/product?page=1&limit=20&query=order-product-id%3Dasc%2Cname_or_id%3D2009922");
  const empty = fakeFetch(respond(200, SEARCH_BODY));
  await C.searchProducts(AUTH, null, { fetch: empty });
  assert.ok(empty.calls[0].url.endsWith("name_or_id%3D"), empty.calls[0].url);
});

test("searchProducts: a 403 says the key cannot search by name; no retry as admin", async () => {
  const f = fakeFetch(respond(403, '{"success":false,"errors":[{"code":"forbidden"}]}'));
  const r = await C.searchProducts(AUTH, "pediasure", { fetch: f });
  assert.equal(f.calls.length, 1);
  assert.equal(r.ok, false);
  assert.equal(r.http, 403);
  assert.equal(r.message, "Khóa API Circa không có quyền tìm sản phẩm theo tên. Nhập product ID.");
  const bad = await C.searchProducts(AUTH, "x", { fetch: fakeFetch(respond(200, '{"success":true}')) });
  assert.equal(bad.errorCode, "BAD_RESPONSE");
  const net = await C.searchProducts(AUTH, "x", { fetch: fakeFetch(() => { throw new TypeError("x"); }), onLine: false });
  assert.equal(net.errorCode, "NO_NETWORK");
});

// ---- lost stock: location WH-MISSING ("Kho thất lạc"), which Circa keeps in on_hand_qty
// (StockHistoryTest: lostStockIsNotCountedAsStock, lostStockMovesAreOneWayOutOfTheStore, ...)

/** The shape of product 2271 in BEVERLY on 23/12/2026: 100 on the shelf, 25 lost. */
const LOST_STOCK = '{"success":true,"data":{"list":['
  + '{"sku":"CIRCA.STA-SCA-002","product_id":2271,"base_unit":"viên","on_hand_qty":125,"available_qty":100,'
  + '"seller_code":"CIRCA","items":['
  + '{"location_code":"WH-MISSING","location_name":"Kho thất lạc","on_hand_qty":25,"available_qty":25,"details":['
  + '{"lot_date":"060425-290428","on_hand_qty":5,"doc_code":"PO1"},'
  + '{"lot_date":"440626-270629","on_hand_qty":20,"doc_code":"PO2"}]},'
  + '{"location_code":"General","location_name":"General","on_hand_qty":100,"available_qty":100,"details":['
  + '{"lot_date":"490726-150729","on_hand_qty":100,"doc_code":"PO3"}]}]}'
  + '],"total":1,"limit":50,"page":1}}';

/** Product 879872 the same day: everything Circa has is lost. */
const ONLY_LOST_STOCK = '{"success":true,"data":{"list":['
  + '{"sku":"CIRCA.AKC62AXH","product_id":879872,"base_unit":"miếng","on_hand_qty":40,"available_qty":0,'
  + '"seller_code":"CIRCA","items":['
  + '{"location_code":"wh-missing","location_name":"Kho thất lạc","on_hand_qty":40,"available_qty":40,"details":['
  + '{"lot_date":"BD09A-070728","on_hand_qty":40,"doc_code":"PO4"}]}]}'
  + '],"total":1,"limit":50,"page":1}}';

test("lostStockIsNotCountedAsStock", () => {
  const s = C.parseStock(LOST_STOCK, 2271);
  assert.equal(s.onHand, 100);
  assert.equal(s.missing, 25);
  assert.equal(s.available, 100);
  assert.equal(s.skus[0].onHand, 100);
  assert.equal(s.skus[0].missing, 25);
  // The location is still there to be shown, marked.
  assert.equal(s.skus[0].locations[0].missing, true);
  assert.equal(s.skus[0].locations[0].onHand, 25);
  assert.equal(s.skus[0].locations[1].missing, false);
  assert.equal(C.stockLine(s, null, null), "100 viên");
  assert.equal(C.missingNote(s), "thất lạc 25 viên");
  // Nobody can pick a lost lot.
  const rows = C.lotRows(s);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].lot, "490726");
  assert.equal(rows[0].location, "General");

  const only = C.parseStock(ONLY_LOST_STOCK, 879872);
  assert.equal(only.onHand, 0);
  assert.equal(only.missing, 40);
  assert.equal(C.stockLine(only, null, null), "0 miếng");
  assert.equal(C.missingNote(only), "thất lạc 40 miếng");
  assert.equal(C.lotRows(only).length, 0);
  // The history is still asked for: the SKU row is there.
  assert.deepEqual(C.sellers(only), ["CIRCA"]);

  const plain = C.parseStock(STOCK_4751, 4751);
  assert.equal(plain.onHand, 34);
  assert.equal(plain.missing, 0);
  assert.equal(C.missingNote(plain), null);
  assert.equal(C.missingNote(null), null);
  // A stock object made before this field existed (the demo data).
  assert.equal(C.missingNote({ onHand: 5, baseUnit: "viên" }), null);
});

function moveAt(at, type, dir, qty, lot, loc, code, ref) {
  return '{"id":"x","product_id":2271,"base_quantity":' + qty + ',"lot_date":"' + lot + '",'
    + '"type":"' + type + '","ref_number":"' + ref + '","location":{"name":"' + loc + '","code":"' + code + '"},'
    + '"created_at":"' + at + '","sku_code":"CIRCA.STA-SCA-002",'
    + '"quantity_change_direction":"' + dir + '"}';
}

const LOST = "Kho thất lạc";

/** A count that wrote 25 off as lost (as Circa logs it: two lines per lot), with other moves around it. */
const LOST_HISTORY = '{"success":true,"data":{"allocations":['
  + moveAt("2026-12-18T02:00:00Z", "CHANGE_QUANTITY_DECREASE", "DECREASE", 2, "060425-290428", LOST, "WH-MISSING", "ADQ2") + ","
  + moveAt("2026-12-18T02:00:00Z", "CHANGE_QUANTITY_INCREASE", "INCREASE", 2, "060425-290428", "General", "General", "ADQ2") + ","
  + moveAt("2026-12-16T11:30:38.126097Z", "CHANGE_QUANTITY_INCREASE", "INCREASE", 20, "440626-270629", LOST, "WH-MISSING", "ADQ1") + ","
  + moveAt("2026-12-16T11:30:38.126097Z", "CHANGE_QUANTITY_INCREASE", "INCREASE", 5, "060425-290428", LOST, "WH-MISSING", "ADQ1") + ","
  + moveAt("2026-12-16T11:30:38.126097Z", "CHANGE_QUANTITY_DECREASE", "DECREASE", 20, "440626-270629", "General", "General", "ADQ1") + ","
  + moveAt("2026-12-16T11:30:38.126097Z", "CHANGE_QUANTITY_DECREASE", "DECREASE", 5, "060425-290428", "General", "General", "ADQ1") + ","
  + moveAt("2026-12-16T11:30:38.126097Z", "CHANGE_QUANTITY_DECREASE", "DECREASE", 3, "490726-150729", "General", "General", "ADQ1") + ","
  + moveAt("2026-12-12T03:00:00Z", "SALE_ORDERED", "DECREASE", 10, "490726-150729", "General", "General", "DHC1") + ","
  + moveAt("2026-12-10T11:07:20Z", "CHANGE_QUANTITY_INCREASE", "INCREASE", 1, "490726-150729", "General", "General", "ADQ0")
  + "]}}";

test("lostStockMovesAreOneWayOutOfTheStore", () => {
  const h = C.parseHistory(LOST_HISTORY, 2271);
  assert.equal(h.moves.length, 9);
  // Found again: the lost-stock half is marked, the shelf half is the one that counts.
  assert.equal(h.moves[0].missing, true);
  assert.equal(h.moves[0].lost, false);
  assert.equal(h.moves[1].lost, true);
  assert.equal(C.moveTitle(h.moves[1]), "Tìm lại từ thất lạc");
  assert.equal(h.moves[2].missing, true);
  assert.equal(h.moves[4].lost, true);
  assert.equal(C.moveTitle(h.moves[4]), "Chuyển sang thất lạc");
  assert.equal(C.moveTitle(h.moves[5]), "Chuyển sang thất lạc");
  // Same document, another lot, nothing in the lost-stock location: a plain correction.
  assert.equal(h.moves[6].lost, false);
  assert.equal(C.moveTitle(h.moves[6]), "Điều chỉnh giảm");
  assert.equal(h.moves[8].lost, false);
  assert.equal(C.moveTitle(h.moves[8]), "Điều chỉnh tăng");
  assert.equal(C.moveTitle(h.moves[7]), "Bán hàng");

  // 100 on the shelf now (the 23 still lost are not in the number).
  h.onHandNow = 100;
  const now = C.parseIso("2026-12-23T10:00:00Z");
  const v = C.historyView(h, now, 30);
  assert.equal(v.moves.length, 6);
  for (const m of v.moves) assert.equal(m.missing, false);
  assert.equal(v.in, 3);
  assert.equal(v.out, 38);
  assert.equal(v.internalNet, 0);
  assert.equal(v.closing, 100);
  assert.equal(v.opening, 135);
  assert.ok(Math.abs(v.closing - (v.opening + v.in - v.out + v.internalNet)) < 1e-9);
});

test("aLostStockMoveNeedsItsOtherHalfToRenameAShelfMove", () => {
  // Same document and lot but the same direction, a move without a document, and a type that is
  // not a correction: none of them is the other half.
  const h = C.parseHistory('{"success":true,"data":{"allocations":['
    + moveAt("2026-12-16T00:00:00Z", "CHANGE_QUANTITY_INCREASE", "INCREASE", 5, "L-010130", LOST, "WH-MISSING", "ADQ1") + ","
    + moveAt("2026-12-16T00:00:00Z", "CHANGE_QUANTITY_INCREASE", "INCREASE", 5, "L-010130", "General", "General", "ADQ1") + ","
    + moveAt("2026-12-16T00:00:00Z", "SALE_ORDERED", "DECREASE", 5, "L-010130", "General", "General", "ADQ1") + ","
    + moveAt("2026-12-16T00:00:00Z", "CHANGE_QUANTITY_DECREASE", "DECREASE", 5, "M-010130", "General", "General", "ADQ1")
    + "]}}", 2271);
  assert.equal(h.moves[0].missing, true);
  for (let i = 1; i < 4; i++) assert.equal(h.moves[i].lost, false, "move " + i);
  assert.equal(C.moveTitle(h.moves[1]), "Điều chỉnh tăng");
  assert.equal(C.moveTitle(h.moves[2]), "Bán hàng");
});
