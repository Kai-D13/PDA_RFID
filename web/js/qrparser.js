// Port of QrParser.java: turns whatever the scanner produced into either a product id or a
// Buymed QR code.
//
// Accepted input:
//  - a bare product id (1-10 digits), e.g. typed by hand: "1101363"
//  - a URL or text carrying p=/pid=/productId=/product_id=, or a JSON {"productId": ...},
//    e.g. "thuocsi.vn/qr/1787548411337B731?p=1101363" (the API ignores the query string)
//  - a Buymed QR URL or bare code: "thuocsi.vn/qr/1787548411337B731",
//    "https://qr.v2.circa.vn/item/1757390400000MC011", "1757390400000MC011"
//    (same rule as the API: everything after the last "/", query and fragment stripped)
//  - "RFIDCFG:{json}": a settings QR
//
// Java semantics kept on purpose (see the tests): trim() removes only chars <= U+0020, \s is
// ASCII whitespace only, and case-insensitive matching is ASCII only (no "u" regex flag).

export const EMPTY = 0;
export const PRODUCT_ID = 1;
export const QR_CODE = 2;
export const CONFIG = 3;

export const CONFIG_PREFIX = "RFIDCFG:";

const DIGITS = /^[0-9]{1,10}$/;
const PID_PARAM = /(?:^|[?&#;\/])(?:product_?id|pid|p)=([0-9]{1,12})/i;
// Java's \s is [ \t\n\x0B\f\r]; JS \s would also match U+00A0 and other Unicode spaces.
const PID_JSON = /"product_?id"[ \t\n\x0B\f\r]*:[ \t\n\x0B\f\r]*"?([0-9]{1,12})/i;
/** 13-digit epoch-millis mint time, then machine code + sequence. */
const BUYMED_CODE = /^([0-9]{13})([A-Za-z0-9]+)$/;
/** AIM symbology identifier some scanners prepend, e.g. "]Q1". */
const AIM_PREFIX = /^\][A-Za-z][0-9A-Za-z]/;

/**
 * Result of parse(): same fields as QrParser.Parsed. `thuocsi` marks a thuocsi.vn link: such a
 * label is minted once, so its code is its own parent QR. A Circa item link
 * (qr.v2.circa.vn/item/...) may be a reprint of another QR.
 */
function newParsed() {
  return { kind: EMPTY, productId: -1, code: null, text: null, thuocsi: false };
}

export function parse(raw) {
  const p = newParsed();
  const s = clean(raw);
  p.text = s;
  if (s === "") {
    p.kind = EMPTY;
    return p;
  }
  if (startsWithIgnoreCase(s, CONFIG_PREFIX)) {
    p.kind = CONFIG;
    p.code = s.substring(CONFIG_PREFIX.length);
    return p;
  }
  if (DIGITS.test(s)) {
    p.kind = PRODUCT_ID;
    p.productId = Number(s);
    return p;
  }
  let m = PID_PARAM.exec(s);
  if (m === null) m = PID_JSON.exec(s);
  if (m !== null) {
    p.kind = PRODUCT_ID;
    p.productId = Number(m[1]);
    return p;
  }

  let c = s;
  const cut = indexOfAny(c, "?", "#");
  if (cut >= 0) c = c.substring(0, cut);
  while (c.endsWith("/")) c = c.substring(0, c.length - 1);
  const slash = c.lastIndexOf("/");
  if (slash >= 0) c = c.substring(slash + 1);
  c = javaTrim(c);
  if (c === "") {
    p.kind = EMPTY;
    return p;
  }
  p.kind = QR_CODE;
  p.code = c;
  p.thuocsi = isThuocsiLink(s);
  return p;
}

/** "thuocsi.vn/qr/...", with or without scheme / "www."; not a host that merely contains the name. */
export function isThuocsiLink(text) {
  let s = String(text).toLowerCase();
  const scheme = s.indexOf("://");
  if (scheme >= 0) s = s.substring(scheme + 3);
  const slash = s.indexOf("/");
  if (slash <= 0) return false;
  const host = s.substring(0, slash);
  return host === "thuocsi.vn" || host.endsWith(".thuocsi.vn");
}

/** First 13 digits of a Buymed code (the mint timestamp), or null if it does not look like one. */
export function batchTimestamp(code) {
  if (code == null) return null;
  const m = BUYMED_CODE.exec(code);
  return m !== null ? m[1] : null;
}

/** Part of a Buymed code after the timestamp: machine code + sequence number. */
export function afterTimestamp(code) {
  if (code == null) return null;
  const m = BUYMED_CODE.exec(code);
  return m !== null ? m[2] : null;
}

/** Drops control chars, DEL, BOM and zero-width space, trims, then strips an AIM prefix. */
export function clean(raw) {
  if (raw == null) return "";
  const t = String(raw);
  let b = "";
  for (let i = 0; i < t.length; i++) {
    const ch = t.charCodeAt(i);
    if (ch < 0x20 || ch === 0x7f || ch === 0xfeff || ch === 0x200b) continue;
    b += t.charAt(i);
  }
  let s = javaTrim(b);
  const aim = AIM_PREFIX.exec(s);
  if (aim !== null) s = javaTrim(s.substring(aim[0].length));
  return s;
}

function indexOfAny(s, a, b) {
  const i = s.indexOf(a);
  const j = s.indexOf(b);
  if (i < 0) return j;
  if (j < 0) return i;
  return Math.min(i, j);
}

/** Java String.trim(): strips chars <= U+0020 only (JS trim() also strips U+00A0, U+FEFF...). */
function javaTrim(s) {
  return s.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, "");
}

/** Java regionMatches(true, 0, prefix, 0, prefix.length()). */
function startsWithIgnoreCase(s, prefix) {
  if (s.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (!charEqualsIgnoreCase(s.charAt(i), prefix.charAt(i))) return false;
  }
  return true;
}

// Java's per-char case-insensitive compare: equal, or equal upper case, or equal lower case of
// the upper case. Character.toUpperCase/toLowerCase(char) map one char to one char.
function charEqualsIgnoreCase(a, b) {
  if (a === b) return true;
  const ua = upper1(a);
  const ub = upper1(b);
  return ua === ub || lower1(ua) === lower1(ub);
}

function upper1(ch) {
  const u = ch.toUpperCase();
  return u.length === 1 ? u : ch;
}

function lower1(ch) {
  if (ch === "İ") return "i"; // Character.toLowerCase('İ') == 'i'
  const l = ch.toLowerCase();
  return l.length === 1 ? l : ch;
}
