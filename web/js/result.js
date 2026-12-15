// What one scan resolved to: the web counterpart of LookupResult.java (same field names and
// status values), shared by the lookup logic (resolver.js) and the screens (view.js).

export const TEM_THUONG = 1;
export const TEM_GAP = 2;
export const OTHER_TAG = 3;
export const UNCONFIGURED = 4;
export const NOT_IN_DATA = 5;
export const ERROR = 6;
export const CONFIG = 7;
/**
 * Web only: the product is known but Circa could not be asked for its tag configuration
 * (network, refused key). The APK falls back to its packaged table here; the web app has no
 * table and must not guess, so the operator is told to scan again.
 */
export const TAG_UNKNOWN = 8;
/**
 * The product is on the list of products that get no RFID label (web/data/no-rfid.json). The
 * list wins over Circa's tag configuration. Same value as LookupResult.NO_TAG.
 */
export const NO_TAG = 9;

/** A new result with the defaults of LookupResult.java. `now` is the scan time in epoch ms. */
export function LookupResult(now) {
  return {
    status: 0,
    tagType: null,
    productId: -1,
    productName: null,
    rfidUnit: null,
    // Where tagType / rfidUnit come from: "Circa · Client 1" or "Circa · Global".
    tagSource: null,
    // Always null on the web (no packaged table to disagree with Circa).
    localTag: null,
    input: null,
    // Looked up by product id (typed, or carried in the scanned text): every lot is listed.
    byProductId: false,
    code: null,
    source: null,
    warning: null,
    error: null,
    elapsedMs: 0,
    time: typeof now === "number" ? now : Date.now(),

    // From Circa's QR lookup.
    sku: null,
    lot: null,
    expiry: null,
    qrUnit: null,
    images: [],
    // Store selected when the code was scanned.
    storeLabel: null,

    // Filled in after the result is shown.
    stock: null,
    detail: null,
    stockError: null,
    stockLoading: false,
    nw: null,
    nwError: null,
    // nwError is "not configured" (no key / no NW warehouse), not a failure.
    nwSetup: false,
    nwLoading: false,

    // The QR this label was printed from. Set at once for a thuocsi.vn label (its own parent),
    // otherwise looked up on Nextwaves after the result shows.
    parentQr: null,
    parentSelf: false,
    run: null,
    parentError: null,
    parentLoading: false,
  };
}

export function statusForTag(tagType) {
  if (tagType === null || tagType === undefined) return UNCONFIGURED;
  const t = String(tagType).toLowerCase();
  if (t === "temthuong") return TEM_THUONG;
  if (t === "temgap") return TEM_GAP;
  return OTHER_TAG;
}

export function isTag(r) {
  return r.status === TEM_THUONG || r.status === TEM_GAP || r.status === OTHER_TAG;
}

/** A product was identified, so stock / images can be fetched for it. */
export function hasProduct(r) {
  return r.productId >= 0 && r.status !== ERROR && r.status !== CONFIG;
}
