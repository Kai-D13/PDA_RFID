// Local preview server for the web app: serves ./web on http://localhost:<port>.
// Usage: node tools/web_serve.mjs [port] [--frames <dir>]     (default port 8080)
// --frames <dir>: also accept POST /debug/frame (a PNG of what the scanner sees, sent by
// camera-test.html) and save it in <dir>. Diagnostics only; keep <dir> outside the repo.
// Camera access on a phone needs https: put an https tunnel in front of this port.
import { createServer } from "node:http";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("../web", import.meta.url)));
const PORT = Number(process.argv[2]) || 8080;

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".wasm": "application/wasm",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

/** Maps a request path to a file under ROOT, or null when it would escape ROOT. */
export function resolvePath(root, urlPath) {
  let p;
  try {
    p = decodeURIComponent(urlPath.split("?")[0].split("#")[0]);
  } catch (e) {
    return null;
  }
  if (p.includes("\0")) return null;
  // resolve() also drops a trailing separator, so "/" maps to the root itself.
  const full = resolve(root, "." + (p.startsWith("/") ? p : "/" + p));
  if (full !== root && !full.startsWith(root + sep)) return null;
  return full;
}

const MAX_FRAME_BYTES = 8 * 1024 * 1024;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Saves one uploaded frame as frame-NNN.png (+ .json with the page's own numbers). */
async function saveFrame(req, res, opts) {
  const reply = (code, body) => res.writeHead(code, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  if (Number(req.headers["content-length"]) > MAX_FRAME_BYTES) {
    reply(413, { error: "too large" });
    req.destroy();
    return;
  }
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_FRAME_BYTES) {
      reply(413, { error: "too large" });
      req.destroy();
      return;
    }
    chunks.push(c);
  }
  const body = Buffer.concat(chunks);
  if (body.length < PNG_MAGIC.length || !body.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)) {
    reply(415, { error: "not a png" });
    return;
  }
  await mkdir(opts.framesDir, { recursive: true });
  const n = (await readdir(opts.framesDir)).filter((f) => /^frame-\d+\.png$/.test(f)).length + 1;
  if (n > (opts.maxFrames || 60)) {
    reply(429, { error: "folder full" });
    return;
  }
  const name = "frame-" + String(n).padStart(3, "0");
  let info = {};
  try {
    info = JSON.parse(decodeURIComponent(String(req.headers["x-frame-info"] || "%7B%7D")).slice(0, 4096));
  } catch (e) {
    info = { infoError: "unreadable X-Frame-Info" };
  }
  await writeFile(join(opts.framesDir, name + ".png"), body);
  await writeFile(join(opts.framesDir, name + ".json"), JSON.stringify(info, null, 2));
  reply(200, { saved: n });
}

async function handle(req, res, opts = {}) {
  if (req.method === "POST" && opts.framesDir && (req.url || "").split("?")[0] === "/debug/frame") {
    try {
      await saveFrame(req, res, opts);
    } catch (e) {
      if (!res.headersSent) res.writeHead(500).end();
    }
    console.log(new Date().toISOString().slice(11, 19), res.statusCode, req.method, req.url);
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405).end();
    return;
  }
  let file = resolvePath(ROOT, req.url || "/");
  if (!file) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  try {
    if ((await stat(file)).isDirectory()) file = join(file, "index.html");
    const body = await readFile(file);
    res.writeHead(200, {
      "Content-Type": TYPES[extname(file).toLowerCase()] || "application/octet-stream",
      "Content-Length": body.length,
      // Preview builds change between tests: never let the phone keep an old copy.
      "Cache-Control": "no-store",
    });
    res.end(req.method === "HEAD" ? undefined : body);
  } catch (e) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not found");
  }
  console.log(new Date().toISOString().slice(11, 19), res.statusCode, req.method, req.url);
}

/** Starts the server on 127.0.0.1 (port 0 = any free port) and resolves once it is listening. */
export function startServer(port, opts = {}) {
  return new Promise((ok, fail) => {
    const server = createServer((req, res) => handle(req, res, opts));
    server.once("error", fail);
    server.listen(port, "127.0.0.1", () => ok(server));
  });
}

// Only listen when run directly, so tests can import this file.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf("--frames");
  const framesDir = at > 0 && process.argv[at + 1] ? resolve(process.argv[at + 1]) : null;
  startServer(PORT, { framesDir }).then(() =>
    console.log(`Serving ${ROOT} at http://localhost:${PORT}/` + (framesDir ? `, frames -> ${framesDir}` : "")));
}
