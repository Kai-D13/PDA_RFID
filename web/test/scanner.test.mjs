import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import * as scanner from "../js/scanner.js";
import { decodePng } from "./png.mjs";

const { initDecoder, decode, createDeduper, cropRect, wasmUrl, decoderInfo, videoConstraints, decoderSupported } = scanner;
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const scannerUrl = new URL("../js/scanner.js", import.meta.url).href;
const wasm = readFileSync(here("../vendor/zxing-wasm/reader/zxing_reader.wasm"));
const fixtureBuf = (n) => readFileSync(here("./fixtures/" + n));
const fixture = (n) => new Blob([fixtureBuf(n)]);
const CASES = [
  ["qr-circa-item.png", "https://qr.v2.circa.vn/item/1794363702000C11"],
  ["qr-epc.png", "B51A217125B970000000266B"],
  ["qr-thuocsi.png", "https://thuocsi.vn/qr/1791448234209AA1"],
];

// Run a script in a fresh process (module state of the vendored reader is global).
function child(script) {
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    encoding: "utf8",
    env: { ...process.env, SCANNER_URL: scannerUrl, WASM_PATH: here("../vendor/zxing-wasm/reader/zxing_reader.wasm") },
  });
  return JSON.parse(out.trim().split("\n").pop());
}

test("initDecoder instantiates the module eagerly and returns load time", async () => {
  assert.equal(decoderInfo().ready, false);
  const r = await initDecoder({ wasmBinary: wasm });
  assert.equal(typeof r.ms, "number");
  assert.ok(r.ms >= 0);
  assert.equal(decoderInfo().ready, true);
  assert.equal(decoderInfo().instantiations, 1);
});

test("initDecoder: second call returns the same promise, no re-instantiation", async () => {
  const p1 = initDecoder({ wasmBinary: wasm });
  const p2 = initDecoder();
  assert.equal(p1, p2);
  await p1;
  assert.equal(decoderInfo().instantiations, 1);
});

test("decode on fixture Blobs gives exact text", async () => {
  await initDecoder({ wasmBinary: wasm });
  for (const [file, text] of CASES) {
    const r = await decode(fixture(file));
    assert.ok(r, file);
    assert.equal(r.text, text);
    assert.equal(typeof r.ms, "number");
  }
});

test("decode on ImageData-like pixmaps gives exact text", async () => {
  await initDecoder({ wasmBinary: wasm });
  for (const [file, text] of CASES) {
    const px = decodePng(fixtureBuf(file));
    assert.equal(px.width, 320);
    const r = await decode(px);
    assert.ok(r, file);
    assert.equal(r.text, text);
  }
});

test("decode of a blank white pixmap returns null", async () => {
  await initDecoder({ wasmBinary: wasm });
  const data = new Uint8ClampedArray(200 * 200 * 4).fill(255);
  assert.equal(await decode({ data, width: 200, height: 200 }), null);
});

test("wasmUrl is local and never a CDN", () => {
  const u = wasmUrl();
  assert.ok(u.endsWith("/vendor/zxing-wasm/reader/zxing_reader.wasm"), u);
  assert.ok(!/jsdelivr|cdn/i.test(u));
});

test("failing init rejects, then a retry with good wasm succeeds (fresh process)", () => {
  const r = child(`
    const s = await import(process.env.SCANNER_URL);
    const fs = await import("node:fs");
    let failed = false;
    try { await s.initDecoder({ wasmBinary: new Uint8Array(8).fill(7) }); } catch (e) { failed = true; }
    const readyAfterFail = s.decoderInfo().ready;
    await s.initDecoder({ wasmBinary: fs.readFileSync(process.env.WASM_PATH) });
    console.log(JSON.stringify({ failed, readyAfterFail, ready: s.decoderInfo().ready }));
  `);
  assert.deepEqual(r, { failed: true, readyAfterFail: false, ready: true });
});

test("decode without prior init never touches a CDN (fresh process)", () => {
  const r = child(`
    const urls = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (u, ...a) => { urls.push(String(u)); return realFetch(u, ...a); };
    const s = await import(process.env.SCANNER_URL);
    let err = null, res = null;
    try { res = await s.decode({ data: new Uint8ClampedArray(40*40*4).fill(255), width: 40, height: 40 }); } catch (e) { err = String(e); }
    console.log(JSON.stringify({ urls, bad: urls.some((u) => /jsdelivr|cdn/i.test(u)), ready: s.decoderInfo().ready, err }));
  `);
  assert.equal(r.bad, false, JSON.stringify(r));
  // Node cannot fetch file: URLs, so the load may fail; what matters is that only the local URL was used.
  assert.ok(r.urls.length >= 1 && r.urls.every((u) => u.startsWith("file:") && u.endsWith("zxing_reader.wasm")), JSON.stringify(r));
});

test("cropRect: 60 percent centered square, never upscaled", () => {
  assert.deepEqual(cropRect(1280, 720), { sx: 424, sy: 144, side: 432, out: 432 });
  assert.deepEqual(cropRect(1920, 1080), { sx: 636, sy: 216, side: 648, out: 648 });
  assert.deepEqual(cropRect(3840, 2160), { sx: 1272, sy: 432, side: 1296, out: 1296 });
  assert.deepEqual(cropRect(720, 1280), { sx: 144, sy: 424, side: 432, out: 432 });
  assert.deepEqual(cropRect(1080, 1920), { sx: 216, sy: 636, side: 648, out: 648 });
  assert.deepEqual(cropRect(10, 10), { sx: 2, sy: 2, side: 6, out: 6 });
  const big = cropRect(8000, 6000);
  assert.equal(big.side, 3600);
  assert.equal(big.out, 1600);
  assert.deepEqual(cropRect(4000, 3000, { fraction: 0.5, maxOut: 1000 }), { sx: 1250, sy: 750, side: 1500, out: 1000 });
  assert.equal(cropRect(0, 480), null);
  assert.equal(cropRect(640, 0), null);
  assert.equal(cropRect(1, 1), null);
  assert.equal(cropRect(undefined, undefined), null);
});

test("videoConstraints maps quality, unknown gives 1080", () => {
  const mk = (w, h) => ({ facingMode: { ideal: "environment" }, width: { ideal: w }, height: { ideal: h } });
  assert.deepEqual(videoConstraints("720"), mk(1280, 720));
  assert.deepEqual(videoConstraints("1080"), mk(1920, 1080));
  assert.deepEqual(videoConstraints("2160"), mk(3840, 2160));
  assert.deepEqual(videoConstraints("bogus"), mk(1920, 1080));
  assert.deepEqual(videoConstraints(), mk(1920, 1080));
});

test("decode reports sizePx from the symbol position", async () => {
  await initDecoder({ wasmBinary: wasm });
  for (const [file] of CASES) {
    const a = await decode(fixture(file));
    const b = await decode(decodePng(fixtureBuf(file)));
    assert.equal(typeof a.sizePx, "number");
    assert.ok(Number.isInteger(a.sizePx));
    assert.ok(a.sizePx > 100 && a.sizePx <= 320, file + " " + a.sizePx);
    assert.equal(a.sizePx, b.sizePx);
  }
});

test("decoderSupported is true in Node", () => {
  assert.equal(decoderSupported(), true);
});

test("initDecoder rejects with DecoderUnsupported when WebAssembly is missing (fresh process)", () => {
  const r = child(`
    const s = await import(process.env.SCANNER_URL);
    delete globalThis.WebAssembly;
    let name = null;
    try { await s.initDecoder(); } catch (e) { name = e.name; }
    console.log(JSON.stringify({ supported: s.decoderSupported(), name, inst: s.decoderInfo().instantiations }));
  `);
  assert.deepEqual(r, { supported: false, name: "DecoderUnsupported", inst: 0 });
});

function clock(start = 1000) {
  const c = { t: start, now: () => c.t };
  return c;
}

test("deduper: steady hold for 10 s is a single accept", () => {
  const c = clock();
  const d = createDeduper({ windowMs: 2000, now: c.now });
  let accepted = 0;
  for (let i = 0; i < 100; i++) {
    if (d.accept("A")) accepted++;
    c.t += 100;
  }
  assert.equal(accepted, 1);
});

test("deduper: away 2 s then back is accepted again", () => {
  const c = clock();
  const d = createDeduper({ windowMs: 2000, now: c.now });
  assert.equal(d.accept("A"), true);
  c.t += 100;
  assert.equal(d.accept("A"), false);
  c.t += 1999; // 1999 since last seen
  assert.equal(d.accept("A"), false);
  c.t += 2000; // 2000 since last seen
  assert.equal(d.accept("A"), true);
});

test("deduper: different text accepted immediately", () => {
  const c = clock();
  const d = createDeduper({ windowMs: 2000, now: c.now });
  assert.equal(d.accept("A"), true);
  c.t += 10;
  assert.equal(d.accept("B"), true);
});

test("deduper: A/B interleaved every frame gives one accept each", () => {
  const c = clock();
  const d = createDeduper({ windowMs: 2000, now: c.now });
  const n = { A: 0, B: 0 };
  for (let i = 0; i < 60; i++) {
    const k = i % 2 ? "B" : "A";
    if (d.accept(k)) n[k]++;
    c.t += 100;
  }
  assert.deepEqual(n, { A: 1, B: 1 });
});

test("deduper: default window is 2000 ms", () => {
  const c = clock();
  const d = createDeduper({ now: c.now });
  assert.equal(d.accept("A"), true);
  c.t += 1999;
  assert.equal(d.accept("A"), false); // seen again at +1999
  c.t += 2000;
  assert.equal(d.accept("A"), true);
});
