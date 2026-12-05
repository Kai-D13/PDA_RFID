// Tests for web/js/nextwaves.js. The first part ports NextwavesTest.java and ParentQrTest.java
// (same inputs, same expected values); the rest drives the fetch layer with a fake fetch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import * as NW from "../js/nextwaves.js";

const WH = NW.WH_LUMINA;
const OTHER = NW.WH_FLORITA;

function near(actual, expected, eps, msg) {
  assert.ok(Math.abs(actual - expected) <= eps, (msg ? msg + ": " : "") + "expected " + expected + ", got " + actual);
}

function reply() {
  return { ok: false, http: 0, errorCode: null, message: null, networkError: false, elapsedMs: 0, value: null };
}

// ================================================================== NextwavesTest.java

test("matchesCircaStoresToNwWarehouses", () => {
  // By POS code first: the name does not matter, nor does the case of the code.
  assert.equal(NW.warehouseFor("POS0059", "CIRCA TAM VIET"), "7b9fde8f-a55a-4c48-ac58-0e3b4cdbd2b7");
  assert.equal(NW.warehouseFor(" pos0059 ", "tên khác"), "7b9fde8f-a55a-4c48-ac58-0e3b4cdbd2b7");
  assert.equal(NW.warehouseFor("POS0012", null), NW.WH_LUMINA);
  assert.equal(NW.warehouseFor("POS0068", ""), NW.WH_FLORITA);
  // Unknown code: the whole name, ignoring case, accents and extra spaces.
  assert.equal(NW.warehouseFor("", "CIRCA LUMINA"), NW.WH_LUMINA);
  assert.equal(NW.warehouseFor("POS9999", " Circa  Florita "), NW.WH_FLORITA);
  assert.equal(NW.warehouseFor(null, "Circa Nam Việt"), "dee2bb5c-74ad-4378-a848-d8d6226f458b");
  // A name that merely contains a known one is another store.
  assert.equal(NW.warehouseFor("", "CIRCA LUMINA 2"), "");
  assert.equal(NW.warehouseFor("POS0084", "CIRCA KHO BẮC NINH"), "");
  assert.equal(NW.warehouseFor(null, null), "");
  assert.equal(NW.warehouseLabel(WH), "LUMINA");
  assert.equal(NW.warehouseLabel(OTHER.toUpperCase()), "FLORITA");
  assert.equal(NW.warehouseLabel("7b9fde8f-a55a-4c48-ac58-0e3b4cdbd2b7"), "TAM VIET");
  assert.equal(NW.warehouseLabel("0a1b2c3d-0000-0000-0000-000000000000"), "0a1b2c3d…");
  assert.equal(NW.warehouseLabel(null), "");
  assert.equal(NW.warehouseFor("", "Circa Thong Nhat"), "3c945a78-bccb-489f-83b0-bb029762c913");
  assert.equal(NW.shortName("CIRCA THỐNG NHẤT"), "THỐNG NHẤT");
  assert.equal(NW.shortName("In transit"), "In transit");
  assert.equal(NW.isUuid(WH), true);
  assert.equal(NW.isUuid("Lumina"), false);
  assert.equal(NW.isUuid(""), false);
});

test("builtInWarehouseListIsWellFormed", () => {
  const codes = new Set();
  const names = new Set();
  const ids = new Set();
  assert.equal(NW.WAREHOUSES.length, 25);
  for (const w of NW.WAREHOUSES) {
    assert.equal(w.length, 3);
    assert.match(w[0], /^POS[0-9]{4}$/, w[0]);
    assert.ok(w[1].startsWith("CIRCA "), w[1]);
    assert.ok(NW.isUuid(w[2]), w[2]);
    assert.equal(w[2], w[2].toLowerCase());
    assert.ok(!codes.has(w[0]), "mã POS trùng " + w[0]);
    codes.add(w[0]);
    assert.ok(!names.has(NW.nameKey(w[1])), "tên trùng " + w[1]);
    names.add(NW.nameKey(w[1]));
    assert.ok(!ids.has(w[2]), "UUID trùng " + w[2]);
    ids.add(w[2]);
    assert.equal(NW.warehouseByCode(w[0]), w[2]);
    assert.equal(NW.warehouseByName(w[1]), w[2]);
  }
});

test("findsAWarehouseByNameInTheNwList", () => {
  const json = '[{"id":"97563C80-bc03-4991-adb9-9663c7040ac0","name":"CIRCA MỚI MỞ","code":"407052",'
    + '"locationType":"warehouse","closedAt":null},'
    + '{"id":"3c945a78-bccb-489f-83b0-bb029762c913","name":"CIRCA THỐNG NHẤT","code":"406977",'
    + '"locationType":"warehouse","closedAt":null},'
    + '{"id":"e7c83efa-1af1-4b92-8431-538af304e8de","name":"In transit","code":null,"locationType":"transit"},'
    + '{"id":"11111111-1111-1111-1111-111111111111","name":"CIRCA CŨ","locationType":"warehouse",'
    + '"closedAt":"2026-11-01T00:00:00.000Z"},'
    + '{"id":"not-a-uuid","name":"CIRCA HỎNG"}, null]';
  const list = NW.parseWarehouses(json);
  assert.equal(list.length, 2); // transit, closed and malformed rows left out
  assert.equal(list[0].id, "97563c80-bc03-4991-adb9-9663c7040ac0");
  assert.equal(list[0].code, "407052");
  assert.equal(NW.matchByName(list, "Circa Thong Nhat").name, "CIRCA THỐNG NHẤT");
  assert.equal(NW.matchByName(list, "circa moi mo").name, "CIRCA MỚI MỞ");
  assert.equal(NW.matchByName(list, "CIRCA MỚI MỞ 2"), null);
  assert.equal(NW.matchByName(list, "In transit"), null);
  assert.equal(NW.matchByName(list, ""), null);
  assert.equal(NW.matchByName(null, "CIRCA MỚI MỞ"), null);
  assert.equal(NW.parseWarehouses('{"data":[{"id":"' + WH + '","name":"CIRCA LUMINA"}]}').length, 1);
  assert.equal(NW.parseWarehouses("{}").length, 0);
});

test("listsTheTagsInStock", () => {
  const led = new NW.Ledger();
  NW.parseLedgerPage('{"data":['
    + '{"warehouseId":"' + WH + '","quantity":9,"epcs":["E3","E1","E2"]},' // 3 each
    + '{"warehouseId":"' + WH + '","quantity":-3,"epcs":["E2"]},' // E2 sold out
    + '{"warehouseId":"' + WH + '","quantity":-1,"epcs":["E3"]},' // E3 partly sold
    + '{"warehouseId":"' + OTHER + '","quantity":5,"epcs":["E9"]}' // other warehouse
    + '],"nextAfter":4}', WH, led);
  const inStock = led.inStock();
  assert.equal(inStock.length, 2);
  assert.equal(inStock.length, led.inStockCount());
  assert.equal(inStock[0].epc, "E1"); // sorted by EPC
  near(inStock[0].quantity, 3, 1e-9);
  assert.equal(inStock[1].epc, "E3");
  near(inStock[1].quantity, 2, 1e-9);
  let sum = 0;
  for (const e of inStock) sum += e.quantity;
  near(sum, led.inStockQuantity(), 1e-9);
  assert.equal(new NW.EpcStock().epcs.length, 0);
});

test("parsesProductAndSummary", () => {
  const p = NW.parseProduct('{"id":"45bd0fc9-c0cc-4ac5-8bee-d9b84468845e",'
    + '"productIdentifier":"CIRCA-10871","title":"Bao cao su durex","baseUnitOfMeasure":"cái"}');
  assert.equal(p.id, "45bd0fc9-c0cc-4ac5-8bee-d9b84468845e");
  assert.equal(p.identifier, "CIRCA-10871");
  assert.equal(p.baseUnit, "cái");
  // Same object wrapped in {"data": …}
  const w = NW.parseProduct('{"data":{"id":"x","baseUnitOfMeasure":"viên"}}');
  assert.equal(w.id, "x");
  assert.equal(w.baseUnit, "viên");

  const s = NW.parseSummary('{"systemStock":93,"remoteStock":0,"rfidStock":93,"untaggedStock":0,"discrepancy":0}');
  near(s.rfidStock, 93, 1e-9);
  near(s.systemStock, 93, 1e-9);
  const empty = NW.parseSummary('{"rfidStock":null}');
  near(empty.rfidStock, 0, 1e-9);
});

test("countsTagsFromTheLedger", () => {
  const led = new NW.Ledger();
  let next = NW.parseLedgerPage('{"data":['
    // one receipt of 6 over two tags: 3 each
    + '{"ledgerNumber":1,"warehouseId":"' + WH + '","quantity":6,"epcs":["E1","E2"]},'
    // E1 sold out
    + '{"ledgerNumber":2,"warehouseId":"' + WH.toUpperCase() + '","quantity":-3,"epcs":["E1"]},'
    // another warehouse: ignored
    + '{"ledgerNumber":3,"warehouseId":"' + OTHER + '","quantity":10,"epcs":["E3"]},'
    // one tag holding a whole box of 1104, then 2 sold from it: still 1 tag, 1102 left
    + '{"ledgerNumber":4,"warehouseId":"' + WH + '","quantity":1104,"epcs":["E4"]},'
    + '{"ledgerNumber":5,"warehouseId":"' + WH + '","quantity":-2,"epcs":["E4"]},'
    // rows without EPCs do not count
    + '{"ledgerNumber":6,"warehouseId":"' + WH + '","quantity":50,"epcs":[]}'
    + '],"nextAfter":6}', WH, led);
  assert.equal(next, 6);
  assert.equal(led.rows, 6);
  // page 2 (cursor 6): EPCs as objects, then the empty page that ends paging
  next = NW.parseLedgerPage('{"data":[{"ledgerNumber":7,"warehouseId":"' + WH
    + '","quantity":2,"epcs":[{"epc":"E5"},{"epc":"E6"}]}],"nextAfter":7}', WH, led);
  assert.equal(next, 7);
  assert.equal(NW.parseLedgerPage('{"data":[],"nextAfter":7}', WH, led), -1);

  assert.equal(led.inStockCount(), 4); // E2, E4, E5, E6
  near(led.inStockQuantity(), 3 + 1102 + 1 + 1, 1e-9);
  assert.equal(led.epcs().length, 5); // E1..E6 without E3
  assert.equal(led.epcs().includes("E3"), false);
});

test("ledgerEdgeCases", () => {
  const led = new NW.Ledger();
  // Without afterLedgerNumber NW answers a bare array: read it, but there is no cursor.
  assert.equal(NW.parseLedgerPage('[{"warehouseId":"' + WH
    + '","quantity":1,"epcs":["A","B","C"]}]', WH, led), -1);
  // 1/3 each, rounded to 3 decimals, still > 0
  assert.equal(led.inStockCount(), 3);
  near(led.inStockQuantity(), 0.999, 1e-9);
  // A balance that only rounds to 0 is not in stock.
  const tiny = new NW.Ledger();
  NW.parseLedgerPage('{"data":[{"warehouseId":"' + WH + '","quantity":1,"epcs":["T"]},'
    + '{"warehouseId":"' + WH + '","quantity":-0.9999,"epcs":["T"]}]}', WH, tiny);
  assert.equal(tiny.inStockCount(), 0);
  assert.ok(NW.ledgerPath("p-1", WH, 0).endsWith("&limit=1000&afterLedgerNumber=0"));
});

test("readsSingleEpcAnswers", () => {
  const a = NW.parseEpc('{"status":"active","warehouseId":"' + WH
    + '","circaProductId":"1467","unit":"hộp","baseQuantity":1104}', WH);
  assert.equal(a[0], 1);
  near(a[1], 1104, 1e-9);
  assert.equal(NW.parseEpc('{"status":"sold","warehouseId":"' + WH + '"}', WH)[0], 0);
  assert.equal(NW.parseEpc('{"status":"active","warehouseId":"' + OTHER + '"}', WH)[0], 0);
});

test("formatsTheTagLine", () => {
  const s = new NW.EpcStock();
  s.found = true;
  s.epcCount = 31;
  s.epcQuantity = 93;
  s.rfidStock = 93;
  s.baseUnit = "cái";
  s.consistent = true;
  assert.equal(NW.line(s), "31 thẻ · 93 cái");
  s.consistent = false;
  assert.equal(NW.line(s), "31 thẻ · 93 cái (chưa khớp NW)");
  const zero = new NW.EpcStock();
  zero.found = true;
  zero.consistent = true;
  assert.equal(NW.line(zero), "0 thẻ");
  assert.equal(NW.line(new NW.EpcStock()), "0 thẻ (sản phẩm chưa có trên NW)");
  assert.equal(NW.line(null), null);
});

test("explainsHttpErrors", () => {
  const r = reply();
  NW.describeError(401, '{"code":"UNAUTHORIZED","message":"Invalid API key"}', r);
  assert.equal(r.ok, false);
  assert.equal(r.errorCode, "UNAUTHORIZED");
  assert.ok(r.message.includes("Khóa Nextwaves sai"));
  NW.describeError(500, '{"error":{"code":"X","message":"boom"}}', r);
  assert.equal(r.errorCode, "X");
  assert.equal(r.message, "Nextwaves lỗi HTTP 500: boom");
  NW.describeError(502, "<html>bad gateway</html>", r);
  assert.equal(r.errorCode, "HTTP_502");
  NW.describeError(429, "", r);
  assert.ok(r.message.includes("giới hạn"));
});

// ================================================================== ParentQrTest.java

function child(uid, epc) {
  return '{"unitUid":"' + uid + '","mapped":' + (epc != null) + ',"epc":'
    + (epc == null ? "null" : '"' + epc + '"') + ',"tagStatus":' + (epc == null ? "null" : '"active"')
    + ',"productId":"c736f7a0","warehouseId":"3f7bd541","printJobId":"","printState":null}';
}

/** A Circa item label reprinted from a parent QR: three labels, one not yet received. */
const RUN = '{"code":"1794363702000C11","source":"tags","generationId":"",'
  + '"parentQr":"1792663313190C187","state":"tagged","superseded":false,"attempt":0,'
  + '"expectedCount":3,"mintedCount":3,"errorCode":null,"message":null,'
  + '"summary":{"total":3,"mapped":2,"unmapped":1},"children":['
  + child("1794363557039C11", "E280691500004029AFE145CF") + ","
  + child("1794363702000C11", "E280691500005029AFE121CF") + ","
  + child("1794363615015C11", null) + "]}";

/** A pre-printed RFID label: its QR is the EPC, one label per parent. */
const EPC_RUN = '{"code":"B51A217125B970000000266B","source":"tags",'
  + '"parentQr":"1796096258159B924","state":"tagged","summary":{"total":1,"mapped":1,"unmapped":0},'
  + '"children":[' + child("B51A217125B970000000266B", "B51A217125B970000000266B") + "]}";

// thuocsiLinksAreTheirOwnParent tests QrParser: it is in qrparser.test.mjs.

test("childLabelNamesItsParentUidAndEpc", () => {
  let run = NW.parseLabelRun(RUN, "1794363702000C11");
  assert.equal(run.found, true);
  assert.equal(run.parentQr, "1792663313190C187");
  assert.equal(run.unitUid, "1794363702000C11");
  assert.equal(run.epc, "E280691500005029AFE121CF");
  assert.equal(run.tagStatus, "active");
  assert.equal(run.total, 3);
  assert.equal(run.mapped, 2);
  assert.equal(NW.runLine(run), "3 tem · 2 đã gắn EPC");

  // Scanned as the full link, or found by the EPC it carries.
  run = NW.parseLabelRun(RUN, "https://qr.v2.circa.vn/item/1794363702000c11?x=1");
  assert.equal(run.epc, "E280691500005029AFE121CF");
  run = NW.parseLabelRun(RUN, "e280691500004029afe145cf");
  assert.equal(run.unitUid, "1794363557039C11");

  // Printed but not received yet: a UID with no EPC.
  run = NW.parseLabelRun(RUN, "1794363615015C11");
  assert.equal(run.unitUid, "1794363615015C11");
  assert.equal(run.epc, null);
});

test("parentOfSeveralLabelsNamesNoSingleOne", () => {
  const run = NW.parseLabelRun(RUN, "1792663313190C187");
  assert.equal(run.parentQr, "1792663313190C187");
  assert.equal(run.unitUid, null);
  assert.equal(run.epc, null);
  assert.equal(run.total, 3);
});

test("epcLabelAndItsSingleParent", () => {
  let run = NW.parseLabelRun(EPC_RUN, "B51A217125B970000000266B");
  assert.equal(run.parentQr, "1796096258159B924");
  assert.equal(run.unitUid, "B51A217125B970000000266B");
  assert.equal(run.epc, run.unitUid);
  // One label: nothing to count.
  assert.equal(NW.runLine(run), null);

  // Scanning the parent of a single label names that label.
  run = NW.parseLabelRun(EPC_RUN, "1796096258159B924");
  assert.equal(run.epc, "B51A217125B970000000266B");
});

test("requestPathCarriesTheCodeSafely", () => {
  assert.equal(NW.labelRunPath("1794363702000C11"), "/printing/labels/generations/1794363702000C11");
  assert.equal(NW.labelRunPath("a/b c?d"), "/printing/labels/generations/a%2Fb%20c%3Fd");
});

// ================================================================== JS port: pure parts

const JAVA_SRC = new URL("../../app/src/main/java/com/buymed/rfidtag/NextwavesClient.java", import.meta.url);

test("the built-in warehouse table is an exact copy of NextwavesClient.WAREHOUSES", { skip: !existsSync(JAVA_SRC) }, () => {
  const src = readFileSync(JAVA_SRC, "utf8");
  const consts = {};
  for (const m of src.matchAll(/static final String (WH_[A-Z]+) = "([^"]+)";/g)) consts[m[1]] = m[2];
  const rows = [];
  for (const m of src.matchAll(/\{"(POS[0-9]{4})", "([^"]+)", (?:"([^"]+)"|(WH_[A-Z]+))\}/g)) {
    rows.push([m[1], m[2], m[3] !== undefined ? m[3] : consts[m[4]]]);
  }
  assert.equal(rows.length, 25);
  assert.deepEqual(NW.WAREHOUSES.map((w) => w.slice()), rows);
  assert.equal(NW.WH_LUMINA, consts.WH_LUMINA);
  assert.equal(NW.WH_FLORITA, consts.WH_FLORITA);
  assert.ok(Object.isFrozen(NW.WAREHOUSES) && Object.isFrozen(NW.WAREHOUSES[0]));
});

test("constants match the Java client", () => {
  assert.equal(NW.BASE_URL, "https://api-circa.nextwaves.app/api/v1/public");
  assert.equal(NW.MAX_VERIFY, 200);
  assert.equal(NW.MAX_LEDGER_PAGES, 50);
});

test("nameKey folds accents, đ and case; runs of other chars become one space", () => {
  assert.equal(NW.nameKey(" Circa  Florita "), "circa florita");
  assert.equal(NW.nameKey("CIRCA THỐNG NHẤT"), "circa thong nhat");
  assert.equal(NW.nameKey("Đà Nẵng"), "da nang");
  assert.equal(NW.nameKey("Circa-Mora (Q.1)"), "circa mora q 1");
  assert.equal(NW.nameKey(null), "");
  // Precomposed and decomposed forms give the same key.
  assert.equal(NW.nameKey("Việt"), NW.nameKey("Việt"));
});

test("warehouse helpers: edge cases as in Java", () => {
  assert.equal(NW.warehouseByCode(null), "");
  assert.equal(NW.warehouseByCode("   "), "");
  assert.equal(NW.warehouseByName("  "), "");
  assert.equal(NW.warehouseLabel(""), "");
  assert.equal(NW.warehouseLabel("0a1b2c3d"), "0a1b2c3d");
  assert.equal(NW.warehouseLabel("-abc"), "-abc");
  assert.equal(NW.shortName("CIRCA "), "CIRCA");
  assert.equal(NW.shortName("circa  mora"), "mora");
  assert.equal(NW.shortName(null), "");
  assert.equal(NW.isUuid(null), false);
  assert.equal(NW.isUuid(WH + " "), false);
  assert.equal(NW.isUuid(WH.toUpperCase()), true);
  const list = NW.parseWarehouses('[{"id":"' + WH + '","name":"CIRCA LUMINA","code":"POS0012"}]');
  assert.equal(NW.matchByName(list, "circa lumina"), list[0]);
  assert.deepEqual(list[0], { id: WH, name: "CIRCA LUMINA", code: "POS0012" });
});

test("factories give the Java defaults, with or without new", () => {
  assert.deepEqual(NW.EpcStock(), {
    found: false, warehouseId: "", warehouseName: null, epcs: [], baseUnit: null, epcCount: 0,
    epcQuantity: 0, rfidStock: 0, systemStock: 0, untaggedStock: 0, consistent: false, verified: false, fetchedAt: 0,
  });
  assert.deepEqual(new NW.LabelRun(), {
    found: false, parentQr: null, unitUid: null, epc: null, tagStatus: null, total: 0, mapped: 0, fetchedAt: 0,
  });
  assert.deepEqual(NW.Product(), { id: null, identifier: null, title: null, baseUnit: null });
  assert.deepEqual(NW.Summary(), { systemStock: 0, rfidStock: 0, untaggedStock: 0 });
  assert.deepEqual(NW.Warehouse(), { id: null, name: null, code: null });
  assert.deepEqual(NW.Epc("E1", 2), { epc: "E1", quantity: 2 });
  const led = new NW.Ledger();
  assert.equal(led.rows, 0);
  assert.equal(led.truncated, false);
  assert.ok(led.balance instanceof Map);
});

test("JSON field reading follows org.json: Java trim, numbers as text, objects are not strings", () => {
  assert.equal(NW.parseProduct('{"id":" x "}').id, " x ");
  assert.equal(NW.parseProduct('{"id":"  "}').id, null);
  assert.equal(NW.parseProduct('{"id":123}').id, "123");
  assert.equal(NW.parseProduct('{"id":true}').id, "true");
  assert.equal(NW.parseProduct('{"id":{"a":1}}').id, null);
  assert.equal(NW.parseProduct('{"id":null}').id, null);
  // "data" is unwrapped only when the outer object has no id / rfidStock / status.
  assert.equal(NW.parseProduct('{"data":{"id":"x"},"status":"ok"}').id, null);
  assert.equal(NW.parseProduct('{"id":null,"data":{"id":"x"}}').id, null);
  assert.throws(() => NW.parseProduct("[1]"));
  assert.throws(() => NW.parseProduct("not json"));

  const s = NW.parseSummary('{"rfidStock":"12.5","systemStock":"abc","untaggedStock":"NaN"}');
  assert.equal(s.rfidStock, 12.5);
  assert.equal(s.systemStock, 0);
  assert.equal(s.untaggedStock, 0);
  assert.deepEqual(NW.parseSummary('{"data":{"rfidStock":4,"systemStock":5,"untaggedStock":1}}'),
    { systemStock: 5, rfidStock: 4, untaggedStock: 1 });
});

test("ledger page: odd rows, EPC values and cursors", () => {
  const led = new NW.Ledger();
  const next = NW.parseLedgerPage('{"data":[null,5,'
    + '{"warehouseId":"' + WH + '","quantity":"4","epcs":["A",null," ","null",123]},'
    + '{"warehouseId":"' + WH + '","epcs":["Z"]},'
    + '{"warehouseId":"' + WH + '","quantity":"x","epcs":["Y"]},'
    + '{"warehouseId":null,"quantity":1,"epcs":["N"]}'
    + '],"nextAfter":"9"}', WH, led);
  assert.equal(next, 9);
  assert.equal(led.rows, 4); // only object rows count
  assert.deepEqual([...led.balance.entries()], [["A", 0.8], ["123", 0.8], ["Z", 0], ["Y", 0]]);
  assert.deepEqual(led.epcs(), ["A", "123", "Z", "Y"]);
  assert.equal(NW.parseLedgerPage('{"data":[{"warehouseId":"' + WH + '","quantity":1,"epcs":["B"]}],"nextAfter":null}', WH, led), -1);
  assert.equal(NW.parseLedgerPage('{"data":[{"warehouseId":"' + WH + '","quantity":1,"epcs":["B"]}]}', WH, led), -1);
  assert.equal(NW.parseLedgerPage("{}", WH, led), -1);
  assert.equal(NW.parseLedgerPage("  []  ", WH, led), -1);
  assert.throws(() => NW.parseLedgerPage("<html>", WH, led));
});

test("tags are sorted by UTF-16 code unit like Java compareTo, not by locale", () => {
  const led = new NW.Ledger();
  NW.parseLedgerPage('{"data":[{"warehouseId":"' + WH + '","quantity":4,"epcs":["e2","E3","_x","E1"]}]}', WH, led);
  assert.deepEqual(led.inStock().map((e) => e.epc), ["E1", "E3", "_x", "e2"]);
  const list = [NW.Epc("b", 1), NW.Epc("B", 1), NW.Epc("a", 1), NW.Epc("A", 1)];
  NW.sortEpcs(list);
  assert.deepEqual(list.map((e) => e.epc), ["A", "B", "a", "b"]);
});

test("single EPC answer: case-insensitive status and warehouse, wrapped or not", () => {
  assert.deepEqual(NW.parseEpc('{"status":"ACTIVE","warehouseId":"' + WH.toUpperCase() + '"}', WH), [1, 0]);
  assert.deepEqual(NW.parseEpc('{"data":{"status":"active","warehouseId":"' + WH + '","baseQuantity":2}}', WH), [1, 2]);
  assert.deepEqual(NW.parseEpc('{"status":"active","warehouseId":"' + WH + '","baseQuantity":"NaN"}', WH), [1, 0]);
  assert.deepEqual(NW.parseEpc('{"status":null,"warehouseId":"' + WH + '"}', WH), [0, 0]);
});

test("round3 rounds half up like Java Math.round, never gives -0 or NaN", () => {
  assert.equal(NW.round3(0.0005), 0.001);
  assert.ok(Object.is(NW.round3(-0.0005), 0));
  assert.ok(Object.is(NW.round3(-0.0004), 0));
  assert.equal(NW.round3(1.23456), 1.235);
  assert.equal(NW.round3(1 / 3), 0.333);
  assert.equal(NW.round3(NaN), 0);
});

test("tag line formats quantities like CircaClient.qty (round half even, dot thousands, comma decimals)", () => {
  const s = NW.EpcStock();
  s.found = true;
  s.consistent = true;
  s.epcCount = 1;
  s.baseUnit = "cái";
  s.epcQuantity = 0.25;
  assert.equal(NW.line(s), "1 thẻ · 0,2 cái");
  s.epcQuantity = 0.05;
  assert.equal(NW.line(s), "1 thẻ · 0 cái");
  s.epcQuantity = 1234.5;
  assert.equal(NW.line(s), "1 thẻ · 1.234,5 cái");
  s.epcQuantity = 1234567;
  assert.equal(NW.line(s), "1 thẻ · 1.234.567 cái");
  s.epcQuantity = 2.96;
  assert.equal(NW.line(s), "1 thẻ · 3 cái");
  s.baseUnit = null;
  s.epcQuantity = 12.34;
  assert.equal(NW.line(s), "1 thẻ · 12,3");
});

test("describeError: other shapes", () => {
  const r = reply();
  NW.describeError(500, "", r);
  assert.equal(r.errorCode, "HTTP_500");
  assert.equal(r.message, "Nextwaves lỗi HTTP 500");
  NW.describeError(400, '{"error":"Bad thing"}', r);
  assert.equal(r.message, "Nextwaves lỗi HTTP 400: Bad thing");
  NW.describeError(400, '{"message":"top","error":{"code":"E","message":"inner"}}', r);
  assert.equal(r.errorCode, "E");
  assert.equal(r.message, "Nextwaves lỗi HTTP 400: top");
  NW.describeError(500, "[1,2]", r);
  assert.equal(r.errorCode, "HTTP_500");
  NW.describeError(0, "", r);
  assert.equal(r.message, "Nextwaves lỗi ");
  NW.describeError(403, "", r);
  assert.equal(r.message, "Khóa Nextwaves không có quyền với kho này.");
  NW.describeError(401, "", r);
  assert.equal(r.message, "Khóa Nextwaves sai hoặc đã hết hạn. Mở lại link cài đặt do quản lý gửi.");
  NW.describeError(429, "", r);
  assert.equal(r.message, "Nextwaves đang giới hạn số lần gọi. Bấm LÀM MỚI sau ít giây.");
});

test("paths are encoded like Java URLEncoder + %20", () => {
  assert.equal(NW.labelRunPath("a!b'c(d)e~f*g-h_i.j"), "/printing/labels/generations/a%21b%27c%28d%29e%7Ef*g-h_i.j");
  assert.equal(NW.labelRunPath("Đ+x"), "/printing/labels/generations/%C4%90%2Bx");
  assert.equal(NW.labelRunPath("a\uD800b"), "/printing/labels/generations/a%3Fb");
  assert.equal(NW.labelRunPath(null), "/printing/labels/generations/");
  assert.equal(NW.ledgerPath("p 1", WH, 7), "/stock/ledger?productId=p%201&warehouseId=" + WH + "&limit=1000&afterLedgerNumber=7");
});

test("sameCode and the label run parser on odd input", () => {
  assert.equal(NW.sameCode(null, "x"), false);
  assert.equal(NW.sameCode("x", null), false);
  assert.equal(NW.sameCode(" https://a/b/C1?x ", " c1 "), true);
  assert.equal(NW.sameCode("https://a/b/C1/", "C1"), false);
  const run = NW.parseLabelRun('{"data":{"parentQr":"P1","summary":{"total":"5","mapped":1},'
    + '"children":[null,{"unitUid":"U1","mapped":"true","epc":"E1"},{"unitUid":"U2","mapped":true,"epc":null}]}}', "U2");
  assert.equal(run.found, true);
  assert.equal(run.parentQr, "P1");
  assert.equal(run.total, 5);
  assert.equal(run.mapped, 1);
  assert.equal(run.unitUid, "U2");
  assert.equal(run.epc, null);
  assert.equal(NW.runLine(run), "5 tem · 1 đã gắn EPC");
  const none = NW.parseLabelRun('{"parentQr":null,"children":[]}', "X");
  assert.equal(none.found, false);
  assert.equal(NW.runLine(none), null);
  assert.equal(NW.runLine(null), null);
});

test("labelRows: UID and EPC rows of the detail popup, one row when UID = EPC", () => {
  const epcRun = NW.parseLabelRun(EPC_RUN, "B51A217125B970000000266B");
  assert.deepEqual(NW.labelRows(epcRun), [
    { label: "UID = EPC", value: "B51A217125B970000000266B", mono: true },
  ]);
  const childRun = NW.parseLabelRun(RUN, "1794363702000C11");
  assert.deepEqual(NW.labelRows(childRun), [
    { label: "UID", value: "1794363702000C11", mono: true },
    { label: "EPC", value: "E280691500005029AFE121CF", mono: true },
    { label: "Lần in của Parent QR", value: "3 tem · 2 đã gắn EPC", mono: false },
  ]);
  const unmapped = NW.parseLabelRun(RUN, "1794363615015C11");
  assert.deepEqual(NW.labelRows(unmapped), [
    { label: "UID", value: "1794363615015C11", mono: true },
    { label: "EPC", value: "chưa gắn thẻ", mono: false },
    { label: "Lần in của Parent QR", value: "3 tem · 2 đã gắn EPC", mono: false },
  ]);
  // Parent of several labels: only the run line.
  assert.deepEqual(NW.labelRows(NW.parseLabelRun(RUN, "1792663313190C187")), [
    { label: "Lần in của Parent QR", value: "3 tem · 2 đã gắn EPC", mono: false },
  ]);
  assert.deepEqual(NW.labelRows(NW.LabelRun()), []);
  assert.deepEqual(NW.labelRows(null), []);
});

test("nwAuthorizationHeader: a bare key gets Bearer, a full header passes", () => {
  assert.equal(NW.nwAuthorizationHeader("nwc_pk_a:nwc_sk_b"), "Bearer nwc_pk_a:nwc_sk_b");
  assert.equal(NW.nwAuthorizationHeader("Bearer nwc_pk_a:nwc_sk_b"), "Bearer nwc_pk_a:nwc_sk_b");
  assert.equal(NW.nwAuthorizationHeader(""), "");
  assert.equal(NW.nwAuthorizationHeader(null), "");
  assert.equal(NW.nwAuthorizationHeader(" x"), "Bearer  x");
});

// ================================================================== JS port: fetch layer

const KEY = "nwc_pk_test:nwc_sk_test";
const HEADERS = { Accept: "application/json", Authorization: "Bearer " + KEY };
const PID = "45bd0fc9-c0cc-4ac5-8bee-d9b84468845e";
const PRODUCT = { id: PID, identifier: "CIRCA-10871", title: "Bao cao su durex", baseUnit: "cái" };

/** A fake fetch: handler(url, init, n) returns {status, body} (or a promise of it). */
function fakeFetch(handler) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    const r = await handler(url, init, calls.length);
    return { status: r.status, text: async () => (r.body === undefined ? "" : r.body) };
  };
  return { fetch, calls };
}

function res(status, body) {
  return { status, body: body === undefined ? "" : typeof body === "string" ? body : JSON.stringify(body) };
}

function noSleep() {
  throw new Error("unexpected back-off");
}

function assertGet(call, path) {
  assert.equal(call.url, NW.BASE_URL + path);
  assert.equal(call.init.method, "GET");
  assert.deepEqual(call.init.headers, HEADERS);
  assert.equal(call.init.cache, "no-store");
  assert.ok(call.init.signal instanceof AbortSignal);
}

test("product: GET /products/by-external/{id} with Accept and Bearer headers", async () => {
  const f = fakeFetch(() => res(200, { id: PID, productIdentifier: "CIRCA-1467", title: "Vita C", baseUnitOfMeasure: "viên" }));
  const r = await NW.product(KEY, 1467, { fetch: f.fetch, sleep: noSleep });
  assert.equal(f.calls.length, 1);
  assertGet(f.calls[0], "/products/by-external/1467");
  assert.equal(r.ok, true);
  assert.equal(r.http, 200);
  assert.equal(r.errorCode, null);
  assert.equal(r.message, null);
  assert.deepEqual(r.value, { id: PID, identifier: "CIRCA-1467", title: "Vita C", baseUnit: "viên" });
});

test("product: a full Bearer header is sent unchanged", async () => {
  const f = fakeFetch(() => res(200, { id: "x" }));
  await NW.product("Bearer " + KEY, 1, { fetch: f.fetch });
  assert.equal(f.calls[0].init.headers.Authorization, "Bearer " + KEY);
});

test("product: 404 is an ok reply with no value; missing id and bad JSON are BAD_RESPONSE", async () => {
  let r = await NW.product(KEY, 1, { fetch: fakeFetch(() => res(404, { code: "NOT_FOUND" })).fetch });
  assert.equal(r.ok, true);
  assert.equal(r.http, 404);
  assert.equal(r.value, null);
  assert.equal(r.errorCode, null);
  assert.equal(r.message, null);

  r = await NW.product(KEY, 1, { fetch: fakeFetch(() => res(200, { title: "x" })).fetch });
  assert.equal(r.ok, false);
  assert.equal(r.value, null);
  assert.equal(r.errorCode, "BAD_RESPONSE");
  assert.equal(r.message, "Phản hồi Nextwaves không hợp lệ: thiếu id sản phẩm");

  r = await NW.product(KEY, 1, { fetch: fakeFetch(() => res(200, "<html>")).fetch });
  assert.equal(r.ok, false);
  assert.equal(r.errorCode, "BAD_RESPONSE");
  assert.ok(r.message.startsWith("Phản hồi Nextwaves không hợp lệ: "), r.message);

  r = await NW.product(KEY, 1, { fetch: fakeFetch(() => res(401, { code: "UNAUTHORIZED" })).fetch });
  assert.equal(r.ok, false);
  assert.equal(r.http, 401);
  assert.equal(r.errorCode, "UNAUTHORIZED");
  assert.equal(r.message, "Khóa Nextwaves sai hoặc đã hết hạn. Mở lại link cài đặt do quản lý gửi.");
  assert.equal(r.networkError, false);
});

test("warehouses: GET /warehouses, transit and closed left out", async () => {
  const f = fakeFetch(() => res(200, [
    { id: WH.toUpperCase(), name: "CIRCA LUMINA", code: "406000", locationType: "warehouse", closedAt: null },
    { id: "e7c83efa-1af1-4b92-8431-538af304e8de", name: "In transit", locationType: "transit" },
  ]));
  const r = await NW.warehouses(KEY, { fetch: f.fetch });
  assertGet(f.calls[0], "/warehouses");
  assert.equal(r.ok, true);
  assert.deepEqual(r.value, [{ id: WH, name: "CIRCA LUMINA", code: "406000" }]);

  const bad = await NW.warehouses(KEY, { fetch: fakeFetch(() => res(500, { message: "down" })).fetch });
  assert.equal(bad.ok, false);
  assert.equal(bad.errorCode, "HTTP_500");
  assert.equal(bad.message, "Nextwaves lỗi HTTP 500: down");
  assert.equal(bad.value, null);
});

/** A fake NW for epcStock: summary, ledger pages keyed by cursor, and per-EPC answers. */
function fakeNw({ summary, pages, epc }) {
  return fakeFetch(async (url) => {
    const path = url.slice(NW.BASE_URL.length);
    if (path.startsWith("/stock/summary?")) return typeof summary === "function" ? summary() : res(200, summary);
    if (path.startsWith("/stock/ledger?")) {
      const after = Number(/afterLedgerNumber=(\d+)$/.exec(path)[1]);
      const page = typeof pages === "function" ? pages(after) : pages[after];
      return page && page.status ? page : res(200, page === undefined ? { data: [], nextAfter: after } : page);
    }
    if (path.startsWith("/integrations/circa/epcs/")) return epc(decodeURIComponent(path.slice(25)), path);
    throw new Error("unexpected path " + path);
  });
}

function row(n, quantity, epcs, wh) {
  return { ledgerNumber: n, warehouseId: wh || WH, quantity, epcs };
}

test("epcStock: summary, then ledger pages by afterLedgerNumber until an empty page", async () => {
  const f = fakeNw({
    summary: { systemStock: 1110, rfidStock: 1107, untaggedStock: 3 },
    pages: {
      0: { data: [row(1, 6, ["E2", "E1"]), row(2, -3, ["E1"], WH.toUpperCase()), row(3, 10, ["E3"], OTHER)], nextAfter: 3 },
      3: { data: [row(4, 1104, ["E4"]), row(5, -2, ["E4"])], nextAfter: 5 },
      5: { data: [row(7, 2, [{ epc: "E5" }, { epc: "E6" }])], nextAfter: 7 },
      7: { data: [], nextAfter: 7 },
    },
    epc: () => {
      throw new Error("no per-EPC call expected");
    },
  });
  let t = 1000;
  const r = await NW.epcStock(KEY, PRODUCT, WH.toUpperCase(), { fetch: f.fetch, now: () => (t += 10), sleep: noSleep });
  assert.equal(f.calls.length, 5);
  assertGet(f.calls[0], "/stock/summary?productId=" + PID + "&warehouseId=" + WH);
  const base = "/stock/ledger?productId=" + PID + "&warehouseId=" + WH + "&limit=1000&afterLedgerNumber=";
  assertGet(f.calls[1], base + "0");
  assertGet(f.calls[2], base + "3");
  assertGet(f.calls[3], base + "5");
  assertGet(f.calls[4], base + "7");
  assert.equal(r.ok, true);
  assert.equal(r.errorCode, null);
  assert.equal(r.message, null);
  assert.deepEqual(r.value, {
    found: true, warehouseId: WH, warehouseName: null,
    epcs: [{ epc: "E2", quantity: 3 }, { epc: "E4", quantity: 1102 }, { epc: "E5", quantity: 1 }, { epc: "E6", quantity: 1 }],
    baseUnit: "cái", epcCount: 4, epcQuantity: 1107, rfidStock: 1107, systemStock: 1110, untaggedStock: 3,
    consistent: true, verified: false, fetchedAt: 1020,
  });
  assert.equal(r.elapsedMs, 20);
  assert.equal(NW.line(r.value), "4 thẻ · 1.107 cái");
});

test("epcStock: paging stops when the cursor does not move, and after MAX_LEDGER_PAGES pages", async () => {
  let f = fakeNw({
    summary: { rfidStock: 1 },
    pages: { 0: { data: [row(1, 1, ["A"])], nextAfter: 0 } },
  });
  let r = await NW.epcStock(KEY, PRODUCT, WH, { fetch: f.fetch });
  assert.equal(f.calls.length, 2);
  assert.equal(r.value.epcCount, 1);

  // A bare array (no cursor) also ends paging.
  f = fakeNw({ summary: { rfidStock: 1 }, pages: { 0: [row(1, 1, ["A"])] } });
  r = await NW.epcStock(KEY, PRODUCT, WH, { fetch: f.fetch });
  assert.equal(f.calls.length, 2);

  // A server that never stops paging: 50 ledger calls, then the count so far.
  f = fakeNw({
    summary: { rfidStock: 50 },
    pages: (after) => ({ data: [row(after + 1, 1, ["E" + after])], nextAfter: after + 1 }),
  });
  r = await NW.epcStock(KEY, PRODUCT, WH, { fetch: f.fetch });
  assert.equal(f.calls.length, 1 + NW.MAX_LEDGER_PAGES);
  assert.ok(f.calls[50].url.endsWith("&afterLedgerNumber=49"));
  assert.equal(r.ok, true);
  assert.equal(r.value.epcCount, 50);
  assert.equal(r.value.consistent, true);
});

test("epcStock: errors in summary or ledger end the call with that error", async () => {
  let f = fakeNw({ summary: () => res(401, { code: "UNAUTHORIZED" }), pages: {} });
  let t = 0;
  let r = await NW.epcStock(KEY, PRODUCT, WH, { fetch: f.fetch, now: () => (t += 5) });
  assert.equal(f.calls.length, 1);
  assert.equal(r.ok, false);
  assert.equal(r.value, null);
  assert.equal(r.errorCode, "UNAUTHORIZED");
  assert.equal(r.elapsedMs, 5);

  f = fakeNw({ summary: () => res(200, "oops"), pages: {} });
  r = await NW.epcStock(KEY, PRODUCT, WH, { fetch: f.fetch });
  assert.equal(r.errorCode, "BAD_RESPONSE");
  assert.equal(f.calls.length, 1);

  f = fakeNw({ summary: { rfidStock: 0 }, pages: { 0: { data: [row(1, 1, ["A"])], nextAfter: 1 }, 1: res(503, "") } });
  r = await NW.epcStock(KEY, PRODUCT, WH, { fetch: f.fetch });
  assert.equal(r.ok, false);
  assert.equal(r.errorCode, "HTTP_503");
  assert.equal(r.message, "Nextwaves lỗi HTTP 503");

  f = fakeNw({ summary: { rfidStock: 0 }, pages: { 0: res(200, "{bad") } });
  r = await NW.epcStock(KEY, PRODUCT, WH, { fetch: f.fetch });
  assert.equal(r.errorCode, "BAD_RESPONSE");
  assert.equal(r.value, null);
});

/** Ledger page giving each of n EPCs a balance of 1. */
function ledgerOf(n) {
  const data = [];
  for (let i = 1; i <= n; i++) data.push(row(i, 1, ["E" + String(i).padStart(3, "0")]));
  return { 0: { data, nextAfter: n } };
}

test("epcStock: ledger off by more than 0.01 asks NW about each EPC, at most 4 at a time", async () => {
  let inFlight = 0;
  let maxInFlight = 0;
  const f = fakeNw({
    summary: { rfidStock: 7.5 },
    pages: ledgerOf(10),
    epc: async (epc) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 2));
      inFlight--;
      const n = Number(epc.slice(1));
      if (n === 8) return res(404, { code: "NOT_FOUND" }); // unknown tag: not in stock
      if (n === 9) return res(200, { status: "sold", warehouseId: WH });
      if (n === 10) return res(200, { status: "active", warehouseId: OTHER, baseQuantity: 1 });
      return res(200, { status: "active", warehouseId: WH, baseQuantity: n === 7 ? 1.5 : 1, unitUid: epc });
    },
  });
  const r = await NW.epcStock(KEY, PRODUCT, WH, { fetch: f.fetch, now: () => 7 });
  const epcCalls = f.calls.filter((c) => c.url.includes("/integrations/circa/epcs/"));
  assert.equal(epcCalls.length, 10);
  assert.equal(maxInFlight, 4);
  for (const c of epcCalls) assertGet(c, c.url.slice(NW.BASE_URL.length));
  assert.deepEqual(epcCalls.map((c) => c.url.slice(-4)).sort(), [
    "E001", "E002", "E003", "E004", "E005", "E006", "E007", "E008", "E009", "E010"]);
  assert.equal(r.ok, true);
  assert.equal(r.value.verified, true);
  assert.equal(r.value.consistent, true);
  assert.equal(r.value.epcCount, 7);
  assert.equal(r.value.epcQuantity, 7.5);
  assert.deepEqual(r.value.epcs.map((e) => e.epc), ["E001", "E002", "E003", "E004", "E005", "E006", "E007"]);
  assert.equal(r.value.epcs[6].quantity, 1.5);
  assert.equal(NW.line(r.value), "7 thẻ · 7,5 cái");
});

test("epcStock: within 0.01 of rfidStock is consistent; 0.02 off asks NW per EPC", async () => {
  const epc = () => res(200, { status: "active", warehouseId: WH, baseQuantity: 1 });
  let f = fakeNw({ summary: { rfidStock: 1.005 }, pages: ledgerOf(1), epc });
  let r = await NW.epcStock(KEY, PRODUCT, WH, { fetch: f.fetch });
  assert.equal(r.value.consistent, true);
  assert.equal(r.value.verified, false);
  assert.equal(f.calls.filter((c) => c.url.includes("/epcs/")).length, 0);

  f = fakeNw({ summary: { rfidStock: 1.02 }, pages: ledgerOf(1), epc });
  r = await NW.epcStock(KEY, PRODUCT, WH, { fetch: f.fetch });
  assert.equal(f.calls.filter((c) => c.url.includes("/epcs/")).length, 1);
  assert.equal(r.value.verified, true);
  assert.equal(r.value.consistent, false);
});

test("epcStock: per-EPC fallback with EPCs that need encoding, and a still-wrong total", async () => {
  const f = fakeNw({
    summary: { rfidStock: 5 },
    pages: { 0: { data: [row(1, 2, ["B 1/x", "A?"])], nextAfter: 1 } },
    epc: (epc) => res(200, { status: "active", warehouseId: WH, baseQuantity: 1 }),
  });
  const r = await NW.epcStock(KEY, PRODUCT, WH, { fetch: f.fetch });
  const urls = f.calls.filter((c) => c.url.includes("/epcs/")).map((c) => c.url.slice(NW.BASE_URL.length)).sort();
  assert.deepEqual(urls, ["/integrations/circa/epcs/A%3F", "/integrations/circa/epcs/B%201%2Fx"]);
  assert.equal(r.value.verified, true);
  assert.equal(r.value.consistent, false);
  assert.deepEqual(r.value.epcs, [{ epc: "A?", quantity: 1 }, { epc: "B 1/x", quantity: 1 }]);
  assert.equal(NW.line(r.value), "2 thẻ · 2 cái (chưa khớp NW)");
});

test("epcStock: a failed per-EPC call keeps the ledger count, marked as not matching", async () => {
  let started = 0;
  const f = fakeNw({
    summary: { rfidStock: 3 },
    pages: ledgerOf(12),
    epc: async (epc) => {
      started++;
      await new Promise((resolve) => setTimeout(resolve, 1));
      if (epc === "E002") return res(500, "");
      return res(200, { status: "active", warehouseId: WH, baseQuantity: 1 });
    },
  });
  const r = await NW.epcStock(KEY, PRODUCT, WH, { fetch: f.fetch });
  assert.equal(r.ok, true);
  assert.equal(r.value.verified, false);
  assert.equal(r.value.consistent, false);
  assert.equal(r.value.epcCount, 12);
  assert.equal(r.value.epcQuantity, 12);
  assert.equal(NW.line(r.value), "12 thẻ · 12 cái (chưa khớp NW)");
  assert.ok(started < 12, "no new per-EPC call after a failure (started " + started + ")");
});

test("epcStock: per-EPC fallback is skipped above MAX_VERIFY EPCs, done at exactly MAX_VERIFY", async () => {
  let f = fakeNw({
    summary: { rfidStock: 0 },
    pages: ledgerOf(201),
    epc: () => {
      throw new Error("no per-EPC call expected");
    },
  });
  let r = await NW.epcStock(KEY, PRODUCT, WH, { fetch: f.fetch });
  assert.equal(f.calls.length, 3); // summary, ledger page, empty ledger page
  assert.equal(r.value.verified, false);
  assert.equal(r.value.consistent, false);
  assert.equal(NW.line(r.value), "201 thẻ · 201 cái (chưa khớp NW)");

  f = fakeNw({
    summary: { rfidStock: 0 },
    pages: ledgerOf(200),
    epc: () => res(200, { status: "sold", warehouseId: WH }),
  });
  r = await NW.epcStock(KEY, PRODUCT, WH, { fetch: f.fetch });
  assert.equal(f.calls.length, 3 + 200);
  assert.equal(r.value.verified, true);
  assert.equal(r.value.consistent, true);
  assert.equal(NW.line(r.value), "0 thẻ");
});

test("429: back off 1 s then retry; six 429 answers give up with the limit message", async () => {
  let sleeps = [];
  const sleep = async (ms) => {
    sleeps.push(ms);
  };
  let f = fakeFetch((url, init, n) => (n === 1 ? res(429, "") : res(200, { id: "x" })));
  let r = await NW.product(KEY, 5, { fetch: f.fetch, sleep });
  assert.deepEqual(sleeps, [1000]);
  assert.equal(f.calls.length, 2);
  assert.equal(r.ok, true);
  assert.equal(r.http, 200);

  sleeps = [];
  f = fakeFetch(() => res(429, ""));
  r = await NW.product(KEY, 5, { fetch: f.fetch, sleep });
  assert.deepEqual(sleeps, [1000, 2000, 3000, 4000, 5000]);
  assert.equal(f.calls.length, 6);
  assert.equal(r.ok, false);
  assert.equal(r.http, 429);
  assert.equal(r.errorCode, "HTTP_429");
  assert.equal(r.message, "Nextwaves đang giới hạn số lần gọi. Bấm LÀM MỚI sau ít giây.");

  sleeps = [];
  f = fakeFetch(() => res(429, { code: "RATE_LIMITED" }));
  r = await NW.labelRun(KEY, "C1", { fetch: f.fetch, sleep });
  assert.equal(r.errorCode, "RATE_LIMITED");
  assert.equal(sleeps.length, 5);
});

test("timeout: no answer within connect + read budget is a TIMEOUT network error", async () => {
  const hang = (url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(new DOMException("The operation was aborted.", "AbortError")));
  });
  let r = await NW.product(KEY, 1, { fetch: hang, timeoutMs: 20 });
  assert.equal(r.ok, false);
  assert.equal(r.http, 0);
  assert.equal(r.errorCode, "TIMEOUT");
  assert.equal(r.message, "Nextwaves không phản hồi kịp (mạng yếu hoặc máy chủ chậm). Quét lại sau.");
  assert.equal(r.networkError, true);

  r = await NW.product(KEY, 1, { fetch: hang, connectTimeoutMs: 5, readTimeoutMs: 10 });
  assert.equal(r.errorCode, "TIMEOUT");

  // The budget also covers reading the body; an HTTP status came back, so not a network error.
  const slowBody = async (url, init) => ({
    status: 200,
    text: () => new Promise((resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    }),
  });
  r = await NW.product(KEY, 1, { fetch: slowBody, timeoutMs: 20 });
  assert.equal(r.errorCode, "TIMEOUT");
  assert.equal(r.http, 200);
  assert.equal(r.networkError, false);
});

test("timeout: default budget is 8 s connect + 20 s read", async () => {
  const realSetTimeout = globalThis.setTimeout;
  const delays = [];
  globalThis.setTimeout = (fn, ms, ...rest) => {
    delays.push(ms);
    return realSetTimeout(fn, ms, ...rest);
  };
  try {
    await NW.product(KEY, 1, { fetch: fakeFetch(() => res(200, { id: "x" })).fetch });
  } finally {
    globalThis.setTimeout = realSetTimeout;
  }
  assert.deepEqual(delays, [28000]);
});

test("fetch rejections map to the Java network messages", async () => {
  let r = await NW.product(KEY, 1, { fetch: async () => { throw new TypeError("Failed to fetch"); } });
  assert.equal(r.ok, false);
  assert.equal(r.errorCode, "CONNECT");
  assert.equal(r.message, "Không kết nối được tới api-circa.nextwaves.app. Mạng Wi-Fi có thể đang chặn, thử Wi-Fi khác hoặc 4G.");
  assert.equal(r.networkError, true);

  r = await NW.product(KEY, 1, { fetch: async () => { throw new Error("boom"); } });
  assert.equal(r.errorCode, "NETWORK");
  assert.equal(r.message, "Không gọi được Nextwaves: boom");
  assert.equal(r.networkError, true);

  // Failing while reading the body after an HTTP status is not a connectivity problem.
  r = await NW.product(KEY, 1, {
    fetch: async () => ({ status: 502, text: async () => { throw new TypeError("network error"); } }),
  });
  assert.equal(r.errorCode, "NETWORK");
  assert.equal(r.message, "Không gọi được Nextwaves: network error");
  assert.equal(r.http, 502);
  assert.equal(r.networkError, false);
});

test("offline device: a rejected fetch is NO_NETWORK with the Java message", async () => {
  const reject = async () => {
    throw new TypeError("Load failed");
  };
  for (const onLine of [false, () => false]) {
    const r = await NW.product(KEY, 1, { fetch: reject, onLine });
    assert.equal(r.errorCode, "NO_NETWORK");
    assert.equal(r.message, "Máy chưa có Internet: không tìm thấy máy chủ api-circa.nextwaves.app. Kiểm tra Wi-Fi / 4G rồi quét lại.");
    assert.equal(r.networkError, true);
  }
  let r = await NW.product(KEY, 1, { fetch: reject, onLine: () => true });
  assert.equal(r.errorCode, "CONNECT");
  // An HTTP status came back: not an offline problem even if the flag says so.
  r = await NW.product(KEY, 1, {
    fetch: async () => ({ status: 200, text: async () => { throw new TypeError("network error"); } }),
    onLine: false,
  });
  assert.equal(r.errorCode, "NETWORK");
});

test("a fetch that ignores the abort signal still times out and can still be cancelled", async () => {
  const deaf = () => new Promise(() => {});
  let r = await NW.product(KEY, 1, { fetch: deaf, timeoutMs: 15 });
  assert.equal(r.errorCode, "TIMEOUT");
  const deafBody = async () => ({ status: 200, text: () => new Promise(() => {}) });
  r = await NW.product(KEY, 1, { fetch: deafBody, timeoutMs: 15 });
  assert.equal(r.errorCode, "TIMEOUT");
  assert.equal(r.networkError, false);
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 5);
  r = await NW.product(KEY, 1, { fetch: deaf, signal: ac.signal, timeoutMs: 5000 });
  assert.equal(r.errorCode, "CANCELLED");
});

test("cancel: an aborted caller signal ends the call with Đã hủy", async () => {
  const ac = new AbortController();
  const hang = (url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
  });
  setTimeout(() => ac.abort(), 5);
  let r = await NW.product(KEY, 1, { fetch: hang, signal: ac.signal });
  assert.equal(r.ok, false);
  assert.equal(r.errorCode, "CANCELLED");
  assert.equal(r.message, "Đã hủy");

  // Already aborted: no request at all.
  const f = fakeFetch(() => res(200, { id: "x" }));
  r = await NW.product(KEY, 1, { fetch: f.fetch, signal: ac.signal });
  assert.equal(f.calls.length, 0);
  assert.equal(r.errorCode, "CANCELLED");

  // Aborted during the 429 back-off: no retry.
  const ac2 = new AbortController();
  const f2 = fakeFetch(() => res(429, ""));
  r = await NW.product(KEY, 1, { fetch: f2.fetch, signal: ac2.signal, sleep: async () => ac2.abort() });
  assert.equal(f2.calls.length, 1);
  assert.equal(r.errorCode, "CANCELLED");
  assert.equal(r.message, "Đã hủy");
});

test("a key with characters a header cannot carry is BAD_REQUEST, nothing is sent", async () => {
  for (const key of ["nwc_pk_á", "a\nb", "a\u007Fb"]) {
    const f = fakeFetch(() => res(200, { id: "x" }));
    const r = await NW.product(key, 1, { fetch: f.fetch });
    assert.equal(f.calls.length, 0, JSON.stringify(key));
    assert.equal(r.ok, false);
    assert.equal(r.errorCode, "BAD_REQUEST");
    assert.equal(r.message, "Khóa Nextwaves có ký tự không hợp lệ. Mở lại link cài đặt do quản lý gửi.");
  }
});

test("labelRun: GET the encoded code; 404 CIRCA_LABEL_GENERATION_NOT_FOUND is an ok reply, not found", async () => {
  const code = "https://qr.v2.circa.vn/item/1794363702000C11";
  let f = fakeFetch(() => res(200, RUN));
  let r = await NW.labelRun(KEY, code, { fetch: f.fetch, now: () => 4242 });
  assertGet(f.calls[0], "/printing/labels/generations/https%3A%2F%2Fqr.v2.circa.vn%2Fitem%2F1794363702000C11");
  assert.equal(r.ok, true);
  assert.equal(r.value.found, true);
  assert.equal(r.value.parentQr, "1792663313190C187");
  assert.equal(r.value.epc, "E280691500005029AFE121CF");
  assert.equal(r.value.fetchedAt, 4242);

  f = fakeFetch(() => res(404, { code: "CIRCA_LABEL_GENERATION_NOT_FOUND", message: "Label generation not found" }));
  r = await NW.labelRun(KEY, "1794363702000C99", { fetch: f.fetch, now: () => 99 });
  assert.equal(r.ok, true);
  assert.equal(r.http, 404);
  assert.equal(r.errorCode, null);
  assert.equal(r.message, null);
  assert.deepEqual(r.value, {
    found: false, parentQr: null, unitUid: null, epc: null, tagStatus: null, total: 0, mapped: 0, fetchedAt: 99,
  });

  r = await NW.labelRun(KEY, "C", { fetch: fakeFetch(() => res(500, { code: "X", message: "boom" })).fetch });
  assert.equal(r.ok, false);
  assert.equal(r.value, null);
  assert.equal(r.message, "Nextwaves lỗi HTTP 500: boom");

  r = await NW.labelRun(KEY, "C", { fetch: fakeFetch(() => res(200, "[]")).fetch });
  assert.equal(r.ok, false);
  assert.equal(r.errorCode, "BAD_RESPONSE");
});
