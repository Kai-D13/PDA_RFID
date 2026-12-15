// Products that get no RFID label at all ("không dán tem"): the shared list in
// web/data/no-rfid.json. Web counterpart of NoTagList.java (parse) and NoTagStore.java (loading).
//
// The file is the one source for both apps: this page reads it from its own site, the APK packs
// it as an asset and reads it again from the published site once a day. A product on the list
// shows KHÔNG DÁN TEM whatever Circa's tag configuration says (resolver.js).
//
// File format (parse() refuses anything else, so a cut-off download or an error page is not
// mistaken for a list):
//   { "rev": 3, "updated": "2026-12-15", "count": 2, "ids": [5984, 10729] }
// rev grows with every change, count must equal the number of ids, ids are product ids without
// repeats. Whole numbers must be written without a fraction or an exponent (the Java reader does
// not take 1.0 for 1).

/** Where the list is published, relative to the page. */
export const DATA_PATH = "data/no-rfid.json";
/** Last good copy, kept so a failed download does not leave the page without a list. */
export const STORAGE_KEY = "rfidtem.notag";
/** A page left open reads the list again this often. */
export const REFRESH_MS = 60 * 60000;
/** After a failed download the next one waits this long. */
export const RETRY_MS = 60000;
export const FETCH_TIMEOUT_MS = 8000;
/** Product ids have at most 10 digits (QrParser). */
export const MAX_ID = 9999999999;
export const MAX_REV = 2147483647;
/** Far above any real list; a bigger answer is not ours. */
export const MAX_CHARS = 2 * 1024 * 1024;

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isWhole(v, min, max) {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
}

/**
 * The list in `text`, or null when it is not a well-formed list file. Never throws.
 * Returns { rev, updated, count, ids: Set<number> }.
 */
export function parse(text) {
  if (typeof text !== "string" || text.length === 0 || text.length > MAX_CHARS) return null;
  let o;
  try {
    o = JSON.parse(text);
  } catch (e) {
    return null;
  }
  if (o === null || typeof o !== "object" || Array.isArray(o)) return null;
  if (!isWhole(o.rev, 1, MAX_REV)) return null;
  if (typeof o.updated !== "string" || !DATE.test(o.updated)) return null;
  if (!Array.isArray(o.ids) || !isWhole(o.count, 0, MAX_REV) || o.count !== o.ids.length) return null;
  const ids = new Set();
  for (const id of o.ids) {
    if (!isWhole(id, 1, MAX_ID) || ids.has(id)) return null;
    ids.add(id);
  }
  return { rev: o.rev, updated: o.updated, count: o.count, ids };
}

/** "2026-12-15" -> "15/12/2026". */
export function updatedLabel(list) {
  const m = DATE.exec(list.updated);
  return m[3] + "/" + m[2] + "/" + m[1];
}

/** Text of the "Nguồn cấu hình tem" row of a product on the list (same words as the APK). */
export function sourceLabel(list) {
  return "Danh sách không dán tem · cập nhật " + updatedLabel(list);
}

/** "55 SP · cập nhật 15/12/2026" for the settings sheet; null list = never loaded. */
export function infoLabel(list) {
  return list === null ? "chưa tải được" : list.count + " SP · cập nhật " + updatedLabel(list);
}

/** The text of a list file: what tools/no_rfid_update.mjs writes. `ids` is any iterable of numbers. */
export function format(rev, updated, ids) {
  const sorted = Array.from(new Set(ids)).sort((a, b) => a - b);
  return JSON.stringify({ rev, updated, count: sorted.length, ids: sorted }, null, 2) + "\n";
}

/**
 * The list as the page uses it. deps: { fetch, storage (localStorage or null), now, url,
 * setTimeout, clearTimeout }. Nothing here rejects: a download that fails keeps the list the
 * page already has (the stored copy at first).
 */
export function createNoTag(deps = {}) {
  const now = typeof deps.now === "function" ? deps.now : Date.now;
  // Called through globalThis: a detached window.fetch throws "Illegal invocation".
  const doFetch = typeof deps.fetch === "function" ? deps.fetch : (url, init) => globalThis.fetch(url, init);
  const setT = typeof deps.setTimeout === "function" ? deps.setTimeout : (fn, ms) => setTimeout(fn, ms);
  const clearT = typeof deps.clearTimeout === "function" ? deps.clearTimeout : (h) => clearTimeout(h);
  const storage = deps.storage || null;
  const url = deps.url || DATA_PATH;

  let list = null;
  let okAt = null; // last download that gave a list
  let tryAt = null; // last download started
  let inflight = null;
  let first = null;

  try {
    const stored = storage ? storage.getItem(STORAGE_KEY) : null;
    if (typeof stored === "string") list = parse(stored);
  } catch (e) { /* storage may be blocked: the download below is enough */ }

  async function fetchText() {
    const ctl = typeof AbortController === "function" ? new AbortController() : null;
    let timer = null;
    // Raced against fetch and the body read, so the budget holds even if fetch ignores the signal.
    const deadline = new Promise((resolve, reject) => {
      timer = setT(() => {
        if (ctl) ctl.abort();
        reject(new Error("timeout"));
      }, FETCH_TIMEOUT_MS);
    });
    deadline.catch(() => {});
    try {
      const init = { cache: "no-store" };
      if (ctl) init.signal = ctl.signal;
      const res = await Promise.race([doFetch(url, init), deadline]);
      if (!res || !res.ok) throw new Error("http");
      return await Promise.race([res.text(), deadline]);
    } finally {
      if (timer !== null) clearT(timer);
    }
  }

  /** Downloads the list now. Resolves true when a well-formed list arrived. */
  function refresh() {
    if (inflight !== null) return inflight;
    tryAt = now();
    inflight = (async () => {
      try {
        const text = await fetchText();
        const parsed = parse(text);
        if (parsed === null) return false;
        // What the site serves is the truth, also when its rev went back. The PDA differs: it keeps
        // the copy packed in its APK when that has the higher rev (NoTagList.pick), so a change is
        // undone with tools/no_rfid_update.mjs (rev goes up), never by reverting the file.
        list = parsed;
        okAt = now();
        try {
          if (storage) storage.setItem(STORAGE_KEY, text);
        } catch (e) { /* not kept for the next visit, that is all */ }
        return true;
      } catch (e) {
        return false;
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  return {
    /** Resolves once the first download of this page ended, whatever its outcome. */
    ready() {
      if (first === null) first = refresh().then(() => undefined);
      return first;
    },
    refresh,
    /** Starts a download when the list is REFRESH_MS old, or RETRY_MS after a failed one. */
    refreshIfDue() {
      if (inflight !== null) return;
      const t = now();
      if (okAt !== null && t - okAt < REFRESH_MS && okAt <= t) return;
      if (tryAt !== null && t - tryAt < RETRY_MS && tryAt <= t) return;
      refresh();
    },
    /** A list is known (downloaded now, or kept from an earlier visit). */
    loaded() {
      return list !== null;
    },
    contains(productId) {
      return list !== null && list.ids.has(Number(productId));
    },
    /** { rev, updated, count } or null. */
    info() {
      return list === null ? null : { rev: list.rev, updated: list.updated, count: list.count };
    },
    sourceLabel() {
      return list === null ? "Danh sách không dán tem" : sourceLabel(list);
    },
    infoLabel() {
      return infoLabel(list);
    },
  };
}
