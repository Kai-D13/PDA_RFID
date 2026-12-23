import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TEM_THUONG, TEM_GAP, OTHER_TAG, UNCONFIGURED, NOT_IN_DATA, ERROR, CONFIG,
  statusForTag, headline, shortTag, tagColor, isTag, hasProduct, displayName,
  qty, signedQty, stockQtyLine, nwCountLine, runLine, tagLabel, tagLine, moveLabel, fold,
  stockSummary, nwSummary, parentSummary, lotRowsFromStock, buildHistoryView,
  timeHms, shortDateTime,
  cardView, productLines, stockLine, nwLine, parentLine, warningLine, lotRows, historyRow,
  countersText, countScan, headerView, detailView, epcListView, imageView, stockHistoryView,
  storeListView, cameraErrorView, SETUP_NEEDED, LOCKDOWN_TEXT, SCAN_HINT, FIND_HINT,
} from "../js/view.js";

const at = (h, m, s) => new Date(2026, 11, 5, h, m, s).getTime();
const NBSP = " ";

function detail1467() {
  return {
    productId: 1467, name: "Vita C Glucose Mekophar (Hộp/46 túi/24 viên)",
    volumes: "Hộp 46 túi x 24 viên ngậm", registration: "893100929424", images: [],
    units: [
      { name: "hộp", rate: 1104, base: false, rfid: true },
      { name: "túi", rate: 24, base: false, rfid: false },
      { name: "viên", rate: 1, base: true, rfid: false },
    ],
  };
}

function res(over) {
  return Object.assign({
    status: TEM_THUONG, tagType: "temthuong", productId: -1, productName: null, rfidUnit: null,
    tagSource: null, localTag: null, input: null, byProductId: false, code: null, source: null,
    warning: null, error: null, elapsedMs: 0, time: at(14, 30, 15), sku: null, lot: null, expiry: null,
    qrUnit: null, images: [], storeLabel: null, stock: null, detail: null, stockError: null,
    stockLoading: false, nw: null, nwError: null, nwSetup: false, nwLoading: false,
    parentQr: null, parentSelf: false, run: null, parentError: null, parentLoading: false,
  }, over || {});
}

// ---- formatters ported from CircaClient / NextwavesClient (inputs and outputs from LogicTest etc.)

test("qty: Vietnamese grouping, one decimal at most", () => {
  assert.equal(qty(0), "0");
  assert.equal(qty(1234567), "1.234.567");
  assert.equal(qty(1234.5), "1.234,5");
  assert.equal(qty(2.96), "3");
  assert.equal(qty(-1250), "-1.250");
});

test("signedQty", () => {
  assert.equal(signedQty(20), "+20");
  assert.equal(signedQty(-1250), "-1.250");
  assert.equal(signedQty(2.5), "+2,5");
  assert.equal(signedQty(0), "0");
});

test("stockQtyLine converts to the RFID unit (LogicTest.convertsStockToTheRfidUnit)", () => {
  const d = detail1467();
  const s = { baseUnit: "viên", onHand: 3312, skus: [] };
  assert.equal(stockQtyLine(s, d, "hộp"), "3.312 viên = 3 hộp");
  assert.equal(stockQtyLine(s, d, "túi"), "3.312 viên = 138 túi");
  s.onHand = 1656;
  assert.equal(stockQtyLine(s, d, "hộp"), "1.656 viên ≈ 1,5 hộp");
  assert.equal(stockQtyLine(s, null, "hộp"), "1.656 viên");
  assert.equal(stockQtyLine(s, d, "thùng"), "1.656 viên ≈ 1,5 hộp");
  assert.equal(stockQtyLine({ skus: [], onHand: 0 }, d, "hộp"), "0");
  s.onHand = 30;
  assert.equal(stockQtyLine(s, d, "hộp"), "30 viên (< 0,1 hộp)");
  s.onHand = 24;
  assert.equal(stockQtyLine(s, d, "túi"), "24 viên = 1 túi");
  s.baseUnit = "hộp";
  s.onHand = 5;
  assert.equal(stockQtyLine(s, d, "hộp"), "5 hộp");
});

test("nwCountLine (NextwavesTest)", () => {
  const s = { found: true, epcCount: 31, epcQuantity: 93, baseUnit: "cái", consistent: true };
  assert.equal(nwCountLine(s), "31 thẻ · 93 cái");
  s.consistent = false;
  assert.equal(nwCountLine(s), "31 thẻ · 93 cái (chưa khớp NW)");
  assert.equal(nwCountLine({ found: true, epcCount: 0, epcQuantity: 0, consistent: true }), "0 thẻ");
  assert.equal(nwCountLine({ found: false }), "0 thẻ (sản phẩm chưa có trên NW)");
  assert.equal(nwCountLine(null), null);
});

test("runLine, tagLabel, tagLine, moveLabel (ParentQrTest, TagConfigTest, StockHistoryTest)", () => {
  assert.equal(runLine({ found: true, total: 3, mapped: 2 }), "3 tem · 2 đã gắn EPC");
  assert.equal(runLine({ found: true, total: 1, mapped: 1 }), null);
  assert.equal(runLine(null), null);
  assert.equal(tagLabel("temthuong"), "Tem thường");
  assert.equal(tagLabel(null), "Chưa cấu hình");
  assert.equal(tagLine("temgap", "lốc"), "Tem gập · lốc");
  assert.equal(tagLine("temgap", null), "Tem gập");
  assert.equal(tagLine(null, "x"), "Chưa cấu hình");
  assert.equal(moveLabel("SALE_ORDERED"), "Bán hàng");
  assert.equal(moveLabel("PURCHASE_ORDER"), "Nhận hàng PO");
  assert.equal(moveLabel("COMPLETED_PUT"), "Cất lên kệ");
  assert.equal(moveLabel("SOMETHING_NEW"), "SOMETHING_NEW");
  assert.equal(moveLabel(null), "Không rõ loại");
});

test("fold drops Vietnamese diacritics (LogicTest)", () => {
  assert.equal(fold("CIRCA KHO BẮC NINH"), "circa kho bac ninh");
  assert.equal(fold("KHO TỔNG HUB LÝ THƯỜNG KIỆT"), "kho tong hub ly thuong kiet");
  assert.equal(fold("Đà Nẵng"), "da nang");
  assert.equal(fold(null), "");
});

test("date formats are local time, same patterns as DateFmt", () => {
  assert.equal(timeHms(at(9, 5, 7)), "09:05:07");
  assert.equal(shortDateTime(at(9, 5, 7)), "05/12 09:05");
});

// ---- LookupResult helpers

test("statusForTag / headline / shortTag / colour / isTag", () => {
  assert.equal(statusForTag(null), UNCONFIGURED);
  assert.equal(statusForTag("TemThuong"), TEM_THUONG);
  assert.equal(statusForTag("temgap"), TEM_GAP);
  assert.equal(statusForTag("zzz"), OTHER_TAG);
  assert.equal(headline(res({ status: TEM_THUONG })), "TEM THƯỜNG");
  assert.equal(headline(res({ status: TEM_GAP })), "TEM GẬP");
  assert.equal(headline(res({ status: OTHER_TAG, tagType: "temlon" })), "TEMLON");
  assert.equal(headline(res({ status: UNCONFIGURED })), "CHƯA CẤU HÌNH");
  assert.equal(headline(res({ status: NOT_IN_DATA })), "KHÔNG CÓ DỮ LIỆU");
  assert.equal(headline(res({ status: CONFIG })), "ĐÃ CẬP NHẬT CÀI ĐẶT");
  assert.equal(headline(res({ status: ERROR })), "LỖI");
  assert.equal(shortTag(res({ status: TEM_THUONG })), "THƯỜNG");
  assert.equal(shortTag(res({ status: TEM_GAP })), "GẬP");
  assert.equal(shortTag(res({ status: NOT_IN_DATA })), "KHÔNG CÓ");
  assert.equal(shortTag(res({ status: CONFIG })), "CÀI ĐẶT");
  assert.equal(tagColor(res({ status: TEM_THUONG })), "#23843A");
  assert.equal(tagColor(res({ status: TEM_GAP })), "#D9730D");
  assert.equal(tagColor(res({ status: OTHER_TAG, tagType: "x" })), "#1F5FA8");
  assert.equal(tagColor(res({ status: UNCONFIGURED })), "#5F6B73");
  assert.equal(tagColor(res({ status: CONFIG })), "#1F5FA8");
  assert.equal(tagColor(res({ status: ERROR })), "#B3261E");
  assert.equal(tagColor(res({ status: NOT_IN_DATA })), "#B3261E");
  assert.equal(isTag(res({ status: TEM_GAP })), true);
  assert.equal(isTag(res({ status: ERROR })), false);
  assert.equal(hasProduct(res({ productId: 0 })), true);
  assert.equal(hasProduct(res({ productId: -1 })), false);
  assert.equal(hasProduct(res({ productId: 5, status: ERROR })), false);
  assert.equal(hasProduct(res({ productId: 5, status: CONFIG })), false);
});

test("displayName: local name, then Circa's", () => {
  assert.equal(displayName(res({ productName: "A" })), "A");
  assert.equal(displayName(res({ productName: "", detail: { name: "B", units: [], images: [] } })), "B");
  assert.equal(displayName(res()), null);
});

test("parentSummary (ParentQrTest.summaryLineOnTheScanScreen)", () => {
  const r = res({ code: "1794363702000C11" });
  assert.equal(parentSummary(r), null);
  r.parentLoading = true;
  assert.equal(parentSummary(r), "đang tra…");
  r.parentLoading = false;
  r.parentError = "Nextwaves không phản hồi kịp";
  assert.equal(parentSummary(r), "Nextwaves không phản hồi kịp");
  r.parentError = null;
  r.run = { found: false };
  assert.equal(parentSummary(r), "chưa có trên Nextwaves");
  r.parentQr = "1792663313190C187";
  assert.equal(parentSummary(r), "1792663313190C187");
});

test("stockSummary / nwSummary", () => {
  const d = detail1467();
  const stock = { baseUnit: "viên", onHand: 3312, skus: [{ sku: "A", onHand: 3312, locations: [] }], fetchedAt: 0 };
  assert.equal(stockSummary(res({ productId: 1, stock, detail: d, rfidUnit: "hộp" })), "3.312 viên = 3 hộp");
  assert.equal(stockSummary(res({ productId: 1, stock: { skus: [], onHand: 0 } })), "0 (chưa có trong kho)");
  assert.equal(stockSummary(res({ productId: 1, stockLoading: true })), "đang tải…");
  assert.equal(stockSummary(res({ productId: 1, stockError: "Lỗi X" })), "Lỗi X");
  assert.equal(stockSummary(res({ productId: 1 })), null);
  assert.equal(nwSummary(res({ nwLoading: true })), "đang đếm…");
  assert.equal(nwSummary(res({ nwError: "chưa cấu hình kho NW" })), "chưa cấu hình kho NW");
  assert.equal(nwSummary(res({ nw: { found: true, epcCount: 31, epcQuantity: 93, baseUnit: "cái", consistent: true } })), "31 thẻ · 93 cái");
});

// ---- card

test("cardView: tem thuong / tem gap with unit, colour, beep", () => {
  const a = cardView(res({ status: TEM_THUONG, rfidUnit: "hộp" }));
  assert.equal(a.kind, "thuong");
  assert.equal(a.title, "TEM THƯỜNG");
  assert.equal(a.unitLine, "Dán tem trên: HỘP");
  assert.equal(a.color, "#23843A");
  assert.equal(a.beep, "single");
  assert.equal(a.vibrate, false);
  const b = cardView(res({ status: TEM_GAP, rfidUnit: "lốc" }));
  assert.equal(b.kind, "gap");
  assert.equal(b.title, "TEM GẬP");
  assert.equal(b.unitLine, "Dán tem trên: LỐC");
  assert.equal(b.color, "#D9730D");
  assert.equal(b.beep, "double");
  assert.equal(cardView(res({ status: TEM_GAP })).unitLine, "");
});

test("cardView: unconfigured, not in data, other, config, error", () => {
  const u = cardView(res({ status: UNCONFIGURED, tagType: null }));
  assert.equal(u.kind, "unknown");
  assert.equal(u.title, "CHƯA CẤU HÌNH");
  assert.equal(u.beep, "error");
  assert.equal(u.vibrate, true);
  const n = cardView(res({ status: NOT_IN_DATA }));
  assert.equal(n.kind, "unknown");
  assert.equal(n.title, "KHÔNG CÓ DỮ LIỆU");
  assert.equal(n.color, "#B3261E");
  const o = cardView(res({ status: OTHER_TAG, tagType: "temlon", rfidUnit: "thùng" }));
  assert.equal(o.kind, "other");
  assert.equal(o.title, "TEMLON");
  assert.equal(o.beep, "ack");
  const c = cardView(res({ status: CONFIG, source: "Đã lưu khóa Circa" }));
  assert.equal(c.kind, "config");
  assert.equal(c.title, "ĐÃ CẬP NHẬT CÀI ĐẶT");
  assert.equal(c.unitLine, "Đã lưu khóa Circa");
  assert.equal(c.beep, "ack");
  assert.equal(c.vibrate, false);
  const e = cardView(res({ status: ERROR, error: "Không có mạng." }));
  assert.equal(e.kind, "error");
  assert.equal(e.title, "LỖI");
  assert.equal(e.unitLine, "Không có mạng.");
  assert.equal(e.beep, "error");
  assert.equal(e.vibrate, true);
});

test("cardView: loading and idle", () => {
  const l = cardView(null, { loadingText: "1794363702000C11" });
  assert.equal(l.kind, "loading");
  assert.equal(l.title, "ĐANG TRA…");
  assert.equal(l.unitLine, "1794363702000C11");
  assert.equal(l.color, "#4B5563");
  assert.equal(l.beep, null);
  const i = cardView(null);
  assert.equal(i.kind, "idle");
  assert.equal(i.title, "SẴN SÀNG");
  assert.equal(i.unitLine, "Quét mã QR trên thùng / hộp, hoặc nhập product ID");
  assert.equal(i.color, "#1F5FA8");
});

// ---- product block

test("productLines: ID, QR, Parent QR, Lô, HSD, SKU", () => {
  const r = res({
    productId: 1467, productName: "Vita C", code: "1794363702000C11", parentQr: "1792663313190C187",
    lot: "429457", expiry: "08/09/2030", sku: "CIRCA.AAA-001", rfidUnit: "hộp",
  });
  const p = productLines(r);
  assert.equal(p.visible, true);
  assert.equal(p.name, "Vita C");
  assert.equal(p.idQr.text, "ID:" + NBSP + "1467   QR:" + NBSP + "1794363702000C11");
  assert.equal(p.parent.text, "Parent QR:" + NBSP + "1792663313190C187");
  assert.equal(p.lot.text, "Lô:" + NBSP + "429457   HSD:" + NBSP + "08/09/2030");
  assert.equal(p.sku.text, "SKU:" + NBSP + "CIRCA.AAA-001");
  assert.deepEqual(p.idQr.fields.map((f) => [f.label, f.mono]), [["ID:", false], ["QR:", true]]);
});

test("productLines: product-id lookup uses Đầu vào only without id; parent only for scanned codes", () => {
  const byId = productLines(res({ productId: 55, input: "55", byProductId: true, productName: "X" }));
  assert.equal(byId.idQr.text, "ID:" + NBSP + "55");
  assert.equal(byId.parent.text, "");
  const noId = productLines(res({ status: ERROR, productId: -1, input: "abc" }));
  assert.equal(noId.name, "Không tra được mã");
  assert.equal(noId.idQr.text, "Đầu vào:" + NBSP + "abc");
  const parentLoading = productLines(res({ code: "Q1", parentLoading: true }));
  assert.equal(parentLoading.parent.text, "Parent QR:" + NBSP + "đang tra…");
  assert.equal(parentLoading.parent.fields[0].mono, false);
  assert.equal(productLines(res({ status: CONFIG })).visible, false);
  assert.equal(productLines(res({ status: TEM_GAP })).name, "TEM GẬP");
  assert.equal(parentLine(res({ code: "Q1", parentError: "Nextwaves không phản hồi kịp" })).text,
    "Parent QR:" + NBSP + "Nextwaves không phản hồi kịp");
});

test("stockLine: values, tones, stale suffix", () => {
  const d = detail1467();
  const stock = { baseUnit: "viên", onHand: 3312, skus: [{ sku: "A", onHand: 3312, locations: [] }], fetchedAt: at(14, 0, 9) };
  const ok = stockLine(res({ productId: 1, stock, detail: d, rfidUnit: "hộp" }));
  assert.equal(ok.text, "Tồn POS: 3.312 viên = 3 hộp");
  assert.equal(ok.tone, "normal");
  const stale = stockLine(res({ productId: 1, stock, detail: d, rfidUnit: "hộp", stockError: "Mất mạng" }));
  assert.equal(stale.text, "Tồn POS: 3.312 viên = 3 hộp  (chưa làm mới được, số lúc 14:00:09)");
  assert.equal(stale.tone, "stale");
  const bad = stockLine(res({ productId: 1, stockError: "Circa lỗi HTTP 500" }));
  assert.equal(bad.tone, "bad");
  const loading = stockLine(res({ productId: 1, stockLoading: true }));
  assert.equal(loading.text, "Tồn POS: đang tải…");
  assert.equal(loading.tone, "normal");
  assert.equal(stockLine(res({ productId: -1, stockError: "x" })).visible, false);
  assert.equal(stockLine(res({ productId: 1 })).visible, false);
});

test("nwLine: values, tones, stale suffix", () => {
  const nw = { found: true, epcCount: 31, epcQuantity: 93, baseUnit: "cái", consistent: true, fetchedAt: at(14, 1, 2) };
  const ok = nwLine(res({ productId: 1, nw }));
  assert.equal(ok.text, "Tồn NW: 31 thẻ · 93 cái");
  assert.equal(ok.tone, "normal");
  assert.equal(ok.bold, true);
  const stale = nwLine(res({ productId: 1, nw, nwError: "Nextwaves lỗi HTTP 500" }));
  assert.equal(stale.text, "Tồn NW: 31 thẻ · 93 cái  (chưa làm mới được, số lúc 14:01:02)");
  assert.equal(stale.tone, "stale");
  const setup = nwLine(res({ productId: 1, nwError: "Kho này chưa có kho NW", nwSetup: true }));
  assert.equal(setup.tone, "setup");
  assert.equal(setup.bold, false);
  assert.equal(nwLine(res({ productId: 1, nwError: "lỗi" })).tone, "bad");
  assert.equal(nwLine(res({ productId: 1, nwLoading: true })).text, "Tồn NW: đang đếm…");
  assert.equal(nwLine(res({ productId: 1 })).visible, false);
});

test("warningLine", () => {
  assert.deepEqual(warningLine(res({ warning: "Circa chưa cấu hình tem cho sản phẩm này; đang hiện theo dữ liệu local." })),
    { visible: true, text: "⚠ Circa chưa cấu hình tem cho sản phẩm này; đang hiện theo dữ liệu local." });
  assert.equal(warningLine(res()).visible, false);
});

// ---- Theo lô

function stockWithLots() {
  return {
    productId: 4751, baseUnit: "viên", onHand: 22, available: 22, fetchedAt: at(10, 0, 0), storeId: "s1", storeName: "CIRCA LUMINA",
    skus: [
      { sku: "CIRCA.AAA-001", sellerCode: "CIRCA", onHand: 18, locations: [
        { code: "GEN", name: "General", onHand: 18, lots: [
          { lot: "429457-080930", number: "429457", expiry: "08/09/2030", doc: null, onHand: 9 },
          { lot: "416797-140330", number: "416797", expiry: "14/03/2030", doc: null, onHand: 9 },
          { lot: "ZERO-010130", number: "ZERO", expiry: "01/01/2030", doc: null, onHand: 0 },
        ] },
      ] },
      { sku: "OTHER.BBB-002", sellerCode: null, onHand: 4, locations: [
        { code: "B1", name: null, onHand: 4, lots: [{ lot: "NODATE", number: "NODATE", expiry: null, doc: null, onHand: 4 }] },
      ] },
    ],
  };
}

test("lotRowsFromStock: nearest expiry first, zero rows dropped (StockHistoryTest)", () => {
  const rows = lotRowsFromStock(stockWithLots());
  assert.equal(rows.length, 3);
  assert.equal(rows[0].lot, "416797");
  assert.equal(rows[0].expiry, "14/03/2030");
  assert.equal(rows[0].sku, "CIRCA.AAA-001");
  assert.equal(rows[0].location, "General");
  assert.equal(rows[0].onHand, 9);
  assert.equal(rows[1].lot, "429457");
  assert.equal(rows[2].lot, "NODATE");
  assert.equal(rows[2].expiry, null);
  assert.equal(rows[2].location, "B1");
  assert.deepEqual(lotRowsFromStock(null), []);
  assert.deepEqual(lotRowsFromStock({ skus: [] }), []);
});

test("lotRows view: only for product-id lookups, caps at 10", () => {
  const r = res({ productId: 4751, byProductId: true, stock: stockWithLots() });
  const v = lotRows(r);
  assert.equal(v.title, "THEO LÔ (3)");
  assert.equal(v.rows[0].head, "Lô 416797 · HSD 14/03/2030");
  assert.equal(v.rows[0].where, "CIRCA.AAA-001 · General");
  assert.equal(v.rows[0].qty, "9 viên");
  assert.equal(v.rows[2].head, "Lô NODATE");
  assert.equal(v.more, null);
  assert.equal(lotRows(res({ productId: 4751, byProductId: false, stock: stockWithLots() })), null);
  assert.equal(lotRows(res({ productId: 4751, byProductId: true })), null);
  const many = stockWithLots();
  many.skus = [{ sku: "S", onHand: 0, locations: [{ code: "L", name: "L", onHand: 0, lots: [] }] }];
  for (let i = 0; i < 13; i++) {
    many.skus[0].locations[0].lots.push({ lot: "N" + i + "-010130", number: "N" + i, expiry: "01/01/2030", onHand: 1 });
  }
  const m = lotRows(res({ productId: 1, byProductId: true, stock: many }));
  assert.equal(m.title, "THEO LÔ (13)");
  assert.equal(m.rows.length, 10);
  assert.equal(m.more, "… còn 3 lô, chạm để xem");
  const neg = stockWithLots();
  neg.skus[0].locations[0].lots[0].onHand = -2;
  assert.equal(lotRows(res({ productId: 1, byProductId: true, stock: neg })).rows.some((x) => x.negative), true);
});

// ---- history list, counters, header

test("historyRow", () => {
  const stock = { baseUnit: "viên", onHand: 3312, skus: [{ sku: "A", onHand: 3312, locations: [] }], fetchedAt: 0 };
  const nw = { found: true, epcCount: 31, epcQuantity: 93, baseUnit: "cái", consistent: true };
  const r = res({
    status: TEM_GAP, productId: 1467, productName: "Vita C", code: "Q1", stock, detail: detail1467(), rfidUnit: "hộp", nw,
  });
  const h = historyRow(r);
  assert.equal(h.tag, "GẬP");
  assert.equal(h.color, "#D9730D");
  assert.equal(h.title, "Vita C");
  assert.equal(h.sub, "14:30:15  ·  ID 1467  ·  Q1");
  assert.equal(h.stock, "POS 3.312 viên = 3 hộp  ·  NW 31 thẻ");
  const e = historyRow(res({ status: ERROR, error: "Không có mạng.", input: "zzz", productId: -1 }));
  assert.equal(e.title, "Không có mạng.");
  assert.equal(e.sub, "14:30:15  ·  zzz");
  assert.equal(e.stock, "");
  const u = historyRow(res({ status: UNCONFIGURED, productId: 9, code: "Q2" }));
  assert.equal(u.title, "Product 9");
  assert.equal(u.sub, "14:30:15  ·  ID 9  ·  Q2");
  const l = historyRow(res({ productId: 9, productName: "N", stockLoading: true }));
  assert.equal(l.stock, "POS đang tải…");
  const nwOnly = historyRow(res({ productId: 9, productName: "N", nw }));
  assert.equal(nwOnly.stock, "NW 31 thẻ");
});

test("counters", () => {
  assert.equal(countersText({ thuong: 0, gap: 0, none: 0, other: 0 }), "Thường 0  ·  Gập 0  ·  Không dán 0  ·  Khác/lỗi 0");
  const c = { thuong: 0, gap: 0, none: 0, other: 0 };
  countScan(c, res({ status: TEM_THUONG }));
  countScan(c, res({ status: TEM_GAP }));
  countScan(c, res({ status: TEM_GAP }));
  countScan(c, res({ status: ERROR }));
  countScan(c, res({ status: CONFIG }));
  assert.deepEqual(c, { thuong: 1, gap: 2, none: 0, other: 1 });
  assert.equal(countersText(c), "Thường 1  ·  Gập 2  ·  Không dán 0  ·  Khác/lỗi 1");
});

test("headerView: store bar and network badge", () => {
  const ok = headerView({ hasKey: true, hasStore: true, storeLabel: "CIRCA LUMINA (POS0012)", canCallApi: true, online: true });
  assert.equal(ok.storeText, "Kho: CIRCA LUMINA (POS0012)  ›");
  assert.equal(ok.badge, "ONLINE");
  assert.equal(ok.badgeKind, "online");
  assert.equal(ok.badgeColor, "#187A34");
  const off = headerView({ hasKey: true, hasStore: true, storeLabel: "K", canCallApi: true, online: false });
  assert.equal(off.badge, "MẤT MẠNG");
  assert.equal(off.badgeKind, "nonet");
  assert.equal(off.badgeColor, "#B3261E");
  const nokey = headerView({ hasKey: false, hasStore: false, canCallApi: false, online: true });
  assert.equal(nokey.storeText, "⚠ Chưa có khóa API Circa: chạm để cài đặt");
  assert.equal(nokey.badge, "OFFLINE");
  assert.equal(nokey.badgeColor, "#6B7780");
  const nostore = headerView({ hasKey: true, hasStore: false, canCallApi: true, online: true });
  assert.equal(nostore.storeText, "⚠ Chưa chọn kho: chạm để chọn  ›");
  assert.equal(headerView({ hasKey: true, hasStore: true, storeLabel: "K", canCallApi: true, online: true, dataInfo: "đồng bộ 35%" }).dataInfo, "đồng bộ 35%");
});

// ---- detail popup

function fullResult() {
  const stock = stockWithLots();
  return res({
    status: TEM_GAP, tagType: "temgap", productId: 1467, productName: "Vita C Glucose Mekophar (Hộp/46 túi/24 viên)",
    rfidUnit: "hộp", tagSource: "Circa · Client 1", localTag: "Tem thường · hộp",
    code: "1794363702000C11", parentQr: "1792663313190C187", lot: "429457", expiry: "08/09/2030", qrUnit: "viên",
    sku: "CIRCA.AAA-001", storeLabel: "CIRCA LUMINA (POS0012)", stock, detail: detail1467(),
    run: { found: true, parentQr: "1792663313190C187", unitUid: "UID1", epc: "E2801160", total: 12, mapped: 12, fetchedAt: 0 },
    nw: {
      found: true, warehouseId: "w1", warehouseName: "LUMINA", baseUnit: "viên", epcCount: 2, epcQuantity: 30,
      rfidStock: 30, systemStock: 30, untaggedStock: 0, consistent: true, verified: true, fetchedAt: at(14, 0, 5),
      epcs: [{ epc: "E2801160A", quantity: 10 }, { epc: "E2801160B", quantity: 20 }],
    },
  });
}

test("detailView: head, name, volumes, info rows in the Java order", () => {
  const d = detailView(fullResult(), { epcsOpen: false });
  assert.equal(d.head.tag, "TEM GẬP");
  assert.equal(d.head.unit, "Dán tem trên: HỘP");
  assert.equal(d.head.color, "#D9730D");
  assert.equal(d.name, "Vita C Glucose Mekophar (Hộp/46 túi/24 viên)");
  assert.equal(d.volumes, "Quy cách: Hộp 46 túi x 24 viên ngậm");
  const labels = d.info.map((x) => x.label);
  assert.deepEqual(labels, [
    "Product ID", "SKU", "Mã QR", "Parent QR", "UID", "EPC", "Lần in của Parent QR", "Lô", "Hạn dùng",
    "Đơn vị trên QR", "Loại tem", "Đơn vị dán tem", "Nguồn cấu hình tem", "Dữ liệu local ghi", "Số đăng ký",
    "Quét lúc", "Kho lúc quét",
  ]);
  const get = (l) => d.info.find((x) => x.label === l);
  assert.equal(get("Product ID").value, "1467");
  assert.equal(get("Mã QR").mono, true);
  assert.equal(get("Parent QR").mono, true);
  assert.equal(get("Loại tem").value, "Tem gập");
  assert.equal(get("Lần in của Parent QR").value, "12 tem · 12 đã gắn EPC");
  assert.equal(get("Dữ liệu local ghi").value, "Tem thường · hộp");
  assert.equal(get("Nguồn cấu hình tem").value, "Circa · Client 1");
  assert.equal(get("Quét lúc").value, "14:30:15 05/12/2026");
  assert.equal(get("Kho lúc quét").value, "CIRCA LUMINA (POS0012)");
  assert.equal(get("Đơn vị dán tem").value, "hộp");
  assert.equal(d.showHistory, true);
});

test("detailView: UID = EPC, EPC not yet attached, Circa unit note", () => {
  const r = fullResult();
  r.run.unitUid = "E2801160";
  const d = detailView(r, {});
  assert.equal(d.info.find((x) => x.label === "UID = EPC").value, "E2801160");
  assert.equal(d.info.some((x) => x.label === "UID"), false);
  const r2 = fullResult();
  r2.run.epc = null;
  const e = detailView(r2, {}).info.find((x) => x.label === "EPC");
  assert.equal(e.value, "chưa gắn thẻ");
  assert.equal(e.mono, false);
  const r3 = fullResult();
  r3.tagSource = "dữ liệu local";
  r3.rfidUnit = "túi";
  assert.equal(detailView(r3, {}).info.find((x) => x.label === "Đơn vị dán tem").value, "túi · Circa: hộp");
  const r4 = fullResult();
  r4.tagSource = "dữ liệu local";
  r4.rfidUnit = null;
  assert.equal(detailView(r4, {}).info.find((x) => x.label === "Đơn vị dán tem").value, "Circa: hộp");
});

test("detailView: product-id lookup shows Đầu vào, error shows time and warning", () => {
  const e = detailView(res({ status: ERROR, error: "Không có mạng.", input: "zz" }), {});
  assert.equal(e.head.unit, "Quét lúc 14:30:15");
  assert.equal(e.name, "Không tra được mã");
  assert.equal(e.warn, "⚠ Không có mạng.");
  assert.equal(e.info.find((x) => x.label === "Đầu vào").value, "zz");
  assert.equal(e.showHistory, false);
  assert.equal(e.stock.total, "-");
  assert.equal(e.stock.sub, "Chưa xác định được sản phẩm.");
  assert.equal(e.nw.visible, false);
  const w = detailView(res({ productId: 3, warning: "w" }), {});
  assert.equal(w.warn, "⚠ w");
  assert.equal(detailView(res({ productId: 3 }), {}).warn, "");
});

test("detailView: stock block", () => {
  const d = detailView(fullResult(), {}).stock;
  assert.equal(d.total, "Tồn POS: 22 viên (< 0,1 hộp)");
  assert.equal(d.sub, "CIRCA LUMINA · cập nhật 10:00:00");
  assert.equal(d.subTone, "normal");
  assert.equal(d.linesLabel, "TỒN POS THEO VỊ TRÍ / LÔ");
  assert.deepEqual(d.lines.map((l) => l.text), [
    "SKU CIRCA.AAA-001: 18 viên",
    "General (GEN): 18 viên",
    "Lô 429457 · HSD 08/09/2030 · 9 viên",
    "Lô 416797 · HSD 14/03/2030 · 9 viên",
    "Lô ZERO · HSD 01/01/2030 · 0 viên",
    "SKU OTHER.BBB-002: 4 viên",
    "B1: 4 viên",
    "Lô NODATE · 4 viên",
  ]);
  assert.deepEqual(d.lines.map((l) => l.indent), [0, 4, 16, 16, 16, 0, 4, 16]);
  assert.equal(d.lines[0].bold, true);
  assert.equal(d.lines[2].bold, false);
});

test("detailView: stock sub line, available, loading, refresh error", () => {
  const r = fullResult();
  r.stock.available = 20;
  r.stockLoading = true;
  r.stockError = "Mất mạng";
  const s = detailView(r, {}).stock;
  assert.equal(s.sub, "CIRCA LUMINA · cập nhật 10:00:00 · có thể bán 20 · đang làm mới…\nLàm mới lỗi: Mất mạng");
  const none = detailView(res({ productId: 1, stockLoading: true }), {}).stock;
  assert.equal(none.total, "Tồn POS: đang tải…");
  const err = detailView(res({ productId: 1, stockError: "Circa lỗi HTTP 500" }), {}).stock;
  assert.equal(err.total, "Tồn POS: chưa có số liệu");
  assert.equal(err.sub, "Circa lỗi HTTP 500");
  assert.equal(err.subTone, "bad");
});

test("detailView: stock rows are capped at 80", () => {
  const r = fullResult();
  const lots = [];
  for (let i = 0; i < 100; i++) lots.push({ lot: "L" + i, number: "L" + i, expiry: null, onHand: 1 });
  r.stock.skus = [{ sku: "S", onHand: 100, locations: [{ code: "X", name: "X", onHand: 100, lots }] }];
  const s = detailView(r, {}).stock;
  assert.equal(s.lines.length, 81);
  assert.equal(s.lines[80].text, "… còn nữa, xem đầy đủ trên Circa POS");
});

test("detailView: Nextwaves block", () => {
  const n = detailView(fullResult(), { epcsOpen: false }).nw;
  assert.equal(n.visible, true);
  assert.equal(n.total, "Tồn NW: 2 thẻ · 30 viên");
  assert.equal(n.sub, "Nextwaves LUMINA · cập nhật 14:00:05 · khớp tổng NW · đã tra từng thẻ");
  assert.equal(n.toggle.visible, true);
  assert.equal(n.toggle.text, "DS THẺ ▾");
  assert.equal(n.epcs.open, false);
  const r = fullResult();
  r.nw.consistent = false;
  r.nw.rfidStock = 25;
  r.nw.untaggedStock = 5;
  r.nw.verified = false;
  r.nwLoading = true;
  r.nwError = "Nextwaves lỗi HTTP 500";
  const m = detailView(r, {}).nw;
  assert.equal(m.sub, "Nextwaves LUMINA · cập nhật 14:00:05\nChưa khớp: NW ghi 25 viên trên thẻ, đếm sổ kho ra 30 viên"
    + " · chưa gắn thẻ 5 viên · đang làm mới…\nLàm mới lỗi: Nextwaves lỗi HTTP 500");
  assert.equal(m.total, "Tồn NW: 2 thẻ · 30 viên (chưa khớp NW)");
  const nw0 = fullResult();
  nw0.nw.warehouseName = null;
  nw0.nw.warehouseId = "0a1b2c3d-0000-0000-0000-000000000000";
  assert.ok(detailView(nw0, {}).nw.sub.startsWith("Nextwaves 0a1b2c3d… · cập nhật"));
});

test("detailView: Nextwaves states without a count", () => {
  assert.equal(detailView(res({ productId: 1, nwLoading: true }), {}).nw.total, "Tồn NW: đang đếm thẻ…");
  const setup = detailView(res({ productId: 1, nwSetup: true, nwError: "Kho này chưa có kho NW" }), {}).nw;
  assert.equal(setup.total, "Tồn NW: chưa cấu hình");
  assert.equal(setup.sub, "Kho này chưa có kho NW");
  assert.equal(setup.subTone, "normal");
  const bad = detailView(res({ productId: 1, nwError: "lỗi" }), {}).nw;
  assert.equal(bad.total, "Tồn NW: chưa có số liệu");
  assert.equal(bad.subTone, "bad");
  assert.equal(detailView(res({ productId: 1 }), {}).nw.toggle.visible, false);
});

test("epcListView: toggle text, numbering, limit", () => {
  const r = fullResult();
  const closed = epcListView(r, { open: false });
  assert.equal(closed.visible, true);
  assert.equal(closed.toggle, "DS THẺ ▾");
  assert.deepEqual(closed.rows, []);
  const open = epcListView(r, { open: true });
  assert.equal(open.toggle, "ẨN THẺ ▴");
  assert.equal(open.rows[0].text, "1.  E2801160A · 10 viên");
  assert.equal(open.rows[1].text, "2.  E2801160B · 20 viên");
  assert.equal(open.more, null);
  const big = fullResult();
  big.nw.epcs = [];
  for (let i = 0; i < 305; i++) big.nw.epcs.push({ epc: "E" + i, quantity: 1 });
  const b = epcListView(big, { open: true, limit: 300 });
  assert.equal(b.rows.length, 300);
  assert.equal(b.more, "… còn 5 thẻ nữa");
  assert.equal(epcListView(big, { open: true }).rows.length, 300);
  assert.equal(epcListView(big, { open: true, limit: 10 }).more, "… còn 295 thẻ nữa");
  assert.equal(epcListView(res({ productId: 1 }), { open: true }).visible, false);
  assert.equal(epcListView(res({ productId: 1, nw: { found: true, epcs: [], epcCount: 0 } }), { open: true }).visible, false);
});

test("imageView", () => {
  const r = fullResult();
  r.images = ["https://a/1.png", "https://a/2.png"];
  const v = imageView(r, 0);
  assert.equal(v.url, "https://a/1.png");
  assert.equal(v.count, "1/2 · chạm để xem tiếp");
  assert.equal(imageView(r, 1).url, "https://a/2.png");
  assert.equal(imageView(r, 5).count, "1/2 · chạm để xem tiếp");
  const one = fullResult();
  one.detail.images = ["https://a/x.png"];
  assert.equal(imageView(one, 0).count, "1/1");
  assert.equal(imageView(res({ productId: 1, stockLoading: true }), 0).message, "Đang tải ảnh…");
  assert.equal(imageView(res({ productId: 1 }), 0).message, "Không có ảnh sản phẩm");
  assert.equal(imageView(res({ productId: -1 }), 0).message, "");
  assert.equal(imageView(res({ productId: 1 }), 0).url, null);
});

// ---- stock history popup

function history30() {
  const day = (d) => new Date(2026, 10, d, 9, 0, 0).getTime();
  return {
    onHandNow: 100, baseUnit: "viên", fetchedAt: new Date(2026, 11, 5, 15, 0, 0).getTime(), storeId: "s1", storeName: "CIRCA LUMINA",
    moves: [
      { time: day(10), type: "PURCHASE_ORDER", sign: 1, qty: 50, lot: "A1", expiry: "01/01/2030", sku: "CIRCA.X", location: "Receiving", ref: "PO1", doc: "PO1" },
      { time: day(20), type: "SALE_ORDERED", sign: -1, qty: 20, lot: "A1", expiry: null, sku: "CIRCA.X", location: null, ref: "SO7", doc: "DOC7" },
      { time: day(25), type: "COMPLETED_PUT", sign: 1, qty: 5, lot: null, expiry: null, sku: null, location: "A-01", ref: null, doc: null },
      { time: new Date(2026, 9, 1, 9, 0, 0).getTime(), type: "SALE_ORDERED", sign: -1, qty: 999, lot: null, expiry: null, sku: null, location: null, ref: null, doc: null },
    ],
  };
}

test("buildHistoryView: totals and order (StockHistoryTest semantics)", () => {
  const h = history30();
  const v = buildHistoryView(h, h.fetchedAt, 30);
  assert.equal(v.moves.length, 3);
  assert.equal(v.moves[0].type, "COMPLETED_PUT");
  assert.equal(v.in, 50);
  assert.equal(v.out, 20);
  assert.equal(v.internalNet, 5);
  assert.equal(v.opening, 100 - (50 - 20 + 5));
  assert.equal(v.closing, 100);
});

test("stockHistoryView: loading, error, data", () => {
  const r = fullResult();
  const loading = stockHistoryView({ result: r, history: null, loading: true, error: null });
  assert.equal(loading.title, "Lịch sử tồn · ID 1467 · 30 ngày");
  assert.equal(loading.sub, "CIRCA LUMINA (POS0012)");
  assert.equal(loading.summary, null);
  assert.equal(loading.status.text, "Đang tải lịch sử từ Circa…");
  assert.equal(loading.status.tone, "muted");
  const err = stockHistoryView({ result: r, history: null, loading: false, error: "Circa lỗi HTTP 500" });
  assert.equal(err.status.text, "Circa lỗi HTTP 500");
  assert.equal(err.status.tone, "bad");

  const h = history30();
  const v = stockHistoryView({ result: r, history: h, loading: false, error: null });
  assert.equal(v.name, "Vita C Glucose Mekophar (Hộp/46 túi/24 viên)");
  assert.equal(v.sub, "05/11/2026 → 05/12/2026 · CIRCA LUMINA");
  assert.deepEqual(v.summary.map((x) => [x.label, x.value, x.tone, x.bold]), [
    ["Tồn đầu kỳ (05/11)", "65 viên", "normal", false],
    ["Nhập", "+50", "ok", false],
    ["Xuất", "-20", "bad", false],
    ["Chuyển nội bộ chưa khớp", "+5", "warn", false],
    ["Tồn hiện tại", "100 viên", "normal", true],
  ]);
  assert.equal(v.moves.length, 3);
  assert.equal(v.moves[0].title, "25/11 09:00  Cất lên kệ · nội bộ");
  assert.equal(v.moves[0].lot, "A-01");
  assert.equal(v.moves[0].doc, "");
  assert.equal(v.moves[0].qty, "+5");
  assert.equal(v.moves[0].qtyTone, "quiet");
  assert.equal(v.moves[1].title, "20/11 09:00  Bán hàng");
  assert.equal(v.moves[1].lot, "Lô A1");
  assert.equal(v.moves[1].doc, "SO7 · DOC7 · CIRCA.X");
  assert.equal(v.moves[1].qty, "-20");
  assert.equal(v.moves[1].qtyTone, "bad");
  assert.equal(v.moves[2].lot, "Lô A1 · HSD 01/01/2030 · Receiving");
  assert.equal(v.moves[2].doc, "PO1 · CIRCA.X");
  assert.equal(v.moves[2].qtyTone, "ok");
  assert.equal(v.status.text, "3 giao dịch · cập nhật 15:00:00");
  assert.equal(v.status.tone, "muted");
});

test("stockHistoryView: no moves, refreshing, refresh error keeps data", () => {
  const r = fullResult();
  const h = history30();
  h.moves = [];
  const empty = stockHistoryView({ result: r, history: h, loading: false, error: null });
  assert.equal(empty.status.text, "Không có giao dịch nào trong 30 ngày. Cập nhật 15:00:00");
  assert.equal(empty.summary.some((x) => x.label === "Chuyển nội bộ chưa khớp"), false);
  const again = stockHistoryView({ result: r, history: history30(), loading: true, error: "Mất mạng" });
  assert.equal(again.status.text, "3 giao dịch · cập nhật 15:00:00 · đang làm mới…\nLàm mới lỗi: Mất mạng");
  assert.equal(again.status.tone, "warn");
  const noName = stockHistoryView({ result: res({ productId: 7 }), history: null, loading: false, error: null });
  assert.equal(noName.name, null);
  assert.equal(noName.sub, "");
});

// ---- store picker

test("storeListView: filter without diacritics, status line", () => {
  const stores = [
    { id: "1", code: "POS0012", name: "CIRCA LUMINA", clientId: 1 },
    { id: "2", code: "POS0084", name: "CIRCA KHO BẮC NINH", clientId: 1 },
    { id: "3", code: "", name: "KHO TỔNG", clientId: 1 },
  ];
  const all = storeListView(stores, "", { currentId: "2" });
  assert.equal(all.status, "3 kho");
  assert.equal(all.rows.length, 3);
  assert.deepEqual(all.rows[1], { id: "2", name: "CIRCA KHO BẮC NINH", code: "POS0084", current: true, label: "CIRCA KHO BẮC NINH (POS0084)" });
  assert.equal(all.rows[2].code, "3");
  assert.equal(all.rows[2].label, "KHO TỔNG");
  assert.equal(all.rows[0].current, false);
  const q = storeListView(stores, "bac ninh");
  assert.equal(q.status, "1 / 3 kho");
  assert.equal(q.rows[0].id, "2");
  assert.equal(storeListView(stores, "pos0012").rows[0].id, "1");
  assert.equal(storeListView(stores, "zzz").rows.length, 0);
});

test("storeListView: loading, error, no stores", () => {
  assert.equal(storeListView(null, "", { loading: true }).status, "Đang tải danh sách kho từ Circa…");
  const e = storeListView(null, "", { error: "Khóa API Circa sai hoặc đã hết hạn." });
  assert.equal(e.status, "Không tải được danh sách kho: Khóa API Circa sai hoặc đã hết hạn.");
  assert.equal(e.action, "THỬ LẠI");
  const none = storeListView([], "");
  assert.equal(none.status, "Khóa API Circa này không thấy kho nào. Kiểm tra lại khóa (đúng tài khoản có quyền kho) rồi thử lại.");
  assert.equal(none.action, "THỬ LẠI");
});

// ---- fixed texts and camera errors

test("fixed texts", () => {
  assert.equal(SETUP_NEEDED, "Chưa cài đặt. Mở link cài đặt do quản lý gửi để dùng.");
  assert.equal(SCAN_HINT, "Giữ máy cách tem khoảng 20 cm");
  assert.equal(FIND_HINT, "Nhập product ID");
  assert.equal(LOCKDOWN_TEXT,
    "iPhone đang bật Chế độ Phong tỏa nên không đọc được mã. Tắt Chế độ Phong tỏa (Cài đặt > Quyền riêng tư và bảo mật) hoặc loại trang này khỏi Phong tỏa rồi tải lại trang.");
});

test("cameraErrorView: blocked camera shows hints from the test page", () => {
  const v = cameraErrorView({ name: "NotAllowedError", message: "Permission denied" }, { secure: true });
  assert.equal(v.text, "Không mở được camera: NotAllowedError: Permission denied");
  const BOTH = ["iPhone: Cài đặt > Safari > Camera, chọn Cho phép", "Android: chạm biểu tượng ổ khóa cạnh địa chỉ trang, bật quyền Camera"];
  assert.deepEqual(v.hints, BOTH);
  const http = cameraErrorView({ name: "NotAllowedError" }, { secure: false });
  assert.equal(http.text, "Không mở được camera: NotAllowedError");
  assert.deepEqual(http.hints, BOTH.concat(["Trang phải mở qua https"]));
  assert.deepEqual(cameraErrorView(null, { secure: true }).hints, []);
  assert.equal(cameraErrorView(null, { secure: true }).text, "Không mở được camera: Error");
});

test("no visible string contains an em dash", () => {
  const all = [
    SETUP_NEEDED, SCAN_HINT, LOCKDOWN_TEXT,
    JSON.stringify(headerView({ hasKey: false })), JSON.stringify(headerView({ hasKey: true, hasStore: false })),
    JSON.stringify(detailView(res({ productId: -1, status: ERROR }), {})),
    JSON.stringify(cardView(null)),
  ].join("\n");
  assert.equal(all.includes(String.fromCharCode(0x2014)), false);
});

// ---- real objects: inputs built with the parse functions of circa.js / nextwaves.js
// (payloads copied from circa.test.mjs and nextwaves.test.mjs)
import * as C from "../js/circa.js";
import * as NW from "../js/nextwaves.js";
import { LookupResult, TAG_UNKNOWN as TU, TEM_GAP as TG } from "../js/result.js";
import * as V from "../js/view.js";

const R_STOCK_1467 = '{"success":true,"data":{"list":['
  + '{"sku":"CIRCA.MEK-VIT-001","product_id":1467,"product_name":"Vita C","base_unit":"viên",'
  + '"on_hand_qty":3312,"available_qty":3312,"seller_code":"CIRCA","items":[{"location_id":"l1",'
  + '"location_code":"WH-INBOUND","location_name":"Kho Inbound","on_hand_qty":3312,"details":['
  + '{"lot_date":"25074KN-181027","on_hand_qty":1104,"doc_code":"PO00060467","available_qty":1104},'
  + '{"lot_date":"25048KN-140727","on_hand_qty":2208,"doc_code":"PO00044608","available_qty":2208}]}]}'
  + '],"total":1,"limit":50,"page":1}}';
const R_DETAIL_1467 = '{"success":true,"data":{"product_id":1467,"name":"Vita C Glucose Mekophar (Hộp/46 túi/24 viên)",'
  + '"volumes":"Hộp 46 túi x 24 viên ngậm","code":"MEK-VIT-001","registration_number":"893100929424",'
  + '"image_urls":["https://cdn-gcs.thuocsi.vn/thuocsi-live/images/x"],"skus":[],"retail_units":['
  + '{"unit":"hộp","base_unit":false,"convert_rate":1104,"is_rfid_unit":true},'
  + '{"unit":"túi","base_unit":false,"convert_rate":24,"is_rfid_unit":false},'
  + '{"unit":"viên","base_unit":true,"convert_rate":1,"is_rfid_unit":false}]}}';
const R_STOCK_4751 = '{"success":true,"data":{"list":['
  + '{"sku":"CIRCA.AAA-001","product_id":4751,"base_unit":"viên","on_hand_qty":29,"available_qty":29,'
  + '"seller_code":"CIRCA","items":['
  + '{"location_code":"General","location_name":"General","on_hand_qty":29,"details":['
  + '{"lot_date":"429457-080930","on_hand_qty":20,"doc_code":"PO2"},'
  + '{"lot_date":"416797-140330","on_hand_qty":9,"doc_code":"PO1"},'
  + '{"lot_date":"400000-010129","on_hand_qty":0,"doc_code":"PO0"}]}]},'
  + '{"sku":"OTHER.BBB-002","product_id":4751,"base_unit":"viên","on_hand_qty":5,"available_qty":5,'
  + '"items":[{"location_code":"3D","location_name":"3D","on_hand_qty":5,"details":['
  + '{"lot_date":"NODATE","on_hand_qty":5,"doc_code":"PO9"}]}]}'
  + '],"total":2,"limit":50,"page":1}}';
function rMove(at, type, dir, q, lot, loc, ref, doc) {
  return '{"id":"x","product_id":4751,"base_quantity":' + q + ',"lot_date":"' + lot + '",'
    + '"type":"' + type + '","ref_number":"' + ref + '","location":{"name":"' + loc + '","code":"c"},'
    + '"created_at":"' + at + '","updated_at":"' + at + '",'
    + '"simple_location_detail":{"doc_code":"' + doc + '","seller_code":"CIRCA","sku_code":""},'
    + '"sku_code":"CIRCA.AAA-001","location_detail":{"on_hand_qty":0},'
    + '"quantity_change_direction":"' + dir + '"}';
}
const R_HISTORY = '{"success":true,"data":{"allocations":['
  + rMove("2026-11-11T07:49:22.833965Z", "COMPLETED_PURCHASE_ORDER", "DECREASE", 20, "429457-080930", "Kho Inbound", "PUT1", "PO2") + ","
  + rMove("2026-11-11T07:49:22.833965Z", "COMPLETED_PUT", "INCREASE", 20, "429457-080930", "General", "PUT1", "PO2") + ","
  + rMove("2026-11-11T07:49:18.368567Z", "PURCHASE_ORDER", "INCREASE", 20, "429457-080930", "Kho Inbound", "GR1", "PO2") + ","
  + rMove("2026-11-07T07:07:01.655045Z", "TRANSFER_OUT", "DECREASE", 30, "421322-220530", "General", "TRF1", "PO1") + ","
  + rMove("2026-11-05T01:00:00Z", "SOMETHING_NEW", "INCREASE", 2, "421322-220530", "General", "ADJ1", "PO1") + ","
  + rMove("2026-04-28T11:07:32.698845Z", "SALE_ORDERED", "DECREASE", 10, "416797-140330", "General", "DHC1", "PO1")
  + ']}}';
function rChild(uid, epc) {
  return '{"unitUid":"' + uid + '","mapped":' + (epc != null) + ',"epc":'
    + (epc == null ? "null" : '"' + epc + '"') + ',"tagStatus":' + (epc == null ? "null" : '"active"')
    + ',"productId":"c736f7a0","warehouseId":"3f7bd541","printJobId":"","printState":null}';
}
const R_RUN = '{"code":"1794363702000C11","source":"tags","generationId":"",'
  + '"parentQr":"1792663313190C187","state":"tagged","superseded":false,"attempt":0,'
  + '"expectedCount":3,"mintedCount":3,"errorCode":null,"message":null,'
  + '"summary":{"total":3,"mapped":2,"unmapped":1},"children":['
  + rChild("1794363557039C11", "E280691500004029AFE145CF") + ","
  + rChild("1794363702000C11", "E280691500005029AFE121CF") + ","
  + rChild("1794363615015C11", null) + "]}";

function realResult() {
  const r = LookupResult(at(14, 30, 15));
  r.status = V.TEM_THUONG;
  r.tagType = "temthuong";
  r.productId = 1467;
  r.rfidUnit = "hộp";
  r.tagSource = "Circa · Client 1";
  r.code = "1794363702000C11";
  r.sku = "CIRCA.MEK-VIT-001";
  r.stock = C.parseStock(R_STOCK_1467, 1467);
  r.stock.fetchedAt = at(14, 30, 0);
  r.stock.storeName = "CIRCA LUMINA";
  r.detail = C.parseDetail(R_DETAIL_1467);
  r.run = NW.parseLabelRun(R_RUN, "1794363702000C11");
  r.parentQr = r.run.parentQr;
  const nw = NW.EpcStock();
  Object.assign(nw, {
    found: true, warehouseId: NW.WH_LUMINA, baseUnit: "viên", epcCount: 2, epcQuantity: 3312, rfidStock: 3312,
    systemStock: 3312, consistent: true, verified: true, fetchedAt: at(14, 30, 5),
    epcs: [NW.Epc("E2806915A", 1104), NW.Epc("E2806915B", 2208)],
  });
  r.nw = nw;
  return r;
}

test("real objects: product block, stock and Nextwaves lines", () => {
  const r = realResult();
  assert.equal(V.stockLine(r).text, "Tồn POS: 3.312 viên = 3 hộp");
  assert.equal(V.nwLine(r).text, "Tồn NW: 2 thẻ · 3.312 viên");
  const p = V.productLines(r);
  assert.equal(p.parent.text, "Parent QR:" + NBSP + "1792663313190C187");
  assert.equal(p.idQr.text, "ID:" + NBSP + "1467   QR:" + NBSP + "1794363702000C11");
  const h = V.historyRow(r);
  assert.equal(h.stock, "POS 3.312 viên = 3 hộp  ·  NW 2 thẻ");
  assert.equal(h.title, "Vita C Glucose Mekophar (Hộp/46 túi/24 viên)");
});

test("real objects: detail popup rows and stock lines", () => {
  const d = V.detailView(realResult(), { epcsOpen: true });
  const get = (l) => d.info.find((x) => x.label === l);
  assert.equal(get("UID").value, "1794363702000C11");
  assert.equal(get("EPC").value, "E280691500005029AFE121CF");
  assert.equal(get("Lần in của Parent QR").value, "3 tem · 2 đã gắn EPC");
  assert.equal(get("Số đăng ký").value, "893100929424");
  assert.equal(d.volumes, "Quy cách: Hộp 46 túi x 24 viên ngậm");
  assert.deepEqual(d.stock.lines.map((l) => l.text), [
    "Kho Inbound (WH-INBOUND): 3.312 viên",
    "Lô 25074KN · HSD 18/10/2027 · 1.104 viên · PO00060467",
    "Lô 25048KN · HSD 14/07/2027 · 2.208 viên · PO00044608",
  ]);
  assert.equal(d.image.url, "https://cdn-gcs.thuocsi.vn/thuocsi-live/images/x");
  assert.equal(d.nw.sub, "Nextwaves LUMINA · cập nhật 14:30:05 · khớp tổng NW · đã tra từng thẻ");
  assert.equal(d.nw.epcs.rows[1].text, "2.  E2806915B · 2.208 viên");
});

test("real objects: Theo lô rows from a parsed stock", () => {
  const r = LookupResult(at(9, 0, 0));
  r.status = V.TEM_THUONG;
  r.productId = 4751;
  r.byProductId = true;
  r.stock = C.parseStock(R_STOCK_4751, 4751);
  const v = V.lotRows(r);
  assert.equal(v.title, "THEO LÔ (3)");
  assert.equal(v.rows[0].head, "Lô 416797 · HSD 14/03/2030");
  assert.equal(v.rows[0].where, "CIRCA.AAA-001 · General");
  assert.equal(v.rows[0].qty, "9 viên");
  assert.equal(v.rows[2].head, "Lô NODATE");
  assert.equal(v.rows[2].where, "OTHER.BBB-002 · 3D");
});

test("real objects: stock history from a parsed history", () => {
  const r = realResult();
  const h = C.parseHistory(R_HISTORY, 4751);
  h.fetchedAt = C.parseIso("2026-11-12T00:00:00Z");
  h.onHandNow = 100;
  h.baseUnit = "viên";
  const v = V.stockHistoryView({ result: r, history: h, loading: false, error: null });
  assert.equal(v.moves.length, 5);
  assert.ok(v.status.text.startsWith("5 giao dịch · cập nhật "));
  const row = (l) => v.summary.find((x) => x.label === l);
  assert.equal(row("Nhập").value, "+22");
  assert.equal(row("Xuất").value, "-30");
  assert.equal(row("Tồn hiện tại").value, "100 viên");
  assert.equal(v.summary.some((x) => x.label === "Chuyển nội bộ chưa khớp"), false);
  assert.equal(v.moves[0].qty === "+20" || v.moves[0].qty === "-20", true);
  assert.ok(v.moves.some((m) => m.title.endsWith("Bán hàng")) === false);
  assert.ok(v.moves.some((m) => m.title.endsWith("SOMETHING_NEW")));
});

test("real objects: store list from parsed stores", () => {
  const s = C.Store();
  Object.assign(s, { id: "a", code: "POS0012", name: "CIRCA LUMINA", clientId: 1 });
  assert.equal(V.storeListView([s], "lumina").rows[0].label, C.label(s));
});

test("TAG_UNKNOWN: card, history chip, counters", () => {
  const r = LookupResult(at(8, 0, 0));
  r.status = TU;
  r.productId = 77;
  r.productName = "Thuốc A";
  r.warning = "Chưa lấy được loại tem từ Circa, quét lại.";
  const c = V.cardView(r);
  assert.equal(c.kind, "unknown");
  assert.equal(c.title, "CHƯA LẤY ĐƯỢC LOẠI TEM");
  assert.equal(c.unitLine, "Quét lại", "short and fixed; the reason is the warning line");
  assert.equal(c.color, "#B3261E");
  assert.equal(V.productLines(r).name, "Thuốc A");
  const noName = Object.assign(LookupResult(1), { status: TU, productId: 77, warning: "w" });
  assert.equal(V.productLines(noName).name, "Product 77", "not the headline again");
  assert.equal(V.detailView(noName, {}).name, "Product 77");
  assert.equal(V.historyRow(noName).title, "Product 77");
  assert.equal(c.beep, "error");
  assert.equal(c.vibrate, true);
  assert.equal(V.historyRow(r).tag, "CHƯA RÕ");
  assert.equal(V.hasProduct(r), true);
  const ct = { thuong: 0, gap: 0, none: 0, other: 0 };
  V.countScan(ct, r);
  assert.equal(ct.other, 1);
  assert.equal(V.stockLine(Object.assign(r, { stockLoading: true })).text, "Tồn POS: đang tải…");
  assert.equal(TG, V.TEM_GAP);
});

test("NO_TAG: card, sound, chip, counter, popup rows", () => {
  const r = LookupResult(at(8, 0, 0));
  r.status = V.NO_TAG;
  r.productId = 16731;
  r.productName = "Kẹo C Vịt Đại Uy (Lốc/20c/20viên)";
  r.code = "1794363702000C18";
  r.tagSource = "Danh sách không dán tem · cập nhật 15/12/2026";
  assert.equal(V.NO_TAG, 9);
  const c = V.cardView(r);
  assert.equal(c.kind, "none");
  assert.equal(c.title, "KHÔNG DÁN TEM");
  assert.equal(c.unitLine, "Sản phẩm này không dán tem RFID");
  assert.equal(c.unitBold, false);
  assert.equal(c.color, "#6A1B9A");
  assert.equal(c.beep, "triple", "its own sound");
  assert.equal(c.vibrate, true);
  for (const st of [V.TEM_THUONG, V.TEM_GAP, V.OTHER_TAG, V.UNCONFIGURED, V.NOT_IN_DATA, V.ERROR, V.CONFIG, TU]) {
    assert.notEqual(V.tagColor(Object.assign(LookupResult(1), { status: st, tagType: "x" })), c.color, "a colour of its own");
  }
  assert.equal(V.headline(r), "KHÔNG DÁN TEM");
  assert.equal(V.shortTag(r), "KHÔNG DÁN");
  const row = V.historyRow(r);
  assert.equal(row.tag, "KHÔNG DÁN");
  assert.equal(row.color, "#6A1B9A");
  assert.equal(V.isTag(r), false);
  assert.equal(V.hasProduct(r), true);
  // Stock, NW and the parent QR are shown as for any product.
  assert.equal(V.stockLine(Object.assign(r, { stockLoading: true })).text, "Tồn POS: đang tải…");
  assert.equal(V.panelView(r).showHistoryButton, true);
  const d = V.detailView(r, {});
  assert.equal(d.head.tag, "KHÔNG DÁN TEM");
  assert.equal(d.head.color, "#6A1B9A");
  assert.equal(d.head.unit, "Sản phẩm này không dán tem RFID");
  const rows = Object.fromEntries(d.info.map((x) => [x.label, x.value]));
  assert.equal(rows["Loại tem"], "Không dán tem");
  assert.equal(rows["Nguồn cấu hình tem"], "Danh sách không dán tem · cập nhật 15/12/2026");
  assert.equal(rows["Đơn vị dán tem"], undefined);
  // A unit Circa happens to mark for RFID is not offered as where to stick a tag.
  const withUnit = Object.assign(LookupResult(1), {
    status: V.NO_TAG, productId: 16731, rfidUnit: null, tagSource: "Danh sách không dán tem · cập nhật 15/12/2026",
    detail: { name: "Kẹo", units: [{ name: "viên", rate: 1, base: true, rfid: false }, { name: "hộp", rate: 20, base: false, rfid: true }] },
  });
  const dv = V.detailView(withUnit, {});
  assert.equal(dv.head.unit, "Sản phẩm này không dán tem RFID");
  assert.equal(dv.info.some((x) => x.label === "Đơn vị dán tem"), false, "no unit to tag, whatever Circa marks");
  // The same product off the list does get Circa's unit: the guard is what removes the row.
  const offList = Object.assign({}, withUnit, { status: V.UNCONFIGURED, tagSource: null });
  assert.equal(V.detailView(offList, {}).info.find((x) => x.label === "Đơn vị dán tem").value, "Circa: hộp");
});

test("NO_TAG: counted on its own, not as a tag and not as Khác/lỗi", () => {
  const c = { thuong: 0, gap: 0, none: 0, other: 0 };
  V.countScan(c, Object.assign(LookupResult(1), { status: V.NO_TAG, productId: 1 }));
  V.countScan(c, Object.assign(LookupResult(1), { status: V.NO_TAG, productId: 2 }));
  V.countScan(c, Object.assign(LookupResult(1), { status: V.TEM_GAP, productId: 3 }));
  assert.deepEqual(c, { thuong: 0, gap: 1, none: 2, other: 0 });
  assert.equal(V.countersText(c), "Thường 0  ·  Gập 1  ·  Không dán 2  ·  Khác/lỗi 0");
  // Counters made before this field existed still work.
  const old = { thuong: 0, gap: 0, other: 0 };
  assert.equal(V.countersText(old), "Thường 0  ·  Gập 0  ·  Không dán 0  ·  Khác/lỗi 0");
  V.countScan(old, Object.assign(LookupResult(1), { status: V.NO_TAG, productId: 1 }));
  assert.equal(old.none, 1);
});

test("settingsView: the list of products without a label has its own row when known", () => {
  const s = { circaKeyHint: "Basic …abcd", nwKeyHint: null, storeLabel: "K", nwWarehouseLabel: "W", persistent: true };
  const without = V.settingsView(s, { version: "web 0.2.0" });
  assert.equal(without.rows.some((x) => x.label === "DS không dán tem"), false);
  assert.deepEqual(without.rows.at(-1), { label: "Phiên bản", value: "web 0.2.0" });
  const withList = V.settingsView(s, { version: "web 0.2.0", noTag: "55 SP · cập nhật 15/12/2026" });
  assert.deepEqual(withList.rows.at(-2), { label: "DS không dán tem", value: "55 SP · cập nhật 15/12/2026" });
  assert.deepEqual(withList.rows.at(-1), { label: "Phiên bản", value: "web 0.2.0" });
  assert.equal(withList.rows.length, without.rows.length + 1);
});

test("setupDoneView and settingsView show hints only", () => {
  const d = V.setupDoneView({ count: 2, circaKeyHint: "Basic …abcd", nwKeyHint: null, storeLabel: "K (P1)", persistent: true });
  assert.equal(d.title, "Đã cài đặt xong");
  assert.deepEqual(d.lines, ["Đã nhận 2 mục cài đặt.", "Khóa Circa: Basic …abcd", "Kho: K (P1)"]);
  assert.equal(d.warning, null);
  assert.equal(d.button, "BẮT ĐẦU QUÉT");
  assert.ok(V.setupDoneView({ count: 1, persistent: false }).warning.includes("không nhớ"));
  const s = V.settingsView({ circaKeyHint: "Basic …abcd", persistent: false }, { version: "web 0.1.0", clearConfirm: true });
  assert.equal(s.rows[0].value, "Basic …abcd");
  assert.equal(s.rows[1].value, "chưa có");
  assert.equal(s.rows[5].value, "web 0.1.0");
  assert.equal(s.clearLabel, "BẤM LẦN NỮA ĐỂ XÓA");
  assert.equal(V.settingsView({}, {}).clearLabel, "XÓA CÀI ĐẶT TRÊN MÁY NÀY");
});

// ---- tag configuration screen (view model built from a plain state object)
// changeSummary / sameUnit come from circa.js once the data side has landed; until then the
// same functions (ports of CircaClient.java) are injected so these tests run either way.
const T_UNIT_JSON = (id, name, master, code, rate, base, rfid) => '{"id":"' + id + '","unit":"' + name + '","base_unit":' + base
  + ',"convert_rate":' + rate.toFixed(1) + ',"code":"' + code + '","master_unit_code":"' + master + '","status":"ACTIVE","is_rfid_unit":' + rfid + "}";
const T_GLOBAL = '{"success":true,"data":{"items":[{"product_id":2009922,"type_tag":"temgap","configured":true,'
  + '"rfid_unit_code":"lot","rfid_unit_name":"lốc","rfid_config_scope":"GLOBAL","retail_units":[],"rfid_unit_options":['
  + T_UNIT_JSON("63adcb41", "lốc", "lot", "", 4, false, true) + "," + T_UNIT_JSON("bcbf7663", "hộp", "box", "", 1, true, false) + "]}]}}";
const T_CLIENT = '{"success":true,"data":{"items":[{"product_id":2009922,"type_tag":"temthuong","configured":true,'
  + '"rfid_unit_code":"box","rfid_unit_name":"hộp","rfid_config_scope":"CUSTOMER","retail_units":['
  + T_UNIT_JSON("d99933d6", "hộp", "box", "QwuBYMCJb", 1, true, true) + "," + T_UNIT_JSON("657207f9", "lốc", "lot", "EBhVqLvUf", 4, false, false)
  + '],"rfid_unit_options":[]}]}}';
const T_NONE = '{"success":true,"data":{"items":[{"product_id":7,"type_tag":"","configured":false,"rfid_unit_code":"",'
  + '"rfid_unit_name":"","retail_units":[' + T_UNIT_JSON("u1", "hộp", "box", "", 1, true, false) + "]}]}}";

function fakeSameUnit(a, b) {
  if (a == null || b == null) return a === b;
  if (a.id != null && b.id != null) return a.id === b.id;
  return a.name != null && String(a.name).toLowerCase() === String(b.name).toLowerCase();
}
function fakeChangeSummary(c, typeTag, unit) {
  let b = "";
  const oldTag = c == null ? null : c.typeTag;
  if (typeTag != null && String(typeTag).toLowerCase() !== String(oldTag).toLowerCase()) b += C.tagLabel(oldTag) + " → " + C.tagLabel(typeTag);
  const old = c == null ? null : C.selectedUnit(c);
  if (unit != null && !fakeSameUnit(old, unit)) {
    if (b) b += " · ";
    b += (old != null ? old.name : c != null && c.unitName != null ? c.unitName : "chưa chọn") + " → " + unit.name;
  }
  return b;
}
const TAG_H = Object.assign({}, C, { sameUnit: C.sameUnit || fakeSameUnit, changeSummary: C.changeSummary || fakeChangeSummary });

function tagState(over) {
  return Object.assign({
    hasKey: true, clientId: 1, global: false, pid: -1, name: null, volumes: null, cfg: null, selType: null, selUnit: null,
    saving: false, saveError: null, savedMsg: null, status: { text: "", bad: false, retry: false }, hits: null, confirm: null,
  }, over || {});
}

test("tagScreenView: empty sheet and no key", () => {
  const v = V.tagScreenView(tagState({ status: { text: "Nhập product ID hoặc tên sản phẩm.", bad: false, retry: false } }), TAG_H);
  assert.equal(v.title, "Quản lý tem RFID");
  assert.equal(v.editor, null);
  assert.equal(v.inputHint, "Product ID hoặc tên sản phẩm");
  assert.equal(v.scope.clientLabel, "CLIENT 1");
  assert.equal(v.scope.showGlobal, true);
  assert.equal(v.scope.band.text, "Đang sửa CLIENT 1: chỉ chuỗi này");
  assert.equal(v.scope.band.kind, "client");
  const nk = V.tagScreenView(tagState({ hasKey: false }), TAG_H);
  assert.equal(nk.noKey, true);
  assert.equal(nk.status.text, "Chưa có khóa API Circa. Mở link cài đặt do quản lý gửi.");
  assert.equal(nk.status.bad, true);
  assert.equal(nk.editor, null);
  const other = V.tagScreenView(tagState({ clientId: 7, global: false }), TAG_H);
  assert.equal(other.scope.showGlobal, false);
  assert.equal(other.scope.clientLabel, "CLIENT 7");
  const g = V.tagScreenView(tagState({ global: true }), TAG_H);
  assert.equal(g.scope.band.text, "Đang sửa GLOBAL: mặc định cho mọi chuỗi");
  assert.equal(g.scope.band.kind, "global");
});

test("tagScreenView: editor from a parsed chain configuration", () => {
  const cfg = C.parseTagConfigs(T_CLIENT, false)[0];
  const v = V.tagScreenView(tagState({ pid: 2009922, name: "Prospan", volumes: "Hộp 1 chai", cfg, selType: cfg.typeTag, selUnit: C.selectedUnit(cfg) }), TAG_H);
  const e = v.editor;
  assert.equal(e.pid, "Product ID 2009922");
  assert.equal(e.name, "Prospan");
  assert.equal(e.volumes, "Quy cách: Hộp 1 chai");
  assert.equal(e.current, "Hiện tại: Tem thường · hộp");
  assert.equal(e.thuongOn, true);
  assert.equal(e.gapOn, false);
  assert.deepEqual(e.units.map((u) => u.label), ["●  hộp   ·   đơn vị nhỏ nhất", "○  lốc   ·   1 lốc = 4 hộp"]);
  assert.deepEqual(e.units.map((u) => u.on), [true, false]);
  assert.equal(e.msg, null, "nothing changed: no message");
  assert.equal(e.canSave, false);
  assert.equal(e.canUndo, false);
});

test("tagScreenView: following Global is noted only in the Client scope", () => {
  const cfg = C.parseTagConfigs(T_GLOBAL, true)[0];
  const sel = { pid: 2009922, cfg, selType: cfg.typeTag, selUnit: C.selectedUnit(cfg) };
  assert.equal(V.tagScreenView(tagState(Object.assign({ global: false }, sel)), TAG_H).editor.current, "Hiện tại: Tem gập · lốc  (đang theo Global)");
  assert.equal(V.tagScreenView(tagState(Object.assign({ global: true }, sel)), TAG_H).editor.current, "Hiện tại: Tem gập · lốc");
  assert.equal(V.tagScreenView(tagState({ pid: 2009922, name: null, cfg, selType: "temgap", selUnit: C.selectedUnit(cfg) }), TAG_H).editor.name, "Sản phẩm 2009922");
});

test("tagScreenView: dirty, messages and LƯU", () => {
  const cfg = C.parseTagConfigs(T_CLIENT, false)[0];
  const lot = cfg.units[1];
  const base = { pid: 2009922, cfg, selType: "temthuong", selUnit: C.selectedUnit(cfg) };
  // type changed
  let e = V.tagScreenView(tagState(Object.assign({}, base, { selType: "temgap" })), TAG_H).editor;
  assert.equal(e.canSave, true);
  assert.equal(e.canUndo, true);
  assert.equal(e.msg.text, "Sẽ đổi: Tem thường → Tem gập");
  assert.equal(e.msg.kind, "warn");
  // unit changed
  e = V.tagScreenView(tagState(Object.assign({}, base, { selUnit: lot })), TAG_H).editor;
  assert.equal(e.canSave, true);
  assert.equal(e.msg.text, "Sẽ đổi: hộp → lốc");
  // both
  e = V.tagScreenView(tagState(Object.assign({}, base, { selType: "temgap", selUnit: lot })), TAG_H).editor;
  assert.equal(e.msg.text, "Sẽ đổi: Tem thường → Tem gập · hộp → lốc");
  // type compared without case
  e = V.tagScreenView(tagState(Object.assign({}, base, { selType: "TemThuong" })), TAG_H).editor;
  assert.equal(e.canSave, false);
});

test("tagScreenView: unconfigured product asks for the missing part", () => {
  const cfg = C.parseTagConfigs(T_NONE, false)[0];
  const base = { pid: 7, cfg, selType: null, selUnit: null };
  let e = V.tagScreenView(tagState(base), TAG_H).editor;
  assert.equal(e.current, "Hiện tại: Chưa cấu hình");
  assert.equal(e.canSave, false);
  e = V.tagScreenView(tagState(Object.assign({}, base, { selType: "temgap" })), TAG_H).editor;
  assert.equal(e.msg.text, "Chọn đơn vị RFID.");
  assert.equal(e.canSave, false);
  e = V.tagScreenView(tagState(Object.assign({}, base, { selUnit: cfg.units[0] })), TAG_H).editor;
  assert.equal(e.msg.text, "Chọn loại tem.");
  assert.equal(e.canSave, false);
  e = V.tagScreenView(tagState(Object.assign({}, base, { selType: "temthuong", selUnit: cfg.units[0] })), TAG_H).editor;
  assert.equal(e.canSave, true);
  assert.equal(e.msg.text, "Sẽ đổi: Chưa cấu hình → Tem thường · chưa chọn → hộp");
  const empty = Object.assign(C.TagConfig(), { productId: 8 });
  const ev = V.tagScreenView(tagState({ pid: 8, cfg: empty }), TAG_H).editor;
  assert.equal(ev.emptyUnits, "Sản phẩm chưa có đơn vị nào trên Circa để chọn.");
});

test("tagScreenView: saving, saved and failed messages", () => {
  const cfg = C.parseTagConfigs(T_CLIENT, false)[0];
  const base = { pid: 2009922, cfg, selType: "temgap", selUnit: cfg.units[1] };
  let e = V.tagScreenView(tagState(Object.assign({}, base, { saving: true })), TAG_H).editor;
  assert.deepEqual(e.msg, { text: "Đang lưu…", kind: "info" });
  assert.equal(e.canSave, false);
  assert.equal(e.canUndo, false);
  e = V.tagScreenView(tagState(Object.assign({}, base, { saveError: "✗ CHƯA LƯU ĐƯỢC (HTTP 500): x Bấm LƯU để thử lại." })), TAG_H).editor;
  assert.equal(e.msg.kind, "bad", "a failed save wins over the Sẽ đổi line");
  assert.equal(e.canSave, true, "selections stay so LƯU can be pressed again");
  const same = { pid: 2009922, cfg, selType: cfg.typeTag, selUnit: C.selectedUnit(cfg) };
  e = V.tagScreenView(tagState(Object.assign({}, same, { savedMsg: "✓ Đã lưu Client 1: Tem thường · hộp." })), TAG_H).editor;
  assert.deepEqual(e.msg, { text: "✓ Đã lưu Client 1: Tem thường · hộp.", kind: "ok" });
});

test("tagScreenView: status, hits and confirmations", () => {
  const hits = [{ productId: 11, name: "A", volumes: "Hộp 10" }, { productId: 12, name: null, volumes: null }];
  const v = V.tagScreenView(tagState({ hits, status: { text: "2 sản phẩm. Chạm để chọn:", bad: false, retry: false } }), TAG_H);
  assert.deepEqual(v.hits, [{ title: "11  ·  A", sub: "Hộp 10" }, { title: "12  ·  ", sub: "" }]);
  const r = V.tagScreenView(tagState({ status: { text: "Lỗi\nChạm vào đây để thử lại.", bad: true, retry: true } }), TAG_H);
  assert.equal(r.status.retry, true);
  assert.equal(r.status.bad, true);
  const d = V.tagScreenView(tagState({ pid: 5, confirm: { kind: "discard" } }), TAG_H);
  assert.deepEqual(d.confirm, { kind: "discard", title: "", text: "Thay đổi của sản phẩm 5 chưa lưu. Bỏ thay đổi?", ok: "Bỏ thay đổi", cancel: "Ở lại" });
  const cfg = C.parseTagConfigs(T_CLIENT, false)[0];
  const g = V.tagScreenView(tagState({ pid: 5, global: true, cfg, selType: "temgap", selUnit: cfg.units[1], confirm: { kind: "global" } }), TAG_H);
  assert.deepEqual(g.confirm, {
    kind: "global", title: "Lưu cấu hình GLOBAL?",
    text: "Sản phẩm 5: Tem gập · lốc.\nÁp dụng cho mọi chuỗi chưa có cấu hình riêng.", ok: "Lưu Global", cancel: "Hủy",
  });
});

test("tagScreenView: amber status and notice for an uncertain save", () => {
  const cfg = C.parseTagConfigs(T_CLIENT, false)[0];
  const same = { pid: 2009922, cfg, selType: cfg.typeTag, selUnit: C.selectedUnit(cfg) };
  const s = V.tagScreenView(tagState({ status: { text: "? CHƯA RÕ", bad: false, retry: false, warn: true } }), TAG_H);
  assert.equal(s.status.warn, true);
  const e = V.tagScreenView(tagState(Object.assign({}, same, { notice: "Circa chưa nhận thay đổi. Chọn lại rồi bấm LƯU." })), TAG_H).editor;
  assert.deepEqual(e.msg, { text: "Circa chưa nhận thay đổi. Chọn lại rồi bấm LƯU.", kind: "warn" });
  const d = V.tagScreenView(tagState(Object.assign({}, same, { selType: "temgap", notice: "x" })), TAG_H).editor;
  assert.ok(d.msg.text.startsWith("Sẽ đổi"), "a new pick wins over the notice");
});

test("videoBox: the video element takes the shape of the camera frame and fills the square stage", () => {
  // Landscape frame: full height, wider than the stage (the sides are clipped).
  assert.deepEqual(V.videoBox(1920, 1080), { width: "177.78%", height: "100%" });
  // Portrait frame, as a phone held upright gives: full width, taller than the stage.
  assert.deepEqual(V.videoBox(1080, 1920), { width: "100%", height: "177.78%" });
  assert.deepEqual(V.videoBox(720, 720), { width: "100%", height: "100%" });
  assert.deepEqual(V.videoBox(1440, 1080), { width: "133.33%", height: "100%" });
  // No frame yet.
  for (const [w, h] of [[0, 0], [0, 1080], [1920, 0], [undefined, undefined], [NaN, 5], [-1, 5]]) {
    assert.deepEqual(V.videoBox(w, h), { width: "100%", height: "100%" });
  }
});

test("videoBox: the guide (middle 60% of the stage) is the square the scanner decodes", async () => {
  const { cropRect } = await import("../js/scanner.js");
  for (const [w, h] of [[1920, 1080], [1080, 1920], [1280, 720], [720, 1280], [3840, 2160], [1440, 1080], [640, 640]]) {
    const box = V.videoBox(w, h);
    // Stage of 1000 x 1000 CSS px: the element is centred in it, one frame pixel = scale CSS px.
    const elW = parseFloat(box.width) * 10, elH = parseFloat(box.height) * 10;
    const scale = elW / w;
    assert.ok(Math.abs(elH / h - scale) < 0.001, "the element has the shape of the frame " + w + "x" + h);
    assert.ok(elW >= 999.9 && elH >= 999.9, "the stage is filled");
    const crop = cropRect(w, h);
    // The crop, in stage coordinates.
    const left = (1000 - elW) / 2 + crop.sx * scale, top = (1000 - elH) / 2 + crop.sy * scale, side = crop.side * scale;
    assert.ok(Math.abs(left - 200) < 2 && Math.abs(top - 200) < 2 && Math.abs(side - 600) < 2,
      w + "x" + h + ": crop at " + left.toFixed(1) + "," + top.toFixed(1) + " side " + side.toFixed(1));
  }
});

// ---- lost stock (location WH-MISSING, "Kho thất lạc"): not counted, but said

const LOST_STOCK_2271 = '{"success":true,"data":{"list":['
  + '{"sku":"CIRCA.STA-SCA-002","product_id":2271,"base_unit":"viên","on_hand_qty":125,"available_qty":100,'
  + '"seller_code":"CIRCA","items":['
  + '{"location_code":"WH-MISSING","location_name":"Kho thất lạc","on_hand_qty":25,"available_qty":25,"details":['
  + '{"lot_date":"060425-290428","on_hand_qty":5,"doc_code":"PO1"},'
  + '{"lot_date":"440626-270629","on_hand_qty":20,"doc_code":"PO2"}]},'
  + '{"location_code":"General","location_name":"General","on_hand_qty":100,"available_qty":100,"details":['
  + '{"lot_date":"490726-150729","on_hand_qty":100,"doc_code":"PO3"}]}]}'
  + '],"total":1,"limit":50,"page":1}}';

function lostResult(text, id) {
  const stock = C.parseStock(text, id);
  stock.fetchedAt = at(9, 0, 0);
  stock.storeId = "s58";
  stock.storeName = "CIRCA BEVERLY";
  return res({ productId: id, byProductId: true, stock });
}

test("lost stock: the main line gives the shelf stock and names the lost quantity", () => {
  const r = lostResult(LOST_STOCK_2271, 2271);
  assert.equal(V.stockLine(r).text, "Tồn POS: 100 viên · thất lạc 25 viên");
  // The history chip stays short: the shelf stock only.
  assert.equal(V.historyRow(r).stock, "POS 100 viên");
  // "Theo lô" lists what can be picked.
  const lots = V.lotRows(r);
  assert.equal(lots.title, "THEO LÔ (1)");
  assert.equal(lots.rows[0].head, "Lô 490726 · HSD 15/07/2029");
  assert.equal(lots.rows[0].where, "CIRCA.STA-SCA-002 · General");

  const d = V.detailView(r, {});
  assert.equal(d.stock.total, "Tồn POS: 100 viên");
  // Shelf stock = what can be sold here, so no "có thể bán" line; the lost stock is spelled out.
  assert.equal(d.stock.sub, "CIRCA BEVERLY · cập nhật 09:00:00 · thất lạc 25 viên (không tính vào tồn)");
  assert.deepEqual(d.stock.lines.map((l) => l.text), [
    "Kho thất lạc (WH-MISSING): 25 viên",
    "Lô 060425 · HSD 29/04/2028 · 5 viên · PO1",
    "Lô 440626 · HSD 27/06/2029 · 20 viên · PO2",
    "General: 100 viên",
    "Lô 490726 · HSD 15/07/2029 · 100 viên · PO3",
  ]);
});

test("lost stock: a product that is only lost reads as no stock", () => {
  const text = '{"success":true,"data":{"list":['
    + '{"sku":"CIRCA.AKC62AXH","product_id":879872,"base_unit":"miếng","on_hand_qty":40,"available_qty":0,'
    + '"seller_code":"CIRCA","items":['
    + '{"location_code":"WH-MISSING","location_name":"Kho thất lạc","on_hand_qty":40,"available_qty":40,"details":['
    + '{"lot_date":"BD09A-070728","on_hand_qty":40,"doc_code":"PO4"}]}]}],"total":1}}';
  const r = lostResult(text, 879872);
  assert.equal(V.stockLine(r).text, "Tồn POS: 0 miếng · thất lạc 40 miếng");
  assert.equal(V.lotRows(r), null);
  const d = V.detailView(r, {});
  assert.equal(d.stock.total, "Tồn POS: 0 miếng");
  assert.equal(d.stock.sub, "CIRCA BEVERLY · cập nhật 09:00:00 · thất lạc 40 miếng (không tính vào tồn)");
  // No lost stock: nothing is added.
  const plain = lostResult(R_STOCK_4751, 4751);
  assert.equal(V.stockLine(plain).text, "Tồn POS: 34 viên");
  assert.ok(!V.detailView(plain, {}).stock.sub.includes("thất lạc"));
});

test("lost stock: the history shows one line out of the shelf, named", () => {
  const mv = (atIso, type, dir, qty, lot, loc, code, ref) => '{"id":"x","product_id":2271,"base_quantity":' + qty
    + ',"lot_date":"' + lot + '","type":"' + type + '","ref_number":"' + ref + '","location":{"name":"' + loc
    + '","code":"' + code + '"},"created_at":"' + atIso + '","sku_code":"CIRCA.STA-SCA-002","quantity_change_direction":"' + dir + '"}';
  const h = C.parseHistory('{"success":true,"data":{"allocations":['
    + mv("2026-12-18T02:00:00Z", "CHANGE_QUANTITY_DECREASE", "DECREASE", 2, "060425-290428", "Kho thất lạc", "WH-MISSING", "ADQ2") + ","
    + mv("2026-12-18T02:00:00Z", "CHANGE_QUANTITY_INCREASE", "INCREASE", 2, "060425-290428", "General", "General", "ADQ2") + ","
    + mv("2026-12-16T11:30:38Z", "CHANGE_QUANTITY_INCREASE", "INCREASE", 25, "440626-270629", "Kho thất lạc", "WH-MISSING", "ADQ1") + ","
    + mv("2026-12-16T11:30:38Z", "CHANGE_QUANTITY_DECREASE", "DECREASE", 25, "440626-270629", "General", "General", "ADQ1") + ","
    + mv("2026-12-10T11:07:20Z", "CHANGE_QUANTITY_INCREASE", "INCREASE", 1, "490726-150729", "General", "General", "ADQ0")
    + "]}}", 2271);
  h.fetchedAt = C.parseIso("2026-12-23T10:00:00Z");
  h.onHandNow = 100;
  h.baseUnit = "viên";
  const v = V.stockHistoryView({ result: lostResult(LOST_STOCK_2271, 2271), history: h, loading: false, error: null });
  assert.equal(v.moves.length, 3);
  assert.ok(v.moves[0].title.endsWith("Tìm lại từ thất lạc"));
  assert.equal(v.moves[0].qty, "+2");
  assert.ok(v.moves[1].title.endsWith("Chuyển sang thất lạc"));
  assert.equal(v.moves[1].qty, "-25");
  assert.equal(v.moves[1].qtyTone, "bad");
  assert.ok(v.moves[1].lot.endsWith("General"));
  assert.ok(v.moves[2].title.endsWith("Điều chỉnh tăng"));
  const row = (l) => v.summary.find((x) => x.label.startsWith(l));
  assert.equal(row("Tồn đầu kỳ").value, "122 viên");
  assert.equal(row("Nhập").value, "+3");
  assert.equal(row("Xuất").value, "-25");
  assert.equal(row("Tồn hiện tại").value, "100 viên");
  assert.equal(v.summary.some((x) => x.label === "Chuyển nội bộ chưa khớp"), false);
});
