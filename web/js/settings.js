// What the web app keeps on the phone: port of the parts of Settings.java it uses (Circa key and
// store, Nextwaves key and warehouse), small UI preferences, and the setup link that brings the
// keys to a phone (#k=<base64url of the JSON of a settings QR>).
//
// There is no key built into the page (the repo and the page are public): keys only arrive
// through applyConfig, from a setup link or a scanned settings QR.
//
// Storage is localStorage (or what the caller passes). When it is missing or throws (private
// browsing, storage disabled, quota), the settings carry on in memory for this page load and
// persistent() says so. Browser APIs only: atob, btoa, TextEncoder, TextDecoder.

import { Auth, headerSafe } from "./circa.js";
import { isUuid, shortName, warehouseFor, warehouseLabel } from "./nextwaves.js";

/** Every key this app stores starts with this, so clear() removes only its own. */
export const STORAGE_PREFIX = "rfidtem.";

const K_CIRCA_KEY = STORAGE_PREFIX + "circa_key";
const K_STORE_ID = STORAGE_PREFIX + "store_id";
const K_STORE_CODE = STORAGE_PREFIX + "store_code";
const K_STORE_NAME = STORAGE_PREFIX + "store_name";
const K_CLIENT_ID = STORAGE_PREFIX + "circa_client_id";
const K_NW_KEY = STORAGE_PREFIX + "nw_key";
const K_NW_WAREHOUSE = STORAGE_PREFIX + "nw_warehouse_id";
/** "storeId\nwarehouseId\nwarehouseName": the NW warehouse found by name for one Circa store. */
const K_NW_FOUND = STORAGE_PREFIX + "nw_warehouse_found";
/** UI preferences, one JSON object: {name: string | number | boolean}. */
const K_PREFS = STORAGE_PREFIX + "prefs";

const ALL_KEYS = [K_CIRCA_KEY, K_STORE_ID, K_STORE_CODE, K_STORE_NAME, K_CLIENT_ID, K_NW_KEY,
  K_NW_WAREHOUSE, K_NW_FOUND, K_PREFS];

const BAD_JSON = "nội dung không phải JSON hợp lệ";
const BAD_LINK = "Link cài đặt không hợp lệ";

/**
 * An error whose message is meant for the user: a fixed Vietnamese text that never repeats the
 * input (which may hold a key). Callers may show the message of an error with this name only.
 */
function configError(message) {
  const e = new Error(message);
  e.name = "ConfigError";
  return e;
}

// ------------------------------------------------------------------ storage with an in-memory fallback

function defaultStorage() {
  try {
    // Safari (all cookies blocked) and some in-app browsers throw on this access.
    return globalThis.localStorage;
  } catch (e) {
    return null;
  }
}

/** The storage when it looks usable; null when it does not or when merely looking throws. */
function usable(storage) {
  try {
    return storage != null && typeof storage.getItem === "function" && typeof storage.setItem === "function"
      && typeof storage.removeItem === "function" ? storage : null;
  } catch (e) {
    return null;
  }
}

/**
 * Reads go to the storage and are remembered; writes go to both. The first failing call drops
 * the storage (after copying what can still be read) and the map carries on alone.
 */
function makeStore(storage) {
  const mem = new Map();
  let backend = usable(storage);

  function fallBack() {
    const old = backend;
    backend = null;
    for (const k of ALL_KEYS) {
      if (mem.has(k)) continue;
      try {
        const v = old.getItem(k);
        if (v != null) mem.set(k, String(v));
      } catch (e) {
        // unreadable: lost for this page load
      }
    }
  }

  if (backend !== null) {
    try {
      const probe = STORAGE_PREFIX + "probe";
      backend.setItem(probe, "1");
      backend.removeItem(probe);
    } catch (e) {
      backend = null;
    }
  }

  return {
    persistent() {
      return backend !== null;
    },
    get(k) {
      if (backend !== null) {
        try {
          const v = backend.getItem(k);
          if (v == null) mem.delete(k);
          else mem.set(k, String(v));
        } catch (e) {
          fallBack();
        }
      }
      return mem.has(k) ? mem.get(k) : null;
    },
    /** Writes several keys; a null value removes the key. */
    setAll(entries) {
      if (backend !== null) {
        try {
          for (const [k, v] of entries) {
            if (v == null) backend.removeItem(k);
            else backend.setItem(k, v);
          }
        } catch (e) {
          fallBack();
        }
      }
      for (const [k, v] of entries) {
        if (v == null) mem.delete(k);
        else mem.set(k, v);
      }
    },
    clear() {
      if (backend !== null) {
        try {
          const own = ALL_KEYS.slice();
          // Keys of other versions of this app, when the storage can list its keys.
          if (typeof backend.key === "function" && typeof backend.length === "number") {
            for (let i = 0; i < backend.length; i++) {
              const k = backend.key(i);
              if (typeof k === "string" && k.startsWith(STORAGE_PREFIX) && !own.includes(k)) own.push(k);
            }
          }
          for (const k of own) backend.removeItem(k);
        } catch (e) {
          backend = null;
        }
      }
      mem.clear();
    },
  };
}

// ------------------------------------------------------------------ settings

/** Java String.trim(): strips chars <= U+0020 only. */
function jtrim(s) {
  return s.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, "");
}

/**
 * Settings.keyHint: the id part of a key, up to the separator (never the secret after it), at
 * most 16 chars; a key without one shows a third of it, at most 8 chars.
 */
function keyHint(key, sep) {
  if (key == null || key === "") return "";
  const at = key.indexOf(sep);
  const n = at > 0 ? Math.min(at, 16) : Math.min(Math.floor(key.length / 3), 8);
  return key.substring(0, n) + "…";
}

/** Settings.jsonStr: a field of a settings QR; JSON null or missing -> "". */
function jsonStr(o, key) {
  if (!Object.prototype.hasOwnProperty.call(o, key)) return "";
  const v = o[key];
  if (v === null || v === undefined) return "";
  return jtrim(typeof v === "object" ? JSON.stringify(v) : String(v));
}

/** org.json optLong(key, fallback): numbers truncated, numeric strings parsed, anything else the fallback. */
function optLong(o, key, fallback) {
  const v = o[key];
  let d = NaN;
  if (typeof v === "number") d = v;
  else if (typeof v === "string" && jtrim(v) !== "") d = Number(jtrim(v));
  return Number.isFinite(d) ? Math.trunc(d) : fallback;
}

function has(o, key) {
  return Object.prototype.hasOwnProperty.call(o, key);
}

/** Parses the JSON of a settings QR / setup link; null when it is not a JSON object. */
function parseObject(text) {
  let o;
  try {
    o = JSON.parse(String(text));
  } catch (e) {
    return null;
  }
  return o !== null && typeof o === "object" && !Array.isArray(o) ? o : null;
}

export function createSettings(storage) {
  const store = makeStore(storage === undefined ? defaultStorage() : storage);
  const str = (k) => {
    const v = store.get(k);
    return v == null ? "" : v;
  };

  function circaKey() {
    return headerSafe(str(K_CIRCA_KEY));
  }
  function nwKey() {
    return headerSafe(str(K_NW_KEY));
  }
  function storeId() {
    return headerSafe(str(K_STORE_ID));
  }
  function storeCode() {
    return jtrim(str(K_STORE_CODE));
  }
  function storeName() {
    return jtrim(str(K_STORE_NAME));
  }
  function circaClientId() {
    const n = Number(str(K_CLIENT_ID));
    return Number.isSafeInteger(n) && n > 0 ? n : 1;
  }
  function hasCircaKey() {
    return circaKey() !== "";
  }
  function hasStore() {
    return storeId() !== "";
  }
  function nwWarehouseOverride() {
    return headerSafe(str(K_NW_WAREHOUSE));
  }

  /** [id, name] of the NW warehouse found by name for the current store, or ["", ""]. */
  function nwWarehouseFound() {
    const p = str(K_NW_FOUND).split("\n");
    const id = storeId();
    if (p.length === 3 && id !== "" && p[0] === id && isUuid(p[1])) return [p[1].toLowerCase(), p[2]];
    return ["", ""];
  }

  /** nwWarehouseId without the typed UUID: what the app matched by itself. */
  function nwWarehouseMatched() {
    const id = warehouseFor(storeCode(), storeName());
    return id !== "" ? id : nwWarehouseFound()[0];
  }

  /**
   * NW warehouse for the chosen Circa store, "" if none: the built-in list by POS code, then by
   * store name, then the one found on NW for this store, and only then the typed UUID (last, so
   * a UUID meant for one store is not used for every store chosen afterwards).
   */
  function nwWarehouseId() {
    const id = nwWarehouseMatched();
    return id !== "" ? id : nwWarehouseOverride().toLowerCase();
  }

  function readPrefs() {
    const o = parseObject(str(K_PREFS));
    return o === null ? {} : o;
  }

  return {
    persistent: () => store.persistent(),

    circaKey,
    hasCircaKey,
    circaKeyHint: () => keyHint(circaKey(), "."),
    nwKey,
    hasNwKey: () => nwKey() !== "",
    // Nextwaves keys are "nwc_pk_...:nwc_sk_...": the public id ends at the colon.
    nwKeyHint: () => keyHint(nwKey(), ":"),

    /** NW Authorization header; a bare key gets the "Bearer " scheme. */
    nwAuthorizationHeader() {
      const k = nwKey();
      if (k === "") return k;
      if (k.indexOf(" ") > 0) return k;
      return "Bearer " + k;
    },

    storeId,
    storeCode,
    storeName,

    /** "POS0084 · CIRCA KHO BẮC NINH", or "" when no store is chosen. */
    storeLabel() {
      const name = storeName() === "" ? storeId() : storeName();
      if (name === "") return "";
      return storeCode() === "" ? name : storeCode() + " · " + name;
    },

    hasStore,
    /** Circa lookups (QR, stock, product detail) need a key and a chosen store. */
    canCallCirca: () => hasCircaKey() && hasStore(),
    circaClientId,

    /** CircaClient.Auth.of(settings): what every circa.js call takes. */
    circaAuth: () => Auth.of({ key: circaKey(), storeId: storeId(), clientId: circaClientId(), storeName: storeName() }),

    saveStore(id, code, name, clientId) {
      const c = Number(clientId);
      store.setAll([
        [K_STORE_ID, id == null ? "" : String(id)],
        [K_STORE_CODE, code == null ? "" : String(code)],
        [K_STORE_NAME, name == null ? "" : String(name)],
        [K_CLIENT_ID, String(Number.isFinite(c) && c > 0 ? Math.trunc(c) : 1)],
      ]);
    },

    nwWarehouseOverride,
    nwWarehouseMatched,
    nwWarehouseId,

    /** "TAM VIET", or the start of the UUID when the name is not known. */
    nwWarehouseLabel() {
      const id = nwWarehouseId();
      const found = nwWarehouseFound();
      if (id !== "" && id === found[0] && found[1] !== "") return shortName(found[1]);
      return warehouseLabel(id);
    },

    /** Remembers the NW warehouse matched by name for one Circa store (see resolver fetchNw). */
    saveNwWarehouseFound(forStoreId, warehouseId, warehouseName) {
      const name = warehouseName == null ? "" : jtrim(String(warehouseName).replace(/\n/g, " "));
      store.setAll([[K_NW_FOUND, forStoreId + "\n" + warehouseId + "\n" + name]]);
    },

    /**
     * Applies the JSON of a settings QR (the text after "RFIDCFG:") or of a setup link. Fields:
     * circaKey, nwKey, nwWarehouseId, and storeId with storeCode, storeName, clientId. The fields
     * only the APK uses (baseUrl, token, customerId, online, batchInference, scanAction,
     * scanExtra) are ignored. Returns how many settings were applied (the store counts once).
     * Throws an Error with a Vietnamese message on bad input; then nothing is saved.
     */
    applyConfig(jsonText) {
      const o = parseObject(jsonText);
      if (o === null) throw configError(BAD_JSON);
      const writes = [];
      let n = 0;
      // The Circa and NW addresses are fixed in the app: a QR only changes keys and places.
      if (has(o, "circaKey")) {
        writes.push([K_CIRCA_KEY, headerSafe(jsonStr(o, "circaKey"))]);
        n++;
      }
      if (has(o, "nwKey")) {
        writes.push([K_NW_KEY, headerSafe(jsonStr(o, "nwKey"))]);
        n++;
      }
      if (has(o, "nwWarehouseId")) {
        const wh = headerSafe(jsonStr(o, "nwWarehouseId"));
        if (wh !== "" && !isUuid(wh)) throw configError("nwWarehouseId phải là UUID");
        writes.push([K_NW_WAREHOUSE, wh]);
        n++;
      }
      if (has(o, "storeId")) {
        writes.push([K_STORE_ID, headerSafe(jsonStr(o, "storeId"))]);
        writes.push([K_STORE_CODE, jsonStr(o, "storeCode")]);
        writes.push([K_STORE_NAME, jsonStr(o, "storeName")]);
        // Never keep the client of a previously chosen store with a new store.
        const client = o.clientId == null ? 1 : Math.max(1, optLong(o, "clientId", 1));
        writes.push([K_CLIENT_ID, String(client)]);
        n++;
      }
      store.setAll(writes);
      return n;
    },

    /** A small UI preference (string, number or boolean), or `fallback` when not set. */
    pref(name, fallback) {
      const prefs = readPrefs();
      const key = String(name);
      if (!has(prefs, key)) return fallback;
      const v = prefs[key];
      const t = typeof v;
      return t === "string" || t === "boolean" || (t === "number" && Number.isFinite(v)) ? v : fallback;
    },

    /** Saves a UI preference; null or undefined forgets it. */
    setPref(name, value) {
      const t = typeof value;
      if (value != null && t !== "string" && t !== "boolean" && !(t === "number" && Number.isFinite(value))) {
        throw new TypeError("pref value must be a string, a finite number or a boolean");
      }
      const prefs = readPrefs();
      const key = String(name);
      if (value == null) delete prefs[key];
      else prefs[key] = value;
      store.setAll([[K_PREFS, Object.keys(prefs).length === 0 ? null : JSON.stringify(prefs)]]);
    },

    /** Forgets everything this app stored on this device (other apps' keys are left alone). */
    clear() {
      store.clear();
    },
  };
}

// ------------------------------------------------------------------ setup link

function bytesToBinary(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return bin;
}

/**
 * The JSON text carried by a setup link's fragment ("#k=<base64url of UTF-8 JSON>", among other
 * "&"-separated parts or alone); null when there is no k= part. Throws Error("Link cài đặt
 * không hợp lệ") when k= is there but is not base64 of UTF-8 text of a JSON object.
 */
export function readSetupFragment(hash) {
  if (hash == null) return null;
  let frag = String(hash);
  const sharp = frag.indexOf("#");
  if (sharp >= 0) frag = frag.substring(sharp + 1);
  let value = null;
  for (const part of frag.split("&")) {
    if (part.startsWith("k=")) {
      value = part.substring(2);
      break;
    }
  }
  if (value === null) return null;
  try {
    // A messenger may have percent-encoded standard base64; base64url needs no decoding.
    try {
      value = decodeURIComponent(value);
    } catch (e) {
      // keep it as it came
    }
    let b64 = value.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
    if (b64 === "" || b64.length % 4 === 1 || /[^A-Za-z0-9+/]/.test(b64)) throw configError(BAD_LINK);
    while (b64.length % 4 !== 0) b64 += "=";
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (parseObject(text) === null) throw configError(BAD_LINK);
    return text;
  } catch (e) {
    throw configError(BAD_LINK);
  }
}

/**
 * The link sent to staff: `pageUrl` without its fragment, then "#k=" and the base64url (no
 * padding) of the UTF-8 JSON of `config` (an object, or JSON text of one).
 */
export function buildSetupLink(pageUrl, config) {
  const text = typeof config === "string" ? config : JSON.stringify(config);
  if (parseObject(text) === null) throw configError("Cấu hình phải là một đối tượng JSON");
  const base = String(pageUrl);
  const cut = base.indexOf("#");
  const b64 = btoa(bytesToBinary(new TextEncoder().encode(text)));
  return (cut >= 0 ? base.substring(0, cut) : base) + "#k="
    + b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
