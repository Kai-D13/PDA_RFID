// Scan text -> what to show: port of Resolver.java for the web app, plus the code of
// MainActivity that puts the later answers (stock, NW tag count, parent QR) on a result.
//
// Differences from the APK (decided for the web app):
//  - No packaged product table, no persisted scan cache, no batch inference, no Buymed API
//    fallback, no "online" switch: the page is always online.
//  - QR lookups are remembered for the session only (LRU of QR_CACHE_SIZE codes).
//  - The tag type comes only from Circa's tag configuration (the chain's own, else Global). The
//    two scopes are asked in parallel and then the Java precedence applies. When Circa cannot be
//    asked, the result says TAG_UNKNOWN instead of guessing.
//  - A product on the list of products that get no RFID label (deps.noTag, notag.js) is NO_TAG
//    whatever Circa says, as in the APK; Circa's tag configuration is not asked for it.
//
// Also the data side of the tag screen (TagConfigActivity): tagLookup, loadTagConfig,
// saveTagConfig, tagContextCurrent, tagChanged. A save goes out only with the key, client and
// store its configuration was loaded with (another tab may have changed them since).
//
// Every async method resolves, never rejects: failures come back as data, as in Java.
// Calls overlap (a scan can start while the previous one's stock call is in flight, and the store
// can change in between), so answers are cached under the store / warehouse / key generation they
// were asked with, and applyExtra / applyNw drop numbers of another store / warehouse.

import * as circa from "./circa.js";
import * as nextwaves from "./nextwaves.js";
import * as QrParser from "./qrparser.js";
import { readSetupFragment } from "./settings.js";
import {
  CONFIG, ERROR, NO_TAG, TAG_UNKNOWN, UNCONFIGURED, LookupResult, hasProduct, isTag, statusForTag,
} from "./result.js";

/** Scanning many cartons of one product in a row should not hit the stock API each time. */
export const STOCK_TTL_MS = 60000;
/** A product whose details Circa does not have is not asked for again for this long. */
export const DETAIL_RETRY_MS = 10 * 60000;
/** How long Circa's tag configuration of a product is reused before it is read again. */
export const TAG_TTL_MS = 10 * 60000;
/**
 * After a network / server failure of a tag call, a product with an older answer uses it without
 * asking for this long. A product without one is still asked: there is nothing else to show.
 */
export const TAG_DOWN_MS = 30000;

export const STOCK_CACHE_SIZE = 200;
export const HISTORY_CACHE_SIZE = 20;
export const DETAIL_CACHE_SIZE = 300;
export const NW_STOCK_CACHE_SIZE = 200;
export const NW_PRODUCT_CACHE_SIZE = 300;
export const RUN_CACHE_SIZE = 500;
export const TAG_CACHE_SIZE = 500;
export const QR_CACHE_SIZE = 500;

const SETUP_HINT = "mở link cài đặt do quản lý gửi";
const NO_CIRCA_KEY = "Chưa có khóa API Circa (" + SETUP_HINT + ")";
const NO_NW_KEY = "chưa có khóa Nextwaves (" + SETUP_HINT + ")";
const FIND_ID_HINT = " Hoặc bấm TÌM ID để nhập product ID.";
const TAG_UNKNOWN_WARNING = "Chưa lấy được loại tem từ Circa, quét lại.";
/** Added to a result when the list of products without a label could not be loaded at all. */
export const NO_TAG_LIST_MISSING = "Chưa tải được danh sách không dán tem.";

/** `input` of a result from a settings QR / a scanned setup link: never their text (it holds keys). */
const CONFIG_INPUT = "RFIDCFG";
const LINK_INPUT = "Link cài đặt";
const BAD_LINK_MESSAGE = "Link cài đặt không hợp lệ. Xin quản lý gửi lại link.";
const SETUP_ON_TAG_SCREEN = "Đây là QR cài đặt. Quay về màn quét rồi quét lại mã này.";
/** Prefix of an unexpected failure (TagConfigActivity.doSave). */
const APP_ERROR = "Lỗi trong app: ";
/** A save whose key, client or store changed since its configuration was loaded (here or in another tab). */
const SETTINGS_CHANGED = "Kho hoặc khóa trên máy đã đổi từ lúc mở sản phẩm này. Đã tải lại cấu hình, kiểm tra rồi lưu lại.";

/** Global is saved only from Client 1, as on the admin page. */
function globalNotAllowed(clientId) {
  return "Chỉ Client 1 được lưu cấu hình Global. Máy này đang ở Client " + clientId + ".";
}

/** Text with a URL fragment carrying a "k=" part, readable or not: a setup link. */
function hasSetupFragment(text) {
  if (text.indexOf("#") < 0) return false;
  try {
    return readSetupFragment(text) !== null;
  } catch (e) {
    return true;
  }
}

/** CONFIG_INPUT / LINK_INPUT for a parsed setup code, else null. */
function setupLabel(p) {
  if (p.kind === QrParser.CONFIG) return CONFIG_INPUT;
  return p.text !== "" && hasSetupFragment(p.text) ? LINK_INPUT : null;
}

/**
 * True for a settings QR ("RFIDCFG:...") and for a setup link ("...#k=..."), readable or not:
 * resolve() applies these instead of looking them up, and keeps their text off the result.
 */
export function isSetupCode(raw) {
  try {
    return setupLabel(QrParser.parse(raw)) !== null;
  } catch (e) {
    return false;
  }
}

/** "Không tìm thấy mã QR X" -> "Không tìm thấy mã QR X." so the hint after it reads as a new sentence. */
function endSentence(text) {
  const t = String(text).trimEnd();
  return /[.!?…]$/.test(t) ? t : t + ".";
}

/**
 * A scanned code (no spaces, plain ASCII, at least 8 chars, has a digit) rather than a product
 * name typed by hand (TagConfigActivity.looksLikeCode).
 */
export function looksLikeCode(t) {
  if (t == null) return false;
  const s = String(t);
  if (s.length < 8) return false;
  let digit = false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c <= 0x20 || c > 0x7e) return false;
    if (c >= 0x30 && c <= 0x39) digit = true;
  }
  return digit;
}

/** Access-ordered map that drops the least recently used entry above `max` (Java LinkedHashMap). */
class Lru {
  constructor(max) {
    this.max = max;
    this.map = new Map();
  }

  get(k) {
    if (!this.map.has(k)) return null;
    const v = this.map.get(k);
    this.map.delete(k);
    this.map.set(k, v);
    return v;
  }

  set(k, v) {
    this.map.delete(k);
    this.map.set(k, v);
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value);
  }

  delete(k) {
    this.map.delete(k);
  }

  clear() {
    this.map.clear();
  }
}

// ------------------------------------------------------------------ applying answers to a result

/**
 * Puts Circa's tag type and RFID unit on the result. False (nothing changed) when `cfg` has no
 * tag type.
 */
export function applyTag(r, cfg, clientId) {
  if (cfg == null || !circa.hasTag(cfg)) return false;
  r.tagType = cfg.typeTag;
  r.rfidUnit = circa.unitLabel(cfg);
  r.status = statusForTag(cfg.typeTag);
  r.tagSource = "Circa · " + (circa.fromGlobal(cfg) ? "Global" : "Client " + clientId);
  r.localTag = null;
  return true;
}

/**
 * The product is on the list of products that get no RFID label (Resolver.applyNoTag):
 * `source` is the list's own label, shown where the source of a tag type is shown.
 */
export function applyNoTag(r, source) {
  r.status = NO_TAG;
  r.tagType = null;
  r.rfidUnit = null;
  r.tagSource = source;
  r.localTag = null;
  r.warning = null;
}

/** Circa answered and has no tag type for the product. */
function setUnconfigured(r) {
  r.status = UNCONFIGURED;
  r.tagType = null;
  r.rfidUnit = null;
  r.tagSource = null;
  r.localTag = null;
  r.warning = "Product " + r.productId + " chưa cấu hình tem trên Circa.";
}

/** Warnings resolve() writes about a tag type it could not show. */
function isTagWarning(w) {
  return w != null && (w.startsWith("Circa chưa cấu hình") || w.startsWith("Product ")
    || w.startsWith(TAG_UNKNOWN_WARNING));
}

/** Numbers from another store must never be shown as the current store's stock. */
export function dropStockOfOtherStore(r, settings) {
  if (r.stock != null && r.stock.storeId !== settings.storeId()) r.stock = null;
}

/** A tag count of another NW warehouse is not the current store's. */
export function dropNwOfOtherWarehouse(r, settings) {
  if (r.nw != null && String(r.nw.warehouseId).toLowerCase() !== settings.nwWarehouseId().toLowerCase()) r.nw = null;
}

/**
 * A fetchExtra answer onto its result (MainActivity.loadExtra, UI part). True when the tag card
 * changed: a forced refresh re-read the tag configuration and it now says something else.
 */
export function applyExtra(r, x, settings) {
  r.stockLoading = false;
  if (x.detail != null) r.detail = x.detail;
  if (x.stock != null) r.stock = x.stock;
  let changed = false;
  // The list of products without a label decides for a NO_TAG result, not Circa's configuration.
  if (hasProduct(r) && x.tag != null && r.status !== NO_TAG) {
    if (applyTag(r, x.tag, settings.circaClientId())) {
      // Warnings of resolve() about a missing tag type no longer hold.
      if (isTagWarning(r.warning)) r.warning = null;
      changed = true;
    } else if (isTag(r) || r.status === TAG_UNKNOWN) {
      // Circa answered, without a tag type: the same outcome resolve() gives such a product.
      setUnconfigured(r);
      changed = true;
    }
  }
  // The store may have changed while this was in flight.
  dropStockOfOtherStore(r, settings);
  r.stockError = x.error;
  return changed;
}

/** A fetchNw answer onto its result (MainActivity.loadNw, UI part). */
export function applyNw(r, x, settings) {
  r.nwLoading = false;
  if (x.stock != null) r.nw = x.stock;
  if (x.setup) r.nw = null;
  // The store (and so the NW warehouse) may have changed while this was in flight.
  dropNwOfOtherWarehouse(r, settings);
  r.nwError = x.error;
  r.nwSetup = Boolean(x.setup);
}

/** A fetchParent answer onto its result (MainActivity.loadParent, UI part). */
export function applyParent(r, x) {
  r.parentLoading = false;
  if (x.run != null) {
    r.run = x.run;
    if (x.run.found) r.parentQr = x.run.parentQr;
  }
  r.parentError = x.error;
}

/**
 * Whether to look up the parent QR of a result (guard of MainActivity.loadParent): nothing to do
 * for a product-id lookup (no label), a thuocsi.vn label (its own parent), a settings QR, or while
 * a lookup runs; a code no service resolved is most likely a misread, so only when forced.
 */
export function wantsParent(r, force) {
  if (r.code == null || r.parentSelf || r.status === CONFIG || r.parentLoading) return false;
  if (r.status === ERROR && r.productId < 0 && !force) return false;
  return true;
}

// ------------------------------------------------------------------ resolver

export function createResolver(settings, deps = {}) {
  const d = Object.assign({}, deps, { now: typeof deps.now === "function" ? deps.now : Date.now });
  const now = d.now;
  // The list of products that get no RFID label (notag.js createNoTag); null = feature off.
  const noTag = deps.noTag || null;

  const stockCache = new Lru(STOCK_CACHE_SIZE);
  const historyCache = new Lru(HISTORY_CACHE_SIZE);
  const detailCache = new Lru(DETAIL_CACHE_SIZE);
  const detailMiss = new Lru(DETAIL_CACHE_SIZE);
  const nwStockCache = new Lru(NW_STOCK_CACHE_SIZE);
  const nwProducts = new Lru(NW_PRODUCT_CACHE_SIZE);
  // Circa products NW does not have (404), asked again after DETAIL_RETRY_MS.
  const nwMiss = new Lru(NW_PRODUCT_CACHE_SIZE);
  // Print run (parent QR, UID, EPC) per scanned code.
  const runCache = new Lru(RUN_CACHE_SIZE);
  // Effective tag configuration per "clientId/productId"; one without a tag type = Circa has none.
  const tagCache = new Lru(TAG_CACHE_SIZE);
  // Circa QR lookups of this session: code -> QrInfo.
  const qrCache = new Lru(QR_CACHE_SIZE);
  // GET /warehouses of this session (null = not asked yet) and when it was fetched.
  let nwWarehouses = null;
  let nwWarehousesAt = 0;
  // The key may not read tag configurations (401 / 403): not asked again until the key changes.
  let tagDenied = false;
  let tagDeniedReason = null;
  // Same for the global list only (a key limited to its chain).
  let tagGlobalDenied = false;
  let tagGlobalDeniedReason = null;
  // Last network / server failure of a tag call (null = none, or Circa answered since).
  let tagDownAt = null;
  // Bumped by clearStockCache: answers to calls started before it are neither cached nor
  // allowed to set the denied / down state (they were asked with the old key or store).
  let generation = 0;
  // Saves per product (tagChanged): a tag answer asked for before a save of its product is not kept.
  const tagEdits = new Map();
  // Tag screen: the key, client and store each loadTagConfig read with, behind a token (its ctx)
  // that holds nothing itself, so the key never leaves this closure.
  const tagContexts = new WeakMap();

  function refusedReason(http, global) {
    return "Khóa API Circa không đọc được cấu hình tem RFID" + (global ? " Global" : "") + " (HTTP " + http + ").";
  }

  /** The list answered: ok, or its own "this product is not in the list" (HTTP 2xx). */
  function answered(reply) {
    return reply.ok || (reply.errorCode === "NOT_FOUND" && reply.http >= 200 && reply.http < 300);
  }

  /**
   * Circa's tag configuration that applies to this chain: its own, else the global one.
   * {cfg, reason}: cfg has no tag type only when every scope that had to be consulted answered
   * (Circa has none); cfg is null when Circa could not be asked (no key, refused, failing, or the
   * Global list unreadable while the chain has no tag type), and reason then says why. On a
   * failure an older answer for the product, if any, is returned instead of null; a failure is
   * never cached as an answer.
   */
  async function effectiveTagConfig(productId, force) {
    if (!settings.hasCircaKey()) return { cfg: null, reason: NO_CIRCA_KEY };
    const auth = settings.circaAuth();
    const key = settings.circaClientId() + "/" + productId;
    const t = now();
    const cached = tagCache.get(key);
    const edits = tagEdits.get(String(productId)) || 0;
    if (!force) {
      if (cached !== null && t - cached.fetchedAt < TAG_TTL_MS) return { cfg: cached, reason: null };
      // Repeating a refused call cannot help.
      if (tagDenied) return { cfg: cached, reason: tagDeniedReason };
      // Circa failed a moment ago: an older answer beats waiting for another failure. Without
      // one there is nothing to show, so Circa is asked anyway.
      if (cached !== null && tagDownAt !== null && t - tagDownAt < TAG_DOWN_MS) return { cfg: cached, reason: null };
    }
    const gen = generation;
    const askGlobal = force || !tagGlobalDenied;
    // Both scopes at once; the Java order (Global only when the chain has no tag type) is applied below.
    const [c, g] = await Promise.all([
      circa.tagConfig(auth, productId, false, true, d),
      askGlobal ? circa.tagConfig(auth, productId, true, true, d) : Promise.resolve(null),
    ]);
    const current = gen === generation;
    const keep = current && edits === (tagEdits.get(String(productId)) || 0);
    // The older answer, unless the product was saved (or the cache cleared) meanwhile: it may be
    // exactly what the save replaced.
    const older = keep ? cached : null;
    const failed = (reply, reason) => {
      if (current && (reply.networkError || reply.http >= 500)) tagDownAt = t;
      return { cfg: older, reason: reason };
    };

    if (!answered(c)) {
      const refused = c.http === 401 || c.http === 403;
      const reason = refused ? refusedReason(c.http, false) : c.message;
      if (current && refused) {
        tagDenied = true;
        tagDeniedReason = reason;
      }
      return failed(c, reason);
    }
    if (current) {
      tagDenied = false;
      tagDeniedReason = null;
      tagDownAt = null;
    }
    const client = c.ok ? c.value : null;
    if (client !== null && circa.hasTag(client)) {
      if (keep) tagCache.set(key, client);
      return { cfg: client, reason: null };
    }

    // The chain has no tag type: only the Global list can say whether the product has one.
    if (g === null) return { cfg: older, reason: tagGlobalDeniedReason };
    if (!answered(g)) {
      const refused = g.http === 401 || g.http === 403;
      const reason = refused ? refusedReason(g.http, true) : g.message;
      if (current && refused) {
        tagGlobalDenied = true;
        tagGlobalDeniedReason = reason;
      }
      return failed(g, reason);
    }
    if (current) {
      tagGlobalDenied = false;
      tagGlobalDeniedReason = null;
    }
    let eff = circa.effective(client, g.ok ? g.value : null);
    if (eff === null) {
      // Both lists answered and neither has a tag type (or Circa does not know the product).
      eff = circa.TagConfig();
      eff.productId = productId;
      eff.fetchedAt = t;
    }
    if (keep) tagCache.set(key, eff);
    return { cfg: eff, reason: null };
  }

  function missingSetupMessage() {
    if (!settings.hasCircaKey()) {
      return "Mã QR chưa có trong cache và chưa có khóa API Circa. Quét QR cài đặt hoặc " + SETUP_HINT
        + ", hoặc bấm TÌM ID để nhập product ID.";
    }
    if (!settings.hasStore()) {
      return "Chưa chọn kho Circa. Bấm dòng \"Kho\" ở đầu màn hình để chọn, hoặc bấm TÌM ID để nhập product ID.";
    }
    return "Không tra được mã QR." + FIND_ID_HINT;
  }

  function fail(r, start, error) {
    r.status = ERROR;
    r.error = error;
    r.elapsedMs = now() - start;
    return r;
  }

  /**
   * A settings QR, or a setup link scanned as a code: applied like the APK applies a settings
   * QR. The result never carries any part of the payload (it holds keys): `input` is a fixed
   * label and only the fixed messages of settings.js (ConfigError) are shown.
   */
  function applySetup(r, start, p, label) {
    const link = label === LINK_INPUT;
    let text = p.code;
    if (link) {
      try {
        text = readSetupFragment(p.text);
      } catch (e) {
        text = null;
      }
      if (text === null) return fail(r, start, BAD_LINK_MESSAGE);
    }
    try {
      const n = settings.applyConfig(text);
      // A new key or store: answers fetched with the old ones must not be reused.
      clearStockCache();
      r.status = CONFIG;
      r.source = (link ? "Link cài đặt" : "QR cài đặt") + ": đã áp dụng " + n + " mục";
    } catch (e) {
      const shown = e && e.name === "ConfigError" && typeof e.message === "string" ? e.message : null;
      if (link) fail(r, start, shown !== null ? "Link cài đặt không hợp lệ: " + shown : BAD_LINK_MESSAGE);
      else fail(r, start, "QR cài đặt không hợp lệ" + (shown !== null ? ": " + shown : ""));
    }
    r.elapsedMs = now() - start;
    return r;
  }

  async function resolveUnsafe(raw, start) {
    const r = LookupResult(start);
    const p = QrParser.parse(raw);
    const setup = setupLabel(p);
    r.input = setup !== null ? setup : p.text;
    r.storeLabel = settings.storeLabel();

    // Before the empty check: "#k=..." alone has no code part.
    if (setup !== null) return applySetup(r, start, p, setup);
    if (p.kind === QrParser.EMPTY) return fail(r, start, "Mã quét rỗng");

    let qr = null;
    let pid;
    if (p.kind === QrParser.PRODUCT_ID) {
      pid = p.productId;
      r.source = "Product ID";
      r.byProductId = true;
    } else {
      r.code = p.code;
      if (p.thuocsi) {
        // Minted once: the label is its own parent, no lookup needed.
        r.parentQr = p.code;
        r.parentSelf = true;
      }
      const hit = qrCache.get(p.code);
      if (hit !== null) {
        qr = hit;
        r.source = "Circa · mã đã quét trong phiên";
      } else {
        let circaError = null;
        if (settings.canCallCirca()) {
          // Set before the call so a failure is labelled with the step that failed.
          r.source = "Circa";
          const gen = generation;
          const q = await circa.qr(settings.circaAuth(), p.code, d);
          if (q.ok) {
            qr = q.value;
            if (gen === generation) qrCache.set(p.code, q.value);
            r.source = "Circa · đã lưu cache";
          } else {
            circaError = q.message;
          }
        }
        if (qr === null) {
          return fail(r, start, circaError !== null ? endSentence(circaError) + FIND_ID_HINT : missingSetupMessage());
        }
      }
      pid = qr.productId;
      r.sku = qr.sku;
      r.lot = qr.lot;
      r.expiry = qr.expiry;
      r.qrUnit = qr.unit;
      r.images = (qr.images || []).slice();
    }

    r.productId = pid;
    r.productName = qr !== null ? qr.productName : null;
    if (noTag !== null) {
      // The first download started with the page; a later scan only finds it already settled.
      await noTag.ready();
      noTag.refreshIfDue();
      if (noTag.contains(pid)) {
        applyNoTag(r, noTag.sourceLabel());
        r.elapsedMs = now() - start;
        return r;
      }
    }
    const t = await effectiveTagConfig(pid, false);
    if (!applyTag(r, t.cfg, settings.circaClientId())) {
      if (t.cfg !== null) {
        setUnconfigured(r);
      } else {
        // Never guess a tag type: the operator scans again.
        r.status = TAG_UNKNOWN;
        r.warning = TAG_UNKNOWN_WARNING + (t.reason ? " " + t.reason : "");
      }
    }
    // Without the list a product that takes no label would be shown with Circa's tag type.
    if (noTag !== null && !noTag.loaded()) {
      r.warning = (r.warning != null ? r.warning + " " : "") + NO_TAG_LIST_MISSING;
    }
    r.elapsedMs = now() - start;
    return r;
  }

  async function resolve(raw) {
    const start = now();
    try {
      return await resolveUnsafe(raw, start);
    } catch (e) {
      const r = LookupResult(start);
      r.status = ERROR;
      let setup;
      try {
        setup = setupLabel(QrParser.parse(raw));
      } catch (x) {
        setup = LINK_INPUT; // cannot tell: keep the text off the result
      }
      // A setup code holds keys: neither its text nor an error message that may repeat it.
      r.input = setup !== null ? setup : raw == null ? null : String(raw);
      r.error = "Lỗi xử lý: " + (setup !== null ? (e && e.name) || "Error" : e);
      return r;
    }
  }

  // ---------------------------------------------------------------- stock + details

  /**
   * Stock in the current store (cached STOCK_TTL_MS, unless `force`) and product details (cached
   * for the session). A forced refresh also re-reads the tag configuration (x.tag).
   */
  async function fetchExtraUnsafe(productId, force) {
    const x = { stock: null, detail: null, error: null, tag: null };
    if (!settings.hasCircaKey()) {
      x.error = NO_CIRCA_KEY;
      return x;
    }
    // LÀM MỚI also re-reads the tag configuration (it does not depend on the store).
    if (force) x.tag = (await effectiveTagConfig(productId, true)).cfg;
    if (!settings.hasStore()) {
      x.error = "Chưa chọn kho";
      return x;
    }
    const auth = settings.circaAuth();
    const gen = generation;
    // Stock first: it is what the operator is waiting for.
    const key = auth.storeId + "/" + productId;
    const cached = stockCache.get(key);
    let networkDown = false;
    if (!force && cached !== null && now() - cached.fetchedAt < STOCK_TTL_MS) {
      x.stock = cached;
    } else {
      const s = await circa.stock(auth, productId, d);
      if (s.ok) {
        x.stock = s.value;
        if (gen === generation) stockCache.set(key, s.value);
      } else {
        x.error = s.message;
        networkDown = s.networkError;
      }
    }
    x.detail = detailCache.get(productId);
    const missedAt = detailMiss.get(productId);
    const recentlyMissing = missedAt !== null && now() - missedAt < DETAIL_RETRY_MS;
    if (x.detail === null && !networkDown && !recentlyMissing) {
      const det = await circa.detail(auth, productId, d);
      // Details are a nice-to-have; a failure here must not hide the stock.
      if (det.ok) {
        x.detail = det.value;
        detailCache.set(productId, det.value);
        detailMiss.delete(productId);
      } else if (!det.networkError) {
        // e.g. 404 for a product Circa does not have: do not ask again on every scan.
        detailMiss.set(productId, now());
      }
    }
    return x;
  }

  async function fetchExtra(productId, force) {
    try {
      return await fetchExtraUnsafe(productId, force);
    } catch (e) {
      return { stock: null, detail: null, error: "Lỗi khi lấy tồn kho: " + e, tag: null };
    }
  }

  /**
   * Finds the NW warehouse named like the current Circa store and saves it for that store. One
   * call per session for the list; a store with no match is looked for again after
   * DETAIL_RETRY_MS (or at once when `force`). Returns null, or the message of a failed call.
   */
  async function findNwWarehouse(header, force, t) {
    const storeId = settings.storeId();
    const storeName = settings.storeName();
    if (storeId === "" || storeName === "") return null;
    const list = nwWarehouses;
    let w = nextwaves.matchByName(list, storeName);
    if (w === null && (list === null || force || t - nwWarehousesAt >= DETAIL_RETRY_MS)) {
      const gen = generation;
      const r = await nextwaves.warehouses(header, d);
      if (!r.ok) return r.message;
      if (gen === generation) {
        nwWarehouses = r.value;
        nwWarehousesAt = t;
      }
      w = nextwaves.matchByName(r.value, storeName);
    }
    // The store may have been switched while the list was loading: save for the one asked about.
    if (w !== null) settings.saveNwWarehouseFound(storeId, w.id, w.name);
    return null;
  }

  /**
   * Number of RFID tags (EPCs) of the product in the NW warehouse matching the current store
   * (cached STOCK_TTL_MS per warehouse + product, unless `force`).
   */
  async function fetchNwUnsafe(productId, force) {
    const x = { stock: null, error: null, setup: false };
    if (!settings.hasNwKey()) {
      x.error = NO_NW_KEY;
      x.setup = true;
      return x;
    }
    const t = now();
    const header = settings.nwAuthorizationHeader();
    if (settings.nwWarehouseMatched() === "") {
      // Not in the built-in list: look the store up by name on NW (kept for this store).
      const failed = await findNwWarehouse(header, force, t);
      if (failed !== null && settings.nwWarehouseId() === "") {
        x.error = failed;
        return x;
      }
    }
    const wh = settings.nwWarehouseId();
    if (wh === "") {
      const store = settings.storeName();
      x.error = store === "" ? "chưa chọn kho" : "không tìm thấy kho Nextwaves trùng tên " + store;
      x.setup = true;
      return x;
    }
    const whName = settings.nwWarehouseLabel();
    const gen = generation;
    const key = wh + "/" + productId;
    const cached = nwStockCache.get(key);
    if (!force && cached !== null && t - cached.fetchedAt < STOCK_TTL_MS) {
      x.stock = cached;
      return x;
    }
    let p = nwProducts.get(productId);
    if (p === null) {
      const missedAt = nwMiss.get(productId);
      if (force || missedAt === null || t - missedAt >= DETAIL_RETRY_MS) {
        const pr = await nextwaves.product(header, productId, d);
        if (!pr.ok) {
          x.error = pr.message;
          return x;
        }
        p = pr.value;
        if (gen === generation) {
          if (p !== null) {
            nwProducts.set(productId, p);
            nwMiss.delete(productId);
          } else {
            nwMiss.set(productId, t);
          }
        }
      }
      if (p === null) {
        const none = nextwaves.EpcStock();
        none.warehouseId = wh;
        none.warehouseName = whName;
        none.consistent = true;
        none.fetchedAt = t;
        x.stock = none;
        return x;
      }
    }
    const sr = await nextwaves.epcStock(header, p, wh, d);
    if (!sr.ok) {
      x.error = sr.message;
      return x;
    }
    sr.value.warehouseName = whName;
    if (gen === generation) nwStockCache.set(key, sr.value);
    x.stock = sr.value;
    return x;
  }

  async function fetchNw(productId, force) {
    try {
      return await fetchNwUnsafe(productId, force);
    } catch (e) {
      return { stock: null, error: "Lỗi khi đếm thẻ Nextwaves: " + e, setup: false };
    }
  }

  /**
   * Parent QR of a scanned label, from its print run on Nextwaves (one call, no warehouse). A run
   * does not change, so it is kept for the session; a code NW does not know yet, or a label not
   * yet bound to an EPC, is asked again after DETAIL_RETRY_MS.
   */
  async function fetchParentUnsafe(code, force) {
    const x = { run: null, error: null, setup: false };
    if (!settings.hasNwKey()) {
      x.error = NO_NW_KEY;
      x.setup = true;
      return x;
    }
    const t = now();
    const cached = runCache.get(code);
    if (cached !== null && !force) {
      const settled = cached.found && (cached.epc != null || cached.unitUid == null);
      if (settled || t - cached.fetchedAt < DETAIL_RETRY_MS) {
        x.run = cached;
        return x;
      }
    }
    const gen = generation;
    const r = await nextwaves.labelRun(settings.nwAuthorizationHeader(), code, d);
    if (!r.ok) {
      x.error = r.message;
      // A failed refresh keeps what was known.
      x.run = cached;
      return x;
    }
    if (gen === generation) runCache.set(code, r.value);
    x.run = r.value;
    return x;
  }

  async function fetchParent(code, force) {
    try {
      return await fetchParentUnsafe(code, force);
    } catch (e) {
      return { run: null, error: "lỗi khi tra Nextwaves: " + e, setup: false };
    }
  }

  /**
   * Stock movements of the product in the current store (cached STOCK_TTL_MS, unless `force`).
   * Needs the current stock too: it names the sellers to ask for and is the closing balance the
   * opening one is worked back from.
   */
  async function fetchHistoryUnsafe(productId, force) {
    const x = { history: null, error: null };
    if (!settings.hasCircaKey()) {
      x.error = NO_CIRCA_KEY;
      return x;
    }
    if (!settings.hasStore()) {
      x.error = "Chưa chọn kho";
      return x;
    }
    const auth = settings.circaAuth();
    const gen = generation;
    const key = auth.storeId + "/" + productId;
    const t = now();
    const cached = historyCache.get(key);
    if (!force && cached !== null && t - cached.fetchedAt < STOCK_TTL_MS) {
      x.history = cached;
      return x;
    }
    let stock = stockCache.get(key);
    if (force || stock === null || t - stock.fetchedAt >= STOCK_TTL_MS) {
      const s = await circa.stock(auth, productId, d);
      if (!s.ok) {
        x.error = s.message;
        return x;
      }
      stock = s.value;
      if (gen === generation) stockCache.set(key, stock);
    }
    const all = circa.History();
    for (const seller of circa.sellers(stock)) {
      const h = await circa.history(auth, productId, seller, d);
      if (!h.ok) {
        // The stock call just worked with this key, so 401/403 here is about this endpoint
        // (the web POS calls it with a login session), not a wrong or expired key.
        x.error = h.http === 401 || h.http === 403
          ? "Khóa API Circa không xem được lịch sử tồn kho (HTTP " + h.http + "). "
            + "Tồn kho vẫn xem được; cần Circa cấp quyền lịch sử cho khóa này."
          : h.message;
        return x;
      }
      for (const m of h.value.moves) all.moves.push(m);
    }
    all.onHandNow = stock.onHand;
    all.baseUnit = stock.baseUnit;
    all.fetchedAt = now();
    all.storeId = auth.storeId;
    all.storeName = auth.storeName;
    if (gen === generation) historyCache.set(key, all);
    x.history = all;
    return x;
  }

  async function fetchHistory(productId, force) {
    try {
      return await fetchHistoryUnsafe(productId, force);
    } catch (e) {
      return { history: null, error: "Lỗi khi lấy lịch sử tồn kho: " + e };
    }
  }

  /** The Circa stores the key can see (the Reply of circa.stores). */
  async function fetchStores() {
    if (!settings.hasCircaKey()) {
      const r = circa.Reply();
      r.errorCode = "NO_KEY";
      r.message = NO_CIRCA_KEY;
      return r;
    }
    try {
      return await circa.stores(settings.circaAuth(), d);
    } catch (e) {
      const r = circa.Reply();
      r.errorCode = "BAD_REQUEST";
      r.message = "Không gọi được Circa: " + e;
      return r;
    }
  }

  /** Drops cached answers, e.g. after switching store or key (details are kept). */
  function clearStockCache() {
    generation++;
    historyCache.clear();
    stockCache.clear();
    nwStockCache.clear();
    nwProducts.clear();
    nwMiss.clear();
    runCache.clear();
    nwWarehouses = null;
    nwWarehousesAt = 0;
    tagCache.clear();
    qrCache.clear();
    tagDenied = false;
    tagDeniedReason = null;
    tagGlobalDenied = false;
    tagGlobalDeniedReason = null;
    tagDownAt = null;
  }

  // ---------------------------------------------------------------- tag screen (TagConfigActivity)

  /** A failed reply for a call refused before anything was sent. */
  function refusedReply(code, message) {
    const r = circa.Reply();
    r.errorCode = code;
    r.message = message;
    return r;
  }

  function noKeyReply() {
    return refusedReply("NO_KEY", NO_CIRCA_KEY);
  }

  /** A token for the key, client and store of `auth`; the values stay in tagContexts. */
  function newTagContext(auth) {
    const ctx = Object.freeze({});
    tagContexts.set(ctx, { header: auth.header, clientId: auth.clientId, storeId: auth.storeId });
    return ctx;
  }

  /** Whether `auth` has the key, client and store `ctx` was made for (false for anything else). */
  function sameContext(ctx, auth) {
    const was = ctx !== null && typeof ctx === "object" ? tagContexts.get(ctx) : undefined;
    return was !== undefined && auth.header !== "" && was.header === auth.header
      && was.clientId === auth.clientId && was.storeId === auth.storeId;
  }

  /**
   * True while the key, client and store in the settings are still the ones `ctx` (from
   * loadTagConfig) was read with. The settings are read now, so a change made in another tab
   * counts. Never throws.
   */
  function tagContextCurrent(ctx) {
    try {
      return settings.hasCircaKey() && sameContext(ctx, settings.circaAuth());
    } catch (e) {
      return false;
    }
  }

  function appErrorReply(e) {
    const r = circa.Reply();
    r.errorCode = "BAD_REQUEST";
    r.message = APP_ERROR + e + ".";
    return r;
  }

  /**
   * What the operator typed or scanned on the tag screen (TagConfigActivity.lookup): a product id
   * opens that product; a scanned code is looked up like a scan (session caches included); if
   * that does not identify a product, or the text is a typed name, Circa's product search answers:
   * a typed name with one hit opens it, a code's search always lists its hits.
   */
  async function tagLookupUnsafe(raw) {
    const p = QrParser.parse(raw);
    const setup = setupLabel(p);
    if (setup === null && p.kind === QrParser.EMPTY) return { kind: "none" };
    if (!settings.hasCircaKey()) return { kind: "message", message: NO_CIRCA_KEY, bad: true };
    // Never applied here: the scan screen does that.
    if (setup !== null) return { kind: "message", message: SETUP_ON_TAG_SCREEN, bad: true };
    if (p.kind === QrParser.PRODUCT_ID) return { kind: "product", productId: p.productId, name: null, volumes: null };
    const text = QrParser.clean(raw);
    const auth = settings.circaAuth();
    const fromCode = looksLikeCode(text);
    if (fromCode) {
      let r = null;
      try {
        r = await resolve(raw);
      } catch (e) {
        // fall through to the search by name
      }
      if (r !== null && r.status !== ERROR && r.productId >= 0) {
        return { kind: "product", productId: r.productId, name: r.productName, volumes: null };
      }
    }
    const h = await circa.searchProducts(auth, text, d);
    if (!h.ok) return { kind: "message", message: h.message, bad: true };
    if (h.value.length === 0) return { kind: "message", message: "Không tìm thấy sản phẩm nào cho “" + text + "”.", bad: true };
    // A name search for a scanned code can match another product: the operator picks it.
    if (h.value.length === 1 && !fromCode) {
      const one = h.value[0];
      return { kind: "product", productId: one.productId, name: one.name, volumes: one.volumes };
    }
    return { kind: "hits", text: text, hits: h.value };
  }

  async function tagLookup(raw) {
    try {
      return await tagLookupUnsafe(raw);
    } catch (e) {
      return { kind: "message", message: APP_ERROR + e + ".", bad: true };
    }
  }

  /**
   * The configuration of one product in one scope, always read fresh (TagConfigActivity.load),
   * with its name and pack size when `known` lacks them: from Circa's product details (this
   * session's, else one call), which need a store. name / volumes are null when unknown.
   * ctx: an opaque token of the key, client and store it was read with, for saveTagConfig and
   * tagContextCurrent (it holds no value itself); null without a key or on an unexpected failure.
   */
  async function loadTagConfig(productId, global, known) {
    const knownName = known != null && known.name != null ? known.name : null;
    const knownVolumes = known != null && known.volumes != null ? known.volumes : null;
    let reply;
    let n = null;
    let v = null;
    let ctx = null;
    try {
      if (!settings.hasCircaKey()) {
        reply = noKeyReply();
      } else {
        const auth = settings.circaAuth();
        ctx = newTagContext(auth);
        reply = await circa.tagConfig(auth, productId, Boolean(global), false, d);
        if ((knownName === null || knownVolumes === null) && reply.ok && settings.hasStore()) {
          let det = detailCache.get(productId);
          const missedAt = detailMiss.get(productId);
          if (det === null && (missedAt === null || now() - missedAt >= DETAIL_RETRY_MS)) {
            const dr = await circa.detail(auth, productId, d);
            if (dr.ok) {
              det = dr.value;
              detailCache.set(productId, det);
              detailMiss.delete(productId);
            } else if (!dr.networkError) {
              detailMiss.set(productId, now());
            }
          }
          if (det !== null) {
            if (det.name != null) n = det.name;
            v = det.volumes;
          }
        }
      }
    } catch (e) {
      reply = appErrorReply(e);
      ctx = null;
    }
    return { reply: reply, name: knownName !== null ? knownName : n, volumes: knownVolumes !== null ? knownVolumes : v, ctx: ctx };
  }

  /**
   * Saves tag type + RFID unit of one product in one scope, with the key, client and store its
   * configuration was loaded with (`ctx` from loadTagConfig): if they changed since, nothing is
   * sent (SETTINGS_CHANGED); Global only from Client 1 (GLOBAL_NOT_ALLOWED). Saved, or maybe
   * saved (reply.uncertain), the product's cached configuration is dropped so scans read it again.
   */
  async function saveTagConfig(productId, global, typeTag, unit, ctx) {
    try {
      if (!settings.hasCircaKey()) return noKeyReply();
      // Read once: the check and the PUT use the same values.
      const auth = settings.circaAuth();
      if (!sameContext(ctx, auth)) return refusedReply("SETTINGS_CHANGED", SETTINGS_CHANGED);
      if (global && auth.clientId !== 1) return refusedReply("GLOBAL_NOT_ALLOWED", globalNotAllowed(auth.clientId));
      const r = await circa.saveTagConfig(auth, productId, Boolean(global), typeTag, unit, d);
      if (r.ok || r.uncertain) tagChanged(productId);
      return r;
    } catch (e) {
      return appErrorReply(e);
    }
  }

  /**
   * A configuration of this product was saved: drop its cached effective configuration for every
   * client (a Global save applies to all of them), so the next scan and forced refresh read it.
   */
  function tagChanged(productId) {
    const id = String(productId);
    tagEdits.set(id, (tagEdits.get(id) || 0) + 1);
    for (const k of Array.from(tagCache.map.keys())) {
      if (k.substring(k.indexOf("/") + 1) === id) tagCache.delete(k);
    }
  }

  return {
    resolve, fetchExtra, fetchNw, fetchParent, fetchHistory, fetchStores, clearStockCache,
    tagLookup, loadTagConfig, saveTagConfig, tagContextCurrent, tagChanged,
  };
}
