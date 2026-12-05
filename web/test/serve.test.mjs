import { test } from "node:test";
import assert from "node:assert/strict";
import { join, resolve, sep } from "node:path";
import { resolvePath } from "../../tools/web_serve.mjs";

const ROOT = resolve("/srv/web");

test("serves files inside the web root", () => {
  assert.equal(resolvePath(ROOT, "/"), ROOT);
  assert.equal(resolvePath(ROOT, "/camera-test.html"), join(ROOT, "camera-test.html"));
  assert.equal(resolvePath(ROOT, "/js/scanner.js?v=1"), join(ROOT, "js", "scanner.js"));
  assert.equal(resolvePath(ROOT, "/a%20b.txt"), join(ROOT, "a b.txt"));
});

test("refuses paths that leave the web root", () => {
  assert.equal(resolvePath(ROOT, "/../signing/rfidtag-release.jks"), null);
  assert.equal(resolvePath(ROOT, "/js/../../.build-cache/circa_key.txt"), null);
  assert.equal(resolvePath(ROOT, "/%2e%2e/%2e%2e/secret"), null);
  assert.equal(resolvePath(ROOT, "/..%5c..%5csecret"), sep === "\\" ? null : join(ROOT, "..\\..\\secret"));
  // A sibling folder that merely starts with the same name is outside the root.
  assert.equal(resolvePath(ROOT, "/../web-private/x"), null);
});

test("refuses malformed requests", () => {
  assert.equal(resolvePath(ROOT, "/%E0%A4%A"), null);
  assert.equal(resolvePath(ROOT, "/a%00b"), null);
});

test("serves the wasm with the type browsers need for streaming compile, and never caches", async () => {
  const { startServer } = await import("../../tools/web_serve.mjs");
  const server = await startServer(0);
  try {
    const base = "http://127.0.0.1:" + server.address().port;
    const wasm = await fetch(base + "/vendor/zxing-wasm/reader/zxing_reader.wasm");
    assert.equal(wasm.status, 200);
    assert.equal(wasm.headers.get("content-type"), "application/wasm");
    assert.equal(wasm.headers.get("cache-control"), "no-store");
    assert.equal((await wasm.arrayBuffer()).byteLength, 946307);
    const page = await fetch(base + "/camera-test.html");
    assert.equal(page.headers.get("content-type"), "text/html; charset=utf-8");
    assert.equal((await fetch(base + "/missing.js")).status, 404);
    assert.equal((await fetch(base + "/x", { method: "POST" })).status, 405);
  } finally {
    await new Promise((done) => server.close(done));
  }
});

test("debug frames: off by default, and when on accepts only small PNG uploads into its own folder", async () => {
  const { mkdtempSync, readFileSync, readdirSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { startServer } = await import("../../tools/web_serve.mjs");
  const png = readFileSync(new URL("./fixtures/qr-epc.png", import.meta.url));
  const post = (base, body, headers) => fetch(base + "/debug/frame", { method: "POST", body, headers });

  const off = await startServer(0);
  try {
    const r = await post("http://127.0.0.1:" + off.address().port, png, { "Content-Type": "image/png" });
    assert.equal(r.status, 405);
  } finally {
    await new Promise((done) => off.close(done));
  }

  const dir = mkdtempSync(join(tmpdir(), "frames-"));
  const on = await startServer(0, { framesDir: dir, maxFrames: 2 });
  try {
    const base = "http://127.0.0.1:" + on.address().port;
    const info = encodeURIComponent(JSON.stringify({ width: 1920, height: 1080, ua: "test" }));
    const ok = await post(base, png, { "Content-Type": "image/png", "X-Frame-Info": info });
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { saved: 1 });
    assert.deepEqual(readFileSync(join(dir, "frame-001.png")), png);
    assert.equal(JSON.parse(readFileSync(join(dir, "frame-001.json"), "utf8")).width, 1920);

    // Not a PNG, whatever the header claims.
    assert.equal((await post(base, Buffer.from("<html>"), { "Content-Type": "image/png" })).status, 415);
    // Broken info header must not lose the frame or crash the server.
    const second = await post(base, png, { "Content-Type": "image/png", "X-Frame-Info": "%E0%A4%A" });
    assert.deepEqual(await second.json(), { saved: 2 });
    // Folder is capped.
    assert.equal((await post(base, png, { "Content-Type": "image/png" })).status, 429);
    // Oversized body is refused.
    const big = Buffer.concat([png, Buffer.alloc(9 * 1024 * 1024)]);
    const tooBig = await post(base, big, { "Content-Type": "image/png" }).then((r) => r.status, () => "reset");
    assert.ok(tooBig === 413 || tooBig === "reset", String(tooBig));
    assert.deepEqual(readdirSync(dir).filter((f) => f.endsWith(".png")).sort(), ["frame-001.png", "frame-002.png"]);
    // Other POST paths stay closed.
    assert.equal((await fetch(base + "/camera-test.html", { method: "POST", body: png })).status, 405);
  } finally {
    await new Promise((done) => on.close(done));
    rmSync(dir, { recursive: true, force: true });
  }
});
