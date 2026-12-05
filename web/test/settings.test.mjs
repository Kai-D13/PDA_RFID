// Tests for web/js/settings.js: the parts of Settings.java the web app uses, plus the setup link
// (readSetupFragment / buildSetupLink) that replaces typing a key on the phone.
// Run: node --test web/test/settings.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as S from "../js/settings.js";
import * as NW from "../js/nextwaves.js";

const { createSettings, readSetupFragment, buildSetupLink } = S;

const CK = "ck_u_test1234.SECRETSECRET";
const NK = "nwc_pk_test1234:nwc_sk_SECRETSECRET";
const UUID_X = "0a1b2c3d-0000-4000-8000-000000000001";

/** A Storage-like object over a Map, with the length / key() a browser Storage also has. */
function memStorage(init) {
  const m = new Map(Object.entries(init || {}));
  return {
    map: m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => {
      m.set(k, String(v));
    },
    removeItem: (k) => {
      m.delete(k);
    },
    get length() {
      return m.size;
    },
    key: (i) => {
      const keys = Array.from(m.keys());
      return i < keys.length ? keys[i] : null;
    },
  };
}

function settings(cfg) {
  const st = memStorage();
  const s = createSettings(st);
  if (cfg) s.applyConfig(JSON.stringify(cfg));
  return { s, st };
}

/** base64url of raw bytes, written here without the module so the decoder is tested on its own. */
function b64url(bytes) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const utf8 = (text) => new TextEncoder().encode(text);

// ------------------------------------------------------------------ defaults and round trip

test("a fresh device has nothing set and the Java defaults", () => {
  const { s, st } = settings();
  assert.equal(s.persistent(), true);
  assert.equal(s.circaKey(), "");
  assert.equal(s.hasCircaKey(), false);
  assert.equal(s.circaKeyHint(), "");
  assert.equal(s.nwKey(), "");
  assert.equal(s.hasNwKey(), false);
  assert.equal(s.nwKeyHint(), "");
  assert.equal(s.nwAuthorizationHeader(), "");
  assert.equal(s.storeId(), "");
  assert.equal(s.storeCode(), "");
  assert.equal(s.storeName(), "");
  assert.equal(s.storeLabel(), "");
  assert.equal(s.hasStore(), false);
  assert.equal(s.canCallCirca(), false);
  assert.equal(s.circaClientId(), 1);
  assert.equal(s.nwWarehouseOverride(), "");
  assert.equal(s.nwWarehouseMatched(), "");
  assert.equal(s.nwWarehouseId(), "");
  assert.equal(s.nwWarehouseLabel(), "");
  assert.equal(s.pref("zoom", 2), 2);
  // Reading writes nothing.
  assert.equal(st.map.size, 0);
});

test("every field survives a reload of the page (a new instance over the same storage)", () => {
  const st = memStorage();
  const a = createSettings(st);
  assert.equal(a.applyConfig(JSON.stringify({ circaKey: CK, nwKey: NK, nwWarehouseId: UUID_X.toUpperCase() })), 3);
  a.saveStore("s-1", "POS0084", "CIRCA KHO BẮC NINH", 7);
  a.saveNwWarehouseFound("s-1", "11111111-2222-4333-8444-555555555555", "CIRCA KHO BẮC NINH");
  a.setPref("zoom", 2.5);
  a.setPref("torch", true);
  a.setPref("lastTab", "lịch sử");

  const b = createSettings(st);
  assert.equal(b.circaKey(), CK);
  assert.equal(b.nwKey(), NK);
  assert.equal(b.nwWarehouseOverride(), UUID_X.toUpperCase());
  assert.equal(b.storeId(), "s-1");
  assert.equal(b.storeCode(), "POS0084");
  assert.equal(b.storeName(), "CIRCA KHO BẮC NINH");
  assert.equal(b.circaClientId(), 7);
  assert.equal(b.nwWarehouseMatched(), "11111111-2222-4333-8444-555555555555");
  assert.equal(b.nwWarehouseLabel(), "KHO BẮC NINH");
  assert.equal(b.pref("zoom", 1), 2.5);
  assert.equal(b.pref("torch", false), true);
  assert.equal(b.pref("lastTab", ""), "lịch sử");
  // Everything this app wrote shares one prefix.
  for (const k of st.map.keys()) assert.ok(k.startsWith(S.STORAGE_PREFIX), k);
  assert.ok(S.STORAGE_PREFIX.length > 0);
});

test("storeLabel, hasStore and canCallCirca follow Settings.java", () => {
  const { s } = settings();
  s.saveStore("s-1", "POS0084", "CIRCA KHO BẮC NINH", 1);
  assert.equal(s.storeLabel(), "POS0084 · CIRCA KHO BẮC NINH");
  assert.equal(s.hasStore(), true);
  assert.equal(s.canCallCirca(), false); // no key yet
  s.applyConfig(JSON.stringify({ circaKey: CK }));
  assert.equal(s.canCallCirca(), true);
  s.saveStore("s-1", "", "CIRCA KHO BẮC NINH", 1);
  assert.equal(s.storeLabel(), "CIRCA KHO BẮC NINH");
  s.saveStore("s-1", null, null, 1);
  assert.equal(s.storeLabel(), "s-1");
  s.saveStore("  s-2 \n", " POS1 ", "  Kho  ", 1);
  assert.equal(s.storeId(), "s-2"); // headerSafe
  assert.equal(s.storeCode(), "POS1");
  assert.equal(s.storeName(), "Kho");
  s.saveStore(null, null, null, 0);
  assert.equal(s.storeLabel(), "");
  assert.equal(s.hasStore(), false);
  assert.equal(s.canCallCirca(), false);
  assert.equal(s.circaClientId(), 1); // clientId <= 0 is saved as 1
  s.saveStore("s-3", "", "", -4);
  assert.equal(s.circaClientId(), 1);
});

test("circaAuth is what circa.js calls take: Bearer key, store, client, store name", () => {
  const { s } = settings({ circaKey: CK, storeId: "s-1", storeCode: "POS0012", storeName: " CIRCA LUMINA ", clientId: 3 });
  assert.deepEqual(s.circaAuth(), { header: "Bearer " + CK, storeId: "s-1", clientId: 3, storeName: "CIRCA LUMINA" });
  const none = createSettings(memStorage());
  assert.deepEqual(none.circaAuth(), { header: "", storeId: "", clientId: 1, storeName: "" });
});

test("nwAuthorizationHeader: a bare key gets Bearer, a key with a scheme is sent as is", () => {
  const { s } = settings({ nwKey: NK });
  assert.equal(s.nwAuthorizationHeader(), "Bearer " + NK);
  s.applyConfig(JSON.stringify({ nwKey: "Bearer " + NK }));
  assert.equal(s.nwAuthorizationHeader(), "Bearer " + NK);
  s.applyConfig(JSON.stringify({ nwKey: "" }));
  assert.equal(s.nwAuthorizationHeader(), "");
  assert.equal(s.hasNwKey(), false);
});

/** TagConfigTest.showsOnlyTheIdPartOfAKey, through the settings object. */
test("key hints show the id part only, never the secret", () => {
  const { s } = settings({ circaKey: "ck_u_abcd1234.SECRETSECRETSECRET", nwKey: NK });
  assert.equal(s.circaKeyHint(), "ck_u_abcd1234…");
  assert.ok(!s.circaKeyHint().includes("SECRET"));
  assert.equal(s.nwKeyHint(), "nwc_pk_test1234…");
  assert.ok(!s.nwKeyHint().includes("SECRET"));
  assert.ok(!s.nwKeyHint().includes("nwc_sk"));
  s.applyConfig(JSON.stringify({ circaKey: "abcdefghijkl", nwKey: "abcdefghijkl" }));
  assert.equal(s.circaKeyHint(), "abcd…");
  assert.equal(s.nwKeyHint(), "abcd…");
  // A long id part is cut at 16 characters, still before the dot.
  s.applyConfig(JSON.stringify({ circaKey: "ck_u_0123456789abcdef.SECRET", nwKey: "nwc_pk_0123456789abcdef:nwc_sk_SECRET" }));
  assert.equal(s.circaKeyHint(), "ck_u_0123456789a…");
  assert.equal(s.nwKeyHint(), "nwc_pk_012345678…");
  assert.ok(!s.nwKeyHint().includes("SECRET"));
});

// ------------------------------------------------------------------ applyConfig

/** LogicTest.sanitizesTheCircaKeyAndSettingsQrFields, applied through a settings QR. */
test("sanitizesTheCircaKeyAndSettingsQrFields (applyConfig part)", () => {
  const { s } = settings();
  const key = (v) => {
    s.applyConfig(JSON.stringify({ circaKey: v }));
    return s.circaKey();
  };
  assert.equal(key("  ck_u_abc\r\n"), "ck_u_abc");
  assert.equal(key("ck_u_\u200babc\t"), "ck_u_abc");
  assert.equal(key("ck_u_ábc"), "ck_u_bc"); // non-ASCII dropped, not sent
  assert.equal(key(null), "");
  assert.equal(key("Bearer x"), "Bearer x");

  s.applyConfig(JSON.stringify({ nwKey: " nwc_pk_a:nwc_sk_\u00a0b\n" }));
  assert.equal(s.nwKey(), "nwc_pk_a:nwc_sk_b");

  // jsonStr: null -> "", strings trimmed, numbers as text.
  s.applyConfig('{"storeId":" s\u200b-9 ","storeCode":null,"storeName":" v ","clientId":5}');
  assert.equal(s.storeId(), "s-9");
  assert.equal(s.storeCode(), "");
  assert.equal(s.storeName(), "v");
  s.applyConfig('{"storeId":5,"storeCode":84,"storeName":"x"}');
  assert.equal(s.storeId(), "5");
  assert.equal(s.storeCode(), "84");
});

test("applyConfig counts the fields it applied: keys, warehouse and the store as one", () => {
  const { s } = settings();
  const n = s.applyConfig(JSON.stringify({
    circaKey: CK, nwKey: NK, nwWarehouseId: UUID_X,
    storeId: "s-1", storeCode: "POS0084", storeName: "CIRCA KHO BẮC NINH", clientId: 2,
  }));
  assert.equal(n, 4);
  assert.equal(s.circaClientId(), 2);
  assert.equal(s.applyConfig("{}"), 0);
  assert.equal(s.circaKey(), CK); // an empty QR changes nothing
});

test("fields only the APK uses are ignored, not counted and not validated", () => {
  const { s, st } = settings();
  const n = s.applyConfig(JSON.stringify({
    baseUrl: "http://not-https.example", token: "Basic abc", customerId: "x", online: "maybe",
    batchInference: 1, scanAction: "a", scanExtra: "b",
  }));
  assert.equal(n, 0);
  assert.equal(st.map.size, 0);
  assert.equal(s.applyConfig(JSON.stringify({ token: "Basic abc", circaKey: CK })), 1);
  for (const k of st.map.keys()) assert.ok(!/token|base/i.test(k), k);
});

test("a store without clientId gets client 1, never the client of the previous store", () => {
  const { s } = settings();
  s.saveStore("s-1", "POS1", "A", 5);
  assert.equal(s.circaClientId(), 5);
  s.applyConfig(JSON.stringify({ storeId: "s-2", storeName: "B" }));
  assert.equal(s.circaClientId(), 1);
  assert.equal(s.storeCode(), ""); // a missing storeCode clears the old one
  s.applyConfig(JSON.stringify({ storeId: "s-2", clientId: null }));
  assert.equal(s.circaClientId(), 1);
  s.applyConfig(JSON.stringify({ storeId: "s-2", clientId: 0 }));
  assert.equal(s.circaClientId(), 1);
  s.applyConfig(JSON.stringify({ storeId: "s-2", clientId: -3 }));
  assert.equal(s.circaClientId(), 1);
  s.applyConfig(JSON.stringify({ storeId: "s-2", clientId: "7" }));
  assert.equal(s.circaClientId(), 7);
  s.applyConfig(JSON.stringify({ storeId: "s-2", clientId: "abc" }));
  assert.equal(s.circaClientId(), 1);
  s.applyConfig(JSON.stringify({ storeId: "s-2", clientId: 3.9 }));
  assert.equal(s.circaClientId(), 3);
});

test("bad input throws a Vietnamese message and saves nothing", () => {
  const { s, st } = settings({ circaKey: CK, storeId: "s-1", storeName: "A", clientId: 4 });
  const before = new Map(st.map);
  const bad = [
    "not json",
    "{\"circaKey\":",
    "[1,2]",
    "null",
    "\"text\"",
    "",
  ];
  for (const text of bad) {
    assert.throws(() => s.applyConfig(text), (e) => e instanceof Error && e.message === "nội dung không phải JSON hợp lệ", text);
  }
  // The key comes before the bad warehouse in the JSON: still nothing is saved.
  assert.throws(() => s.applyConfig(JSON.stringify({ circaKey: "ck_u_new.x", storeId: "s-9", nwWarehouseId: "not-a-uuid" })),
    (e) => e instanceof Error && e.message === "nwWarehouseId phải là UUID");
  assert.throws(() => s.applyConfig(null), Error);
  assert.deepEqual(st.map, before);
  assert.equal(s.circaKey(), CK);
  assert.equal(s.storeId(), "s-1");
  assert.equal(s.circaClientId(), 4);
});

test("nwWarehouseId: a UUID in any case is kept, an empty one clears it, junk is refused", () => {
  const { s } = settings();
  s.applyConfig(JSON.stringify({ nwWarehouseId: " " + UUID_X.toUpperCase() + "\n" }));
  assert.equal(s.nwWarehouseOverride(), UUID_X.toUpperCase());
  assert.equal(s.nwWarehouseId(), UUID_X); // lower case when used
  assert.equal(s.applyConfig(JSON.stringify({ nwWarehouseId: "" })), 1);
  assert.equal(s.nwWarehouseOverride(), "");
  assert.equal(s.applyConfig(JSON.stringify({ nwWarehouseId: null })), 1);
  assert.throws(() => s.applyConfig(JSON.stringify({ nwWarehouseId: "0a1b2c3d" })), /UUID/);
});

// ------------------------------------------------------------------ NW warehouse of the store

test("NW warehouse: built-in table by POS code, then by name, then found for this store, then typed", () => {
  const { s } = settings({ nwWarehouseId: UUID_X });
  // No store: only the typed UUID.
  assert.equal(s.nwWarehouseMatched(), "");
  assert.equal(s.nwWarehouseId(), UUID_X);
  assert.equal(s.nwWarehouseLabel(), "0a1b2c3d…");

  // By POS code, whatever the name says.
  s.saveStore("s-12", "POS0012", "tên khác", 1);
  assert.equal(s.nwWarehouseMatched(), NW.WH_LUMINA);
  assert.equal(s.nwWarehouseId(), NW.WH_LUMINA);
  assert.equal(s.nwWarehouseLabel(), "LUMINA");

  // By name (accents and case ignored) when the code is unknown.
  s.saveStore("s-68", "POS9999", " Circa  Florita ", 1);
  assert.equal(s.nwWarehouseId(), NW.WH_FLORITA);
  assert.equal(s.nwWarehouseLabel(), "FLORITA");

  // Not built in: the one found on NW for this store, lower-cased, labelled with its name.
  s.saveStore("s-new", "POS0999", "CIRCA MỚI MỞ", 1);
  assert.equal(s.nwWarehouseMatched(), "");
  assert.equal(s.nwWarehouseId(), UUID_X);
  s.saveNwWarehouseFound("s-new", "97563C80-BC03-4991-ADB9-9663C7040AC0", "CIRCA\nMỚI MỞ ");
  assert.equal(s.nwWarehouseMatched(), "97563c80-bc03-4991-adb9-9663c7040ac0");
  assert.equal(s.nwWarehouseId(), "97563c80-bc03-4991-adb9-9663c7040ac0");
  assert.equal(s.nwWarehouseLabel(), "MỚI MỞ");

  // Found for another store: not used for this one.
  s.saveStore("s-other", "POS0998", "CIRCA KHÁC", 1);
  assert.equal(s.nwWarehouseMatched(), "");
  assert.equal(s.nwWarehouseId(), UUID_X);

  // The built-in table wins over a found warehouse saved for the same store.
  s.saveStore("s-12", "POS0012", "CIRCA LUMINA", 1);
  s.saveNwWarehouseFound("s-12", "97563c80-bc03-4991-adb9-9663c7040ac0", "X");
  assert.equal(s.nwWarehouseId(), NW.WH_LUMINA);

  // A malformed saved entry is ignored.
  s.saveStore("s-bad", "", "CIRCA LẠ", 1);
  s.saveNwWarehouseFound("s-bad", "not-a-uuid", "CIRCA LẠ");
  assert.equal(s.nwWarehouseMatched(), "");
  // Found, without a name: labelled from the UUID.
  s.saveNwWarehouseFound("s-bad", "11111111-2222-4333-8444-555555555555", null);
  assert.equal(s.nwWarehouseLabel(), "11111111…");
});

test("NW warehouse found for a store needs the store id", () => {
  const { s } = settings();
  s.saveNwWarehouseFound("", "11111111-2222-4333-8444-555555555555", "A");
  assert.equal(s.nwWarehouseMatched(), "");
  s.saveStore("", "", "A", 1);
  assert.equal(s.nwWarehouseMatched(), "");
});

// ------------------------------------------------------------------ storage

test("storage that throws (private browsing): everything keeps working in memory", () => {
  const throwing = {
    getItem() {
      throw new Error("SecurityError");
    },
    setItem() {
      throw new Error("QuotaExceededError");
    },
    removeItem() {
      throw new Error("SecurityError");
    },
  };
  for (const st of [throwing, null]) {
    const s = createSettings(st);
    assert.equal(s.persistent(), false);
    assert.equal(s.applyConfig(JSON.stringify({ circaKey: CK, storeId: "s-1" })), 2);
    assert.equal(s.circaKey(), CK);
    assert.equal(s.canCallCirca(), true);
    s.setPref("zoom", 3);
    assert.equal(s.pref("zoom", 1), 3);
    s.clear();
    assert.equal(s.circaKey(), "");
  }
});

test("storage that starts failing later: values already known are kept, persistent() turns false", () => {
  const st = memStorage();
  const a = createSettings(st);
  a.applyConfig(JSON.stringify({ circaKey: CK }));
  a.saveStore("s-1", "POS1", "A", 2);
  const b = createSettings(st);
  assert.equal(b.persistent(), true);
  st.setItem = () => {
    throw new Error("QuotaExceededError");
  };
  b.setPref("zoom", 2);
  assert.equal(b.persistent(), false);
  assert.equal(b.pref("zoom", 1), 2);
  // Never read before the failure, still there: snapshot taken when falling back.
  assert.equal(b.circaKey(), CK);
  assert.equal(b.storeName(), "A");
  assert.equal(b.circaClientId(), 2);
});

test("default storage is globalThis.localStorage; missing or throwing on access means memory", () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  try {
    const st = memStorage();
    Object.defineProperty(globalThis, "localStorage", { value: st, configurable: true, writable: true });
    const s = createSettings();
    assert.equal(s.persistent(), true);
    s.applyConfig(JSON.stringify({ circaKey: CK }));
    assert.ok(Array.from(st.map.values()).includes(CK));

    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new Error("SecurityError: The operation is insecure.");
      },
    });
    assert.equal(createSettings().persistent(), false);

    delete globalThis.localStorage;
    const m = createSettings();
    assert.equal(m.persistent(), false);
    m.applyConfig(JSON.stringify({ circaKey: CK }));
    assert.equal(m.circaKey(), CK);
  } finally {
    if (had) Object.defineProperty(globalThis, "localStorage", had);
    else delete globalThis.localStorage;
  }
});

/** A storage where touching anything throws, like a blocked Storage behind a Proxy. */
function hostileStorage() {
  return new Proxy({}, {
    get() {
      throw new Error("SecurityError: access denied");
    },
    has() {
      throw new Error("SecurityError: access denied");
    },
  });
}

test("storage whose every property access throws: memory, never an exception out of createSettings", () => {
  const s = createSettings(hostileStorage());
  assert.equal(s.persistent(), false);
  assert.equal(s.applyConfig(JSON.stringify({ circaKey: CK })), 1);
  assert.equal(s.circaKey(), CK);
  s.setPref("zoom", 2);
  assert.equal(s.pref("zoom", 1), 2);
  s.clear();
  assert.equal(s.circaKey(), "");
});

test("createSettings() never throws, whatever globalThis.localStorage does", () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const cases = [
    { get() { throw new Error("SecurityError: The operation is insecure."); } },
    { get() { return hostileStorage(); } },
    { get() { return null; } },
    { get() { return { getItem() { throw new Error("x"); }, setItem() { throw new Error("x"); }, removeItem() { throw new Error("x"); } }; } },
    { get() { return "not a storage"; } },
  ];
  try {
    for (const d of cases) {
      Object.defineProperty(globalThis, "localStorage", Object.assign({ configurable: true }, d));
      let s;
      assert.doesNotThrow(() => {
        s = createSettings();
      });
      assert.equal(s.persistent(), false);
      s.applyConfig(JSON.stringify({ circaKey: CK, storeId: "s-1" }));
      assert.equal(s.canCallCirca(), true);
      assert.equal(createSettings(undefined).persistent(), false);
    }
    assert.equal(createSettings(null).persistent(), false);
  } finally {
    if (had) Object.defineProperty(globalThis, "localStorage", had);
    else delete globalThis.localStorage;
  }
});

test("errors meant for the user are marked ConfigError and never repeat the input", () => {
  const { s } = settings();
  const secret = "ck_u_hidden.SECRETVALUE";
  const inputs = [
    "not json " + secret,
    '{"circaKey":"' + secret + '"',
    JSON.stringify({ circaKey: secret, nwWarehouseId: secret }),
  ];
  for (const text of inputs) {
    assert.throws(() => s.applyConfig(text), (e) => e instanceof Error && e.name === "ConfigError"
      && !e.message.includes("SECRET") && !e.message.includes("hidden"));
  }
  const k = b64url(utf8('{"circaKey":"' + secret));
  assert.throws(() => readSetupFragment("#k=" + k), (e) => e.name === "ConfigError" && !e.message.includes("SECRET"));
});

test("clear() forgets only what this app stored", () => {
  const st = memStorage({ "other-app": "keep", "theme": "dark" });
  const s = createSettings(st);
  s.applyConfig(JSON.stringify({ circaKey: CK, nwKey: NK, nwWarehouseId: UUID_X, storeId: "s-1", storeName: "A", clientId: 3 }));
  s.saveNwWarehouseFound("s-1", UUID_X, "A");
  s.setPref("zoom", 2);
  // A key from another version of this app, same prefix.
  st.setItem(S.STORAGE_PREFIX + "future_field", "x");
  s.clear();
  assert.deepEqual(Array.from(st.map.keys()).sort(), ["other-app", "theme"]);
  assert.equal(s.circaKey(), "");
  assert.equal(s.nwKey(), "");
  assert.equal(s.storeId(), "");
  assert.equal(s.circaClientId(), 1);
  assert.equal(s.nwWarehouseId(), "");
  assert.equal(s.pref("zoom", 1), 1);
  assert.equal(createSettings(st).circaKey(), "");
});

test("clear() without length/key() on the storage still removes every known key", () => {
  const inner = memStorage({ "other-app": "keep" });
  const st = { getItem: inner.getItem, setItem: inner.setItem, removeItem: inner.removeItem };
  const s = createSettings(st);
  s.applyConfig(JSON.stringify({ circaKey: CK, nwKey: NK, nwWarehouseId: UUID_X, storeId: "s-1", storeCode: "P", storeName: "A" }));
  s.saveNwWarehouseFound("s-1", UUID_X, "A");
  s.setPref("zoom", 2);
  s.clear();
  assert.deepEqual(Array.from(inner.map.keys()), ["other-app"]);
});

test("pref / setPref: small values with their type, null removes, junk reads as the fallback", () => {
  const st = memStorage();
  const s = createSettings(st);
  assert.equal(s.pref("zoom", 1), 1);
  assert.equal(s.pref("zoom"), undefined);
  s.setPref("zoom", 2);
  s.setPref("beep", false);
  s.setPref("mode", "id");
  assert.equal(s.pref("zoom", 1), 2);
  assert.equal(s.pref("beep", true), false);
  assert.equal(s.pref("mode", "scan"), "id");
  s.setPref("zoom", null);
  assert.equal(s.pref("zoom", 1), 1);
  s.setPref("beep", undefined);
  assert.equal(s.pref("beep", true), true);
  assert.throws(() => s.setPref("obj", { a: 1 }), TypeError);
  assert.throws(() => s.setPref("nan", NaN), TypeError);
  // Prefs never collide with the settings themselves.
  s.setPref("circa_key", "x");
  assert.equal(s.circaKey(), "");
  // A damaged stored value does not break reading.
  for (const k of st.map.keys()) st.setItem(k, k.includes("pref") ? "{broken" : st.getItem(k));
  const t = createSettings(st);
  assert.equal(t.pref("mode", "scan"), "scan");
  t.setPref("mode", "id");
  assert.equal(t.pref("mode", "scan"), "id");
});

test("a damaged client id in storage reads as 1", () => {
  const st = memStorage();
  const s = createSettings(st);
  s.saveStore("s-1", "", "A", 9);
  for (const k of st.map.keys()) if (st.getItem(k) === "9") st.setItem(k, "abc");
  assert.equal(s.circaClientId(), 1);
});

// ------------------------------------------------------------------ setup link

const CONFIG = {
  circaKey: "ck_u_test.secret", nwKey: "nwc_pk_test:nwc_sk_test",
  storeId: "s-1", storeCode: "POS0084", storeName: "CIRCA KHO BẮC NINH", clientId: 1,
};

test("buildSetupLink / readSetupFragment round trip, Vietnamese store name included", () => {
  const link = buildSetupLink("https://example.github.io/rfid/?v=2#old=1", CONFIG);
  assert.ok(link.startsWith("https://example.github.io/rfid/?v=2#k="), link);
  assert.equal(link.split("#").length, 2);
  const frag = link.slice(link.indexOf("#k=") + 3);
  assert.match(frag, /^[A-Za-z0-9_-]+$/); // base64url, no padding: survives chat apps
  const hash = new URL(link).hash;
  const json = readSetupFragment(hash);
  assert.deepEqual(JSON.parse(json), CONFIG);
  // Straight into applyConfig.
  const { s } = settings();
  assert.equal(s.applyConfig(json), 3);
  assert.equal(s.storeName(), "CIRCA KHO BẮC NINH");
  // A JSON text is taken as is; a page without a fragment works too.
  const link2 = buildSetupLink("https://example.github.io/rfid/", JSON.stringify({ storeName: "Kho Đà Nẵng" }));
  assert.equal(JSON.parse(readSetupFragment(new URL(link2).hash)).storeName, "Kho Đà Nẵng");
  assert.throws(() => buildSetupLink("https://x/", "not json"), Error);
  assert.throws(() => buildSetupLink("https://x/", [1]), Error);
});

test("readSetupFragment: k= among other fragment parts, with or without #", () => {
  const k = b64url(utf8(JSON.stringify(CONFIG)));
  for (const hash of ["#k=" + k, "k=" + k, "#x=1&k=" + k, "#k=" + k + "&y=2", "#a&k=" + k + "&b=c"]) {
    assert.deepEqual(JSON.parse(readSetupFragment(hash)), CONFIG, hash);
  }
  // Standard base64 with padding, or percent-encoded by a messenger, is read as well.
  const std = btoa(String.fromCharCode(...utf8(JSON.stringify({ storeName: "Kho Bắc ??>" }))));
  assert.equal(JSON.parse(readSetupFragment("#k=" + std)).storeName, "Kho Bắc ??>");
  assert.equal(JSON.parse(readSetupFragment("#k=" + encodeURIComponent(std))).storeName, "Kho Bắc ??>");
});

test("readSetupFragment: no k= part is null", () => {
  for (const hash of [null, undefined, "", "#", "#x=1", "#kk=abc", "#ok=1&x=2", "#K=abc"]) {
    assert.equal(readSetupFragment(hash), null, String(hash));
  }
});

test("readSetupFragment: a k= that cannot be decoded throws Link cài đặt không hợp lệ", () => {
  const bad = [
    "#k=",
    "#k=!!!!",
    "#k=a", // a length no base64 text can have
    "#k=" + b64url([0xff, 0xfe, 0xfd]), // not UTF-8
    "#k=" + b64url(utf8("not json")),
    "#k=" + b64url(utf8("[1,2]")),
    "#k=" + b64url(utf8("null")),
    "#k=" + b64url(utf8('{"circaKey":"ck_u_x')), // cut short by a chat app
    "#k=%E0%A4%A",
  ];
  for (const hash of bad) {
    assert.throws(() => readSetupFragment(hash), (e) => e instanceof Error && e.message === "Link cài đặt không hợp lệ", hash);
  }
});

// ------------------------------------------------------------------ source rules

test("settings.js uses browser APIs only and has no em dash", () => {
  const src = readFileSync(new URL("../js/settings.js", import.meta.url), "utf8");
  assert.ok(!/\bBuffer\b|\bprocess\.|\brequire\(|from "node:/.test(src));
  assert.ok(!src.includes("\u2014"));
  assert.ok(!src.includes("\r\n"));
});
