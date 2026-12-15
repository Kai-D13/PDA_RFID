// Tests for web/js/notag.js (the list of products that get no RFID label), the published list
// file itself and tools/no_rfid_update.mjs. The parse cases in fixtures/notag-cases.json are the
// same ones NoTagTest.java runs against NoTagList.java.
// Run: node --test web/test/notag.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as N from "../js/notag.js";
import { readIds } from "../../tools/no_rfid_update.mjs";

const T0 = 1800000000000;
const CASES = JSON.parse(readFileSync(new URL("./fixtures/notag-cases.json", import.meta.url), "utf8"));
const FILE = readFileSync(new URL("../data/no-rfid.json", import.meta.url), "utf8");
const A = N.format(4, "2026-12-15", [5984, 16731]);
const B = N.format(5, "2026-12-20", [5984]);

function memStorage(initial) {
  const m = new Map(Object.entries(initial || {}));
  return {
    m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}

/** A fake site: `next` is what the following download answers ({ body, status } | "offline" | "hang"). */
function site(first) {
  const s = { next: first, calls: [] };
  s.fetch = (url, init) => {
    s.calls.push({ url, init });
    const a = s.next;
    if (a === "offline") return Promise.reject(new TypeError("Failed to fetch"));
    if (a === "hang") return new Promise(() => {});
    return Promise.resolve(new Response(a.body, { status: a.status || 200 }));
  };
  return s;
}

function make(first, opts) {
  const o = opts || {};
  const clock = { t: T0 };
  const s = site(first);
  const storage = o.storage === undefined ? memStorage() : o.storage;
  const timers = [];
  const noTag = N.createNoTag({
    fetch: s.fetch, storage, now: () => clock.t, url: "https://site.test/data/no-rfid.json",
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {},
  });
  return { noTag, site: s, clock, storage, timers };
}

// ------------------------------------------------------------------ parse

test("parse: the cases shared with NoTagTest.java", () => {
  assert.ok(CASES.length >= 30);
  for (const c of CASES) {
    const list = N.parse(c.text);
    if (!c.ok) {
      assert.equal(list, null, c.name);
      continue;
    }
    assert.notEqual(list, null, c.name);
    assert.equal(list.rev, c.rev, c.name);
    assert.equal(list.updated, c.updated, c.name);
    assert.equal(list.count, c.count, c.name);
    assert.equal(list.ids.size, c.count, c.name);
    for (const id of c.has) assert.equal(list.ids.has(id), true, c.name + " has " + id);
    for (const id of c.hasNot) assert.equal(list.ids.has(id), false, c.name + " has not " + id);
  }
});

test("parse: never throws, whatever it is given", () => {
  for (const v of [undefined, null, 5, {}, [], "x".repeat(N.MAX_CHARS + 1)]) assert.equal(N.parse(v), null);
});

test("labels: the words shown for the list", () => {
  const list = N.parse(A);
  assert.equal(N.updatedLabel(list), "15/12/2026");
  assert.equal(N.sourceLabel(list), "Danh sách không dán tem · cập nhật 15/12/2026");
  assert.equal(N.infoLabel(list), "2 SP · cập nhật 15/12/2026");
  assert.equal(N.infoLabel(null), "chưa tải được");
});

test("format: sorted, repeats dropped, reads back", () => {
  const text = N.format(2, "2026-12-16", [10729, 5984, 10729]);
  assert.equal(text, '{\n  "rev": 2,\n  "updated": "2026-12-16",\n  "count": 2,\n  "ids": [\n    5984,\n    10729\n  ]\n}\n');
  const list = N.parse(text);
  assert.deepEqual([...list.ids], [5984, 10729]);
});

// ------------------------------------------------------------------ the published file

test("web/data/no-rfid.json: well formed, sorted, written by the tool", () => {
  const list = N.parse(FILE);
  assert.notEqual(list, null, "the list both apps read must parse");
  assert.ok(!FILE.includes("\r"), "LF endings");
  const ids = JSON.parse(FILE).ids;
  assert.deepEqual(ids, ids.slice().sort((a, b) => a - b), "ids ascending");
  assert.equal(FILE, N.format(list.rev, list.updated, ids), "exactly what tools/no_rfid_update.mjs writes");
  assert.ok(list.count > 0);
});

test("web/data/no-rfid.json: holds product ids only (the site is public)", () => {
  assert.deepEqual(Object.keys(JSON.parse(FILE)), ["rev", "updated", "count", "ids"]);
});

// ------------------------------------------------------------------ the tool's input reader

test("readIds: a sheet export, a bare list, a header, blank lines and a BOM", () => {
  assert.deepEqual(readIds("﻿product_id\tproduct_name\r\n16731\tKẹo C Vịt\r\n\r\n2002697\tCốm Thỏ, túi 40c\r\n"), [16731, 2002697]);
  assert.deepEqual(readIds("5984\n10729\n"), [5984, 10729]);
  assert.deepEqual(readIds('"product_id","product_name"\n"16731","A, B"\n'), [16731]);
  assert.deepEqual(readIds("16731;x\n 5984 \n"), [16731, 5984]);
  assert.deepEqual(readIds(""), []);
});

test("readIds: a line that is not a product id stops the run", () => {
  assert.throws(() => readIds("16731\n1673l\n"), /line 2: "1673l" is not a product id/);
  assert.throws(() => readIds("16731\nproduct_id\n"), /line 2/, "a header only counts before the first id");
  assert.throws(() => readIds("0\n"), /line 1/);
  assert.throws(() => readIds("12345678901\n"), /line 1/);
  assert.throws(() => readIds("-5\n"), /line 1/);
});

// ------------------------------------------------------------------ loading

test("first load: downloaded without the browser cache, kept for the next visit", async () => {
  const t = make({ body: A });
  assert.equal(t.noTag.loaded(), false);
  assert.equal(t.noTag.contains(5984), false);
  assert.equal(t.noTag.infoLabel(), "chưa tải được");
  assert.equal(t.noTag.sourceLabel(), "Danh sách không dán tem");
  await t.noTag.ready();
  assert.equal(t.site.calls.length, 1);
  assert.equal(t.site.calls[0].url, "https://site.test/data/no-rfid.json");
  assert.equal(t.site.calls[0].init.cache, "no-store");
  assert.equal(t.noTag.loaded(), true);
  assert.equal(t.noTag.contains(5984), true);
  assert.equal(t.noTag.contains("16731"), true, "ids may arrive as text");
  assert.equal(t.noTag.contains(5985), false);
  assert.deepEqual(t.noTag.info(), { rev: 4, updated: "2026-12-15", count: 2 });
  assert.equal(t.noTag.sourceLabel(), "Danh sách không dán tem · cập nhật 15/12/2026");
  assert.equal(t.noTag.infoLabel(), "2 SP · cập nhật 15/12/2026");
  assert.equal(t.storage.m.get(N.STORAGE_KEY), A);
});

test("ready: one download however often it is asked", async () => {
  const t = make({ body: A });
  await Promise.all([t.noTag.ready(), t.noTag.ready(), t.noTag.refresh()]);
  await t.noTag.ready();
  assert.equal(t.site.calls.length, 1);
});

test("the stored copy is used at once, then replaced by what the site serves", async () => {
  const t = make({ body: B }, { storage: memStorage({ [N.STORAGE_KEY]: A }) });
  assert.equal(t.noTag.loaded(), true, "before any answer");
  assert.equal(t.noTag.contains(16731), true);
  await t.noTag.ready();
  assert.equal(t.noTag.contains(16731), false, "removed from the list on the site");
  assert.equal(t.noTag.info().rev, 5);
  assert.equal(t.storage.m.get(N.STORAGE_KEY), B);
});

test("the site wins also when its rev went back", async () => {
  const t = make({ body: A }, { storage: memStorage({ [N.STORAGE_KEY]: B }) });
  await t.noTag.ready();
  assert.equal(t.noTag.info().rev, 4);
  assert.equal(t.noTag.contains(16731), true);
});

test("a failed download keeps the stored copy: offline, HTTP error, an error page, a cut-off file", async () => {
  for (const bad of ["offline", { body: "x", status: 500 }, { body: "<html>404</html>" }, { body: A.slice(0, 40) }]) {
    const t = make(bad, { storage: memStorage({ [N.STORAGE_KEY]: A }) });
    assert.equal(await t.noTag.refresh(), false);
    assert.equal(t.noTag.contains(16731), true);
    assert.equal(t.storage.m.get(N.STORAGE_KEY), A, "the good copy is not overwritten");
  }
});

test("nothing stored and no download: not loaded, and nothing is on the list", async () => {
  const t = make("offline");
  await t.noTag.ready();
  assert.equal(t.noTag.loaded(), false);
  assert.equal(t.noTag.contains(5984), false);
  assert.equal(t.noTag.info(), null);
});

test("a stored copy that does not parse is ignored", async () => {
  const t = make("offline", { storage: memStorage({ [N.STORAGE_KEY]: "{broken" }) });
  assert.equal(t.noTag.loaded(), false);
  await t.noTag.ready();
  assert.equal(t.noTag.loaded(), false);
});

test("storage that throws or is missing does not stop the list", async () => {
  const broken = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() {} };
  const a = make({ body: A }, { storage: broken });
  await a.noTag.ready();
  assert.equal(a.noTag.contains(5984), true);
  const b = make({ body: A }, { storage: null });
  await b.noTag.ready();
  assert.equal(b.noTag.contains(5984), true);
});

test("a download that never answers gives up after the timeout", async () => {
  const t = make("hang");
  const p = t.noTag.ready();
  assert.equal(t.timers.length, 1);
  assert.equal(t.timers[0].ms, N.FETCH_TIMEOUT_MS);
  t.timers[0].fn();
  await p;
  assert.equal(t.noTag.loaded(), false);
});

test("refreshIfDue: again after an hour, a minute after a failure", async () => {
  const t = make({ body: A });
  await t.noTag.ready();
  t.noTag.refreshIfDue();
  t.clock.t += N.REFRESH_MS - 1;
  t.noTag.refreshIfDue();
  assert.equal(t.site.calls.length, 1, "fresh enough");
  t.clock.t += 1;
  t.site.next = "offline";
  t.noTag.refreshIfDue();
  assert.equal(t.site.calls.length, 2);
  await t.noTag.refresh();
  assert.equal(t.site.calls.length, 2, "the running download is shared");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(t.noTag.contains(16731), true, "the failure kept the list");
  t.clock.t += N.RETRY_MS - 1;
  t.noTag.refreshIfDue();
  assert.equal(t.site.calls.length, 2, "not hammering a site that is down");
  t.clock.t += 1;
  t.site.next = { body: B };
  t.noTag.refreshIfDue();
  assert.equal(t.site.calls.length, 3);
  await t.noTag.refresh();
  assert.equal(t.noTag.info().rev, 5);
});

test("refreshIfDue: a clock set back does not block the next download", async () => {
  const t = make({ body: A });
  await t.noTag.ready();
  t.clock.t -= 5 * N.REFRESH_MS;
  t.noTag.refreshIfDue();
  assert.equal(t.site.calls.length, 2);
});

// ------------------------------------------------------------------ source rules

test("notag.js uses browser APIs only, no em dash, LF endings", () => {
  const src = readFileSync(new URL("../js/notag.js", import.meta.url), "utf8");
  assert.ok(!/\bBuffer\b|\bprocess\.|\brequire\(|from "node:/.test(src));
  assert.ok(!src.includes("—"));
  assert.ok(!src.includes("\r\n"));
});
