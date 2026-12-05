// Tests for web/js/qrparser.js, ported from LogicTest.java (QR parsing) and
// ParentQrTest.java (thuocsi link flag), plus checks where Java and JS semantics differ.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as QrParser from "../js/qrparser.js";

function code(input, expected) {
  const p = QrParser.parse(input);
  assert.equal(p.kind, QrParser.QR_CODE, input);
  assert.equal(p.code, expected, input);
  return p;
}

// ------------------------------------------------------------ LogicTest.java

test("parsesTheThreeDocumentedFormats", () => {
  code("https://qr.v2.circa.vn/item/1757390400000MC011", "1757390400000MC011");
  code("https://thuocsi.vn/qr/1757390400000MC011", "1757390400000MC011");
  code("1757390400000MC011", "1757390400000MC011");
  code("thuocsi.vn/qr/1787548411337B731", "1787548411337B731");
});

test("stripsQueryFragmentSlashAndScannerNoise", () => {
  code("https://thuocsi.vn/qr/1757390400000MC011/", "1757390400000MC011");
  code("https://thuocsi.vn/qr/1757390400000MC011?utm=x#top", "1757390400000MC011");
  code("  thuocsi.vn/qr/1787548411337B731\r\n", "1787548411337B731");
  code("]Q1thuocsi.vn/qr/1787548411337B731", "1787548411337B731");
  code("﻿1787548411337B731\t", "1787548411337B731");
});

test("readsProductIdsDirectly", () => {
  assert.equal(QrParser.parse("1101363").productId, 1101363);
  assert.equal(QrParser.parse(" 1109 \n").kind, QrParser.PRODUCT_ID);
  assert.equal(QrParser.parse("https://x.vn/p?productId=1109&lot=A").productId, 1109);
  assert.equal(QrParser.parse("https://x.vn/p?product_id=1109").productId, 1109);
  assert.equal(QrParser.parse('{"productId": 1109, "lot": "L1"}').productId, 1109);
  const withP = QrParser.parse("https://thuocsi.vn/qr/1787548411337B731?p=1101363");
  assert.equal(withP.kind, QrParser.PRODUCT_ID);
  assert.equal(withP.productId, 1101363);
  assert.equal(QrParser.parse("https://thuocsi.vn/qr/1787548411337B731?utm=1&page=2").kind, QrParser.QR_CODE);
  // 13-digit numbers are Buymed codes / EANs, not product ids
  assert.equal(QrParser.parse("8934567890123").kind, QrParser.QR_CODE);
});

test("recognisesConfigAndEmpty", () => {
  const p = QrParser.parse('RFIDCFG:{"customerId":1}');
  assert.equal(p.kind, QrParser.CONFIG);
  assert.equal(p.code, '{"customerId":1}');
  assert.equal(QrParser.parse("  \r\n").kind, QrParser.EMPTY);
  assert.equal(QrParser.parse("///").kind, QrParser.EMPTY);
});

test("splitsBatchParts", () => {
  assert.equal(QrParser.batchTimestamp("1787548411337B731"), "1787548411337");
  assert.equal(QrParser.afterTimestamp("1787548411337B731"), "B731");
  assert.equal(QrParser.batchTimestamp("ABC123"), null);
  assert.equal(QrParser.batchTimestamp("1101363"), null);
});

// ------------------------------------------------------------ ParentQrTest.java

test("thuocsiLinksAreTheirOwnParent", () => {
  const p = QrParser.parse("https://thuocsi.vn/qr/1791448234209AA1");
  assert.equal(p.kind, QrParser.QR_CODE);
  assert.equal(p.code, "1791448234209AA1");
  assert.equal(p.thuocsi, true);
  assert.equal(QrParser.parse("thuocsi.vn/qr/1787548411337B731").thuocsi, true);
  assert.equal(QrParser.parse("HTTPS://WWW.THUOCSI.VN/qr/1787548411337B731?x=1").thuocsi, true);

  // A Circa item label may be a reprint; a bare code says nothing about where it came from.
  assert.equal(QrParser.parse("https://qr.v2.circa.vn/item/1794363702000C11").thuocsi, false);
  assert.equal(QrParser.parse("1794363702000C11").thuocsi, false);
  assert.equal(QrParser.parse("B51A217125B970000000266B").thuocsi, false);
  // The name somewhere else in the link is not the host.
  assert.equal(QrParser.parse("https://qr.v2.circa.vn/thuocsi.vn/qr/1794363702000C11").thuocsi, false);
  assert.equal(QrParser.parse("https://notthuocsi.vn/qr/1794363702000C11").thuocsi, false);
});

// ------------------------------------------------------------ JS port specifics

test("constants and the shape of a parse result", () => {
  assert.equal(QrParser.EMPTY, 0);
  assert.equal(QrParser.PRODUCT_ID, 1);
  assert.equal(QrParser.QR_CODE, 2);
  assert.equal(QrParser.CONFIG, 3);
  assert.equal(QrParser.CONFIG_PREFIX, "RFIDCFG:");
  assert.deepEqual(QrParser.parse(null), { kind: 0, productId: -1, code: null, text: "", thuocsi: false });
  assert.deepEqual(QrParser.parse(" 1109 "), { kind: 1, productId: 1109, code: null, text: "1109", thuocsi: false });
  assert.deepEqual(QrParser.parse("thuocsi.vn/qr/1787548411337B731?utm=1"), {
    kind: 2, productId: -1, code: "1787548411337B731", text: "thuocsi.vn/qr/1787548411337B731?utm=1", thuocsi: true,
  });
});

test("clean drops control chars, BOM, zero-width space and an AIM prefix only at the start", () => {
  assert.equal(QrParser.clean(null), "");
  assert.equal(QrParser.clean("\u0000ab\u007Fc​d﻿"), "abcd");
  assert.equal(QrParser.clean("  ]Q1  1787548411337B731 "), "1787548411337B731");
  assert.equal(QrParser.clean("x]Q1y"), "x]Q1y");
  assert.equal(QrParser.clean("]1abc"), "]1abc"); // second char must be a letter
});

test("Java trim semantics: a no-break space is kept, so it is not a bare product id", () => {
  // Java's String.trim() removes only chars <= U+0020; JS trim() would also remove U+00A0.
  const p = QrParser.parse(" 1101363");
  assert.equal(p.kind, QrParser.QR_CODE);
  assert.equal(p.code, " 1101363");
  assert.equal(QrParser.parse("1101363　").kind, QrParser.QR_CODE);
});

test("Java regex semantics: \\s is ASCII only, case-insensitive matching is ASCII only", () => {
  // Java \s does not match U+00A0, so this is not a JSON product id.
  assert.equal(QrParser.parse('{"productId": 1109}').kind, QrParser.QR_CODE);
  assert.equal(QrParser.parse('{"PRODUCT_ID" :\t "1109"}').productId, 1109);
  assert.equal(QrParser.parse("https://x.vn/a?P=77").productId, 77);
  assert.equal(QrParser.parse("https://x.vn/a;PID=78").productId, 78);
  assert.equal(QrParser.parse("p=79").productId, 79);
  // A dotless i is not an ASCII "i" (Java (?i) without UNICODE_CASE is ASCII only).
  assert.equal(QrParser.parse("https://x.vn/a?pıd=1").kind, QrParser.QR_CODE);
  assert.equal(QrParser.parse("https://x.vn/a?PRODUCTID=5").productId, 5);
  // Only the first 12 digits of p= are read.
  assert.equal(QrParser.parse("https://x.vn/a?p=1234567890123").productId, 123456789012);
  // The marker must follow start, ?, &, #, ; or /.
  assert.equal(QrParser.parse("https://x.vn/a?xp=12").kind, QrParser.QR_CODE);
});

test("config prefix is matched like Java regionMatches(ignoreCase)", () => {
  assert.equal(QrParser.parse("rfidcfg:{}").kind, QrParser.CONFIG);
  assert.equal(QrParser.parse("rfidcfg:{}").code, "{}");
  // Character.toUpperCase('ı') == 'I', so Java accepts a dotless i here.
  assert.equal(QrParser.parse("RFıDCFG:{}").kind, QrParser.CONFIG);
  // Character.toUpperCase('ﬁ') stays 'ﬁ' (String.toUpperCase would give "FI").
  assert.equal(QrParser.parse("RﬁDCFG:{}").kind, QrParser.QR_CODE);
  assert.equal(QrParser.parse("RFIDCFG").kind, QrParser.QR_CODE);
  assert.equal(QrParser.parse("RFIDCFG:").kind, QrParser.CONFIG);
  assert.equal(QrParser.parse("RFIDCFG:").code, "");
});

test("batch parts need exactly 13 leading digits then letters/digits", () => {
  assert.equal(QrParser.batchTimestamp(null), null);
  assert.equal(QrParser.afterTimestamp(null), null);
  assert.equal(QrParser.afterTimestamp("1757390400000MC011"), "MC011");
  assert.equal(QrParser.batchTimestamp("1757390400000"), null);
  assert.equal(QrParser.batchTimestamp("1757390400000-A"), null);
  assert.equal(QrParser.afterTimestamp("17573904000001234"), "1234");
});

test("isThuocsiLink needs a host before the first slash", () => {
  assert.equal(QrParser.isThuocsiLink("thuocsi.vn"), false);
  assert.equal(QrParser.isThuocsiLink("/thuocsi.vn/qr/x"), false);
  assert.equal(QrParser.isThuocsiLink("m.thuocsi.vn/qr/x"), true);
  assert.equal(QrParser.isThuocsiLink("http://thuocsi.vn.evil.com/qr/x"), false);
});
