// Publishes the PDA app's APK to a Google Cloud Storage folder with a download page, so a PDA
// updates by scanning one QR code (the page's address never changes between versions).
//
//   node tools/publish_apk.mjs prepare --bucket <name> [--key-from <file>]
//        once per machine: remembers the bucket, makes the folder name, copies the service
//        account key out of <file>, and writes the address of version.json into the local-only
//        BuiltinKeys.java (UPDATE_URL) so the next build can check for updates.
//   node tools/publish_apk.mjs check   [apk]     every check and a preview of the page; no upload
//   node tools/publish_apk.mjs publish [apk] [--with-key] [--force]
//
// Files in the folder:  index.html (the page the QR opens)  ·  version.json (read by the app,
// UpdateChecker.java)  ·  rfid-tem-check-<versionName>-<versionCode>.apk
//
// Everything about where the files go stays on this machine, in .build-cache/ (gitignored):
//   .build-cache/gcs/key.json        service account key (never printed)
//   .build-cache/update/bucket.txt   bucket name
//   .build-cache/update/prefix.txt   folder inside the bucket
//   .build-cache/update/link.txt     address of the page  ->  update-qr.png, update-qr.html
// This repo is public: none of those values belong in it, and this script prints none of them.
//
// An APK built on a machine with BuiltinKeys.NW_KEY carries the Nextwaves key. Publishing one is
// refused unless --with-key is given; read "Đăng APK" in docs/HANDOFF.md before using it.

import { createHash, createSign, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inflateRawSync } from "node:zlib";

export const PACKAGE = "com.buymed.rfidtag";
/** Same certificate as tools/build_win.sh: the only key the PDAs accept an update from. */
export const RELEASE_CERT = "2441b37448f4140b586aa1d310040706c08a257882416c87c0083da85fc5fad3";
export const TOKEN_URI = "https://oauth2.googleapis.com/token";
export const GCS = "https://storage.googleapis.com";
export const APK_TYPE = "application/vnd.android.package-archive";
/** The page and the version file must never be served stale; the APK's name changes per version. */
export const NO_CACHE = "no-cache, max-age=0";
export const APK_CACHE = "public, max-age=3600";

// ------------------------------------------------------------------ pure helpers (tested)

export function apkObjectName(versionName, versionCode) {
  return `rfid-tem-check-${versionName}-${versionCode}.apk`;
}

/** "public-docs/rfid-tem-check-<12 hex digits>/": a new folder name nobody else uses. */
export function newPrefix(hex) {
  if (!/^[0-9a-f]{12}$/.test(hex)) throw new Error("prefix needs 12 hex digits");
  return `public-docs/rfid-tem-check-${hex}/`;
}

export function validPrefix(prefix) {
  return /^public-docs\/rfid-tem-check-[0-9a-f]{12}\/$/.test(prefix);
}

export function validBucket(name) {
  return /^[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]$/.test(name);
}

export function publicUrl(bucket, prefix, file) {
  return `${GCS}/${bucket}/${prefix}${file}`;
}

/**
 * The "- ..." lines under "## <versionName>" in CHANGELOG.md, one string per item (wrapped lines
 * joined). Throws when the version has no section or no item: a page must say what is new.
 */
export function changelogNotes(text, versionName) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const notes = [];
  let inside = false;
  for (const line of lines) {
    if (line.startsWith("## ")) {
      if (inside) break;
      const head = line.slice(3).trim();
      inside = head === versionName || head.startsWith(versionName + " ");
      continue;
    }
    if (!inside) continue;
    if (line.startsWith("- ")) notes.push(line.slice(2).trim());
    else if (/^\s+\S/.test(line) && notes.length > 0) notes[notes.length - 1] += " " + line.trim();
  }
  if (notes.length === 0) throw new Error(`CHANGELOG.md has no "## ${versionName}" section with "- " items`);
  return notes;
}

export function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Markdown **bold** and `code` of a changelog line, after escaping. */
export function noteHtml(note) {
  return escapeHtml(note).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>");
}

/** "2026-12-15" -> "15/12/2026". */
export function dateLabel(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new Error("date must be yyyy-mm-dd");
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/** info: { versionName, versionCode, apk, sha256, size, published, notes } */
export function renderPage(template, info) {
  const values = {
    VERSION_NAME: escapeHtml(info.versionName),
    VERSION_CODE: escapeHtml(info.versionCode),
    DATE: dateLabel(info.published),
    SIZE_MB: (info.size / (1024 * 1024)).toFixed(1).replace(".", ","),
    APK_FILE: escapeHtml(info.apk),
    SHA256: escapeHtml(info.sha256),
    NOTES: info.notes.map((n) => `      <li>${noteHtml(n)}</li>`).join("\n"),
  };
  const page = template.replace(/\{\{([A-Z0-9_]+)\}\}/g, (all, key) => {
    if (!(key in values)) throw new Error("unknown placeholder " + all);
    return values[key];
  });
  return page;
}

/** The file UpdateChecker reads (UpdateInfo.parse): whole numbers, plain version name. */
export function versionJson(info) {
  if (!Number.isInteger(info.versionCode) || info.versionCode < 1) throw new Error("bad versionCode");
  if (!/^[0-9A-Za-z][0-9A-Za-z._-]{0,29}$/.test(info.versionName)) throw new Error("bad versionName");
  return JSON.stringify({
    versionCode: info.versionCode, versionName: info.versionName, apk: info.apk,
    sha256: info.sha256, size: info.size, published: info.published, notes: info.notes,
  }, null, 2) + "\n";
}

/** aapt2 dump badging -> { package, versionCode, versionName }. */
export function parseBadging(text) {
  const m = /^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/m.exec(text);
  if (m === null) throw new Error("aapt2 output has no package line");
  return { package: m[1], versionCode: Number(m[2]), versionName: m[3] };
}

/**
 * BuiltinKeys.java with UPDATE_URL set to {@code url}: the existing line is replaced, or the
 * field is added before the last brace. With no file yet ("" or null), a new class with an
 * empty Nextwaves key.
 */
export function setUpdateUrl(source, url) {
  if (!/^https:\/\/[^\s"\\]+\/version\.json$/.test(url)) throw new Error("UPDATE_URL must be an https address of version.json");
  const field = `    public static final String UPDATE_URL = "${url}";`;
  if (source == null || source.trim() === "") {
    return "package com.buymed.rfidtag;\n\n/** Local only (gitignored): values compiled into builds made on this machine. */\n"
      + "public final class BuiltinKeys {\n    private BuiltinKeys() {}\n\n    public static final String NW_KEY = \"\";\n"
      + field + "\n}\n";
  }
  const line = /^[ \t]*public static final String UPDATE_URL\s*=\s*"[^"]*";[ \t]*$/m;
  if (line.test(source)) return source.replace(line, field);
  const end = source.lastIndexOf("}");
  if (end < 0) throw new Error("BuiltinKeys.java has no closing brace");
  const head = source.slice(0, end).replace(/\s*$/, "\n");
  return head + "    /** Address of version.json of the published APK (tools/publish_apk.mjs prepare). */\n"
    + field + "\n" + source.slice(end);
}

/**
 * One file out of a zip (an APK), uncompressed. Small reader for the central directory: enough
 * to look inside classes.dex without unpacking the APK. Throws when the entry is missing.
 */
export function zipEntry(buf, name) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("not a zip file");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("bad zip directory");
    const method = buf.readUInt16LE(p + 10);
    const compressed = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const entry = buf.toString("utf8", p + 46, p + 46 + nameLen);
    if (entry === name) {
      if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error("bad zip entry");
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + compressed);
      if (method === 0) return Buffer.from(data);
      if (method === 8) return inflateRawSync(data);
      throw new Error("zip method " + method + " not supported");
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error(name + " is not in the zip");
}

/** True when the dex holds a Nextwaves secret key ("nwc_sk_..." compiled in from BuiltinKeys). */
export function dexHasNwKey(dex) {
  return dex.includes(Buffer.from("nwc_sk_", "ascii"));
}

export function dexHasText(dex, text) {
  return dex.includes(Buffer.from(text, "ascii"));
}

/**
 * The service account key inside a file that wraps it in other text (the hand-over file is a
 * note with the JSON in the middle). Returns the JSON text; throws when there is none.
 */
export function extractServiceKey(text) {
  const at = text.indexOf('"type"');
  let start = at < 0 ? -1 : text.lastIndexOf("{", at);
  while (start >= 0) {
    let depth = 0, inString = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (ch === "\\") i++;
        else if (ch === '"') inString = false;
      } else if (ch === '"') inString = true;
      else if (ch === "{") depth++;
      else if (ch === "}" && --depth === 0) {
        try {
          const o = JSON.parse(text.slice(start, i + 1));
          if (o.type === "service_account" && typeof o.private_key === "string" && typeof o.client_email === "string") {
            return JSON.stringify(o, null, 2) + "\n";
          }
        } catch { /* not this brace */ }
        break;
      }
    }
    // lastIndexOf clamps a negative position to 0: stop at the first character.
    start = start === 0 ? -1 : text.lastIndexOf("{", start - 1);
  }
  throw new Error("no service account key (JSON with type, client_email, private_key) in that file");
}

/** Signed request for an access token (RFC 7523), valid 10 minutes, write access to objects only. */
export function tokenAssertion(key, nowSeconds) {
  if ((key.token_uri || TOKEN_URI) !== TOKEN_URI) throw new Error("unexpected token_uri in the key file");
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const body = b64({ alg: "RS256", typ: "JWT" }) + "." + b64({
    iss: key.client_email, scope: "https://www.googleapis.com/auth/devstorage.read_write",
    aud: TOKEN_URI, iat: nowSeconds, exp: nowSeconds + 600,
  });
  return body + "." + createSign("RSA-SHA256").update(body).sign(key.private_key).toString("base64url");
}

/** multipart/related body of a JSON API upload: metadata part, then the bytes. */
export function multipartBody(metadata, bytes, boundary) {
  return Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`
      + `--${boundary}\r\nContent-Type: ${metadata.contentType}\r\n\r\n`),
    bytes,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
}

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * May this APK replace what the folder serves now? {@code current} is the version.json there (or
 * null). Returns null when it may, else the reason.
 */
export function refusal(current, info, force) {
  if (current === null) return null;
  if (current.versionCode > info.versionCode) {
    return `the folder already serves ${current.versionName} (${current.versionCode}), newer than this APK`;
  }
  if (current.versionCode === info.versionCode && current.sha256 !== info.sha256 && !force) {
    return `version ${info.versionName} (${info.versionCode}) is already published with other bytes: `
      + "PDAs that installed it would not get this build. Raise the version, or pass --force";
  }
  return null;
}

// ------------------------------------------------------------------ the command

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = join(ROOT, ".build-cache");
const UPDATE = join(CACHE, "update");
const KEY_FILE = join(CACHE, "gcs", "key.json");
const BUILTIN = join(ROOT, "app/src/main/java/com/buymed/rfidtag/BuiltinKeys.java");

function fail(message) {
  console.error("publish_apk: " + message);
  process.exit(1);
}

function readTrim(file) {
  return existsSync(file) ? readFileSync(file, "utf8").trim() : "";
}

function tool(dirPattern, exe, fallback) {
  for (const d of existsSync(CACHE) ? readdirSync(CACHE) : []) {
    if (dirPattern.test(d)) {
      const base = join(CACHE, d);
      for (const candidate of [join(base, exe), ...readdirSyncSafe(base).map((x) => join(base, x, exe))]) {
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  return fallback;
}

function readdirSyncSafe(dir) {
  try { return readdirSync(dir); } catch { return []; }
}

function jar(pattern) {
  const f = readdirSyncSafe(CACHE).find((x) => pattern.test(x));
  if (!f) fail("missing " + pattern + " in .build-cache/ (see tools/build_win.sh)");
  return join(CACHE, f);
}

function config() {
  const bucket = readTrim(join(UPDATE, "bucket.txt"));
  const prefix = readTrim(join(UPDATE, "prefix.txt"));
  if (!validBucket(bucket) || !validPrefix(prefix)) fail('not set up on this machine: run "node tools/publish_apk.mjs prepare --bucket <name>" first');
  return { bucket, prefix };
}

function prepare(args) {
  mkdirSync(UPDATE, { recursive: true });
  const b = args.indexOf("--bucket");
  let bucket = readTrim(join(UPDATE, "bucket.txt"));
  if (b >= 0) bucket = String(args[b + 1] || "");
  if (!validBucket(bucket)) fail("give the bucket once: prepare --bucket <name>");
  writeFileSync(join(UPDATE, "bucket.txt"), bucket + "\n");

  let prefix = readTrim(join(UPDATE, "prefix.txt"));
  if (!validPrefix(prefix)) {
    prefix = newPrefix(randomBytes(6).toString("hex"));
    writeFileSync(join(UPDATE, "prefix.txt"), prefix + "\n");
    console.log("new folder name written to .build-cache/update/prefix.txt");
  } else {
    console.log("folder name kept (.build-cache/update/prefix.txt)");
  }

  const k = args.indexOf("--key-from");
  if (k >= 0) {
    const from = String(args[k + 1] || "");
    if (!existsSync(from)) fail("no such file: " + from);
    mkdirSync(dirname(KEY_FILE), { recursive: true });
    writeFileSync(KEY_FILE, extractServiceKey(readFileSync(from, "utf8")));
    console.log("service account key copied to .build-cache/gcs/key.json");
  }

  const url = publicUrl(bucket, prefix, "version.json");
  const before = existsSync(BUILTIN) ? readFileSync(BUILTIN, "utf8") : "";
  const after = setUpdateUrl(before, url);
  if (after !== before) {
    writeFileSync(BUILTIN, after);
    console.log("UPDATE_URL written to BuiltinKeys.java (gitignored): rebuild the APK before publishing");
  } else {
    console.log("BuiltinKeys.java already has this UPDATE_URL");
  }
  writeFileSync(join(UPDATE, "link.txt"), publicUrl(bucket, prefix, "index.html") + "\n");
  console.log("address of the page written to .build-cache/update/link.txt");
}

/** Every check that needs no network; returns what would be published. */
function inspect(apkArg, flags) {
  const { bucket, prefix } = config();
  const versionName = /^VERSION_NAME="(.*)"/m.exec(readFileSync(join(ROOT, "build_apk.sh"), "utf8"))[1];
  const apkPath = resolve(apkArg || join(ROOT, "dist", `rfid-tem-check-${versionName}.apk`));
  if (!existsSync(apkPath)) fail("no such APK: " + apkPath);
  const apk = readFileSync(apkPath);

  const aapt2 = tool(/^aapt2$/, "aapt2.exe", "aapt2");
  const java = tool(/^jdk17-tmp$/, join("bin", "java.exe"), "java");
  const badge = parseBadging(execFileSync(aapt2, ["dump", "badging", apkPath], { encoding: "utf8", maxBuffer: 1 << 24 }));
  if (badge.package !== PACKAGE) fail("the APK is " + badge.package + ", not " + PACKAGE);
  const cert = /cert-sha256=([0-9a-f]{64})/.exec(
    execFileSync(java, ["-cp", jar(/^apksig-.*\.jar$/), join(ROOT, "tools", "ApkCert.java"), apkPath], { encoding: "utf8" }));
  if (cert === null || cert[1] !== RELEASE_CERT) fail("the APK is not signed with the release key: PDAs could not install it over the app");

  const dex = zipEntry(apk, "classes.dex");
  const versionUrl = publicUrl(bucket, prefix, "version.json");
  if (!dexHasText(dex, versionUrl)) {
    fail('this APK was not built with the folder\'s UPDATE_URL: it could never report a newer version. Run "prepare", rebuild, try again');
  }
  const keyed = dexHasNwKey(dex);
  if (keyed && !flags.withKey) {
    fail("this APK carries the Nextwaves key (BuiltinKeys.NW_KEY). Publishing it puts the key where anyone who finds "
      + "the file can read it. Pass --with-key only when that was decided (docs/HANDOFF.md, Đăng APK)");
  }

  const info = {
    versionName: badge.versionName, versionCode: badge.versionCode,
    apk: apkObjectName(badge.versionName, badge.versionCode), sha256: sha256(apk), size: apk.length,
    published: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10),
    notes: changelogNotes(readFileSync(join(ROOT, "CHANGELOG.md"), "utf8"), badge.versionName),
  };
  const page = renderPage(readFileSync(join(ROOT, "tools", "update_page.html"), "utf8"), info);
  const preview = join(UPDATE, "preview");
  mkdirSync(preview, { recursive: true });
  writeFileSync(join(preview, "index.html"), page);
  writeFileSync(join(preview, "version.json"), versionJson(info));
  console.log(`APK ${info.versionName} (${info.versionCode}), ${info.size} bytes, release key ok, `
    + (keyed ? "CARRIES the Nextwaves key" : "no Nextwaves key inside"));
  console.log("sha256 " + info.sha256);
  console.log("preview of the page: .build-cache/update/preview/index.html");
  return { bucket, prefix, apk, info, page, java };
}

async function accessToken() {
  if (!existsSync(KEY_FILE)) fail("no .build-cache/gcs/key.json: run prepare --key-from <file>");
  const key = JSON.parse(readFileSync(KEY_FILE, "utf8"));
  const res = await fetch(TOKEN_URI, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: tokenAssertion(key, Math.floor(Date.now() / 1000)) }),
  });
  if (!res.ok) fail("Google refused the service account key (HTTP " + res.status + ")");
  return (await res.json()).access_token;
}

async function permissions(bucket, token) {
  const wanted = ["storage.objects.create", "storage.objects.delete", "storage.objects.get"];
  const q = wanted.map((p) => "permissions=" + p).join("&");
  const res = await fetch(`${GCS}/storage/v1/b/${bucket}/iam/testPermissions?${q}`, { headers: { Authorization: "Bearer " + token } });
  if (!res.ok) fail("cannot ask the bucket for permissions (HTTP " + res.status + ")");
  const have = (await res.json()).permissions || [];
  return { have, missing: wanted.filter((p) => !have.includes(p)) };
}

async function upload(bucket, token, name, bytes, contentType, cacheControl, onlyIfNew) {
  const boundary = "rfid" + randomBytes(12).toString("hex");
  const url = `${GCS}/upload/storage/v1/b/${bucket}/o?uploadType=multipart` + (onlyIfNew ? "&ifGenerationMatch=0" : "");
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "multipart/related; boundary=" + boundary },
    body: multipartBody({ name, contentType, cacheControl }, bytes, boundary),
  });
  return res.status;
}

async function fetchPublic(url) {
  const res = await fetch(url + "?t=" + Date.now(), { cache: "no-store" });
  return { status: res.status, type: res.headers.get("content-type") || "", cache: res.headers.get("cache-control") || "",
    bytes: res.ok ? Buffer.from(await res.arrayBuffer()) : Buffer.alloc(0) };
}

async function publish(apkArg, flags) {
  const { bucket, prefix, apk, info, page, java } = inspect(apkArg, flags);
  const at = (file) => publicUrl(bucket, prefix, file);

  const now = await fetchPublic(at("version.json"));
  let current = null;
  if (now.status === 200) {
    try { current = JSON.parse(now.bytes.toString("utf8")); } catch { fail("the folder's version.json is not JSON"); }
  } else if (now.status !== 404 && now.status !== 403) {
    fail("cannot read the folder's version.json (HTTP " + now.status + ")");
  }
  const why = refusal(current, info, flags.force);
  if (why !== null) fail(why);

  const token = await accessToken();
  const perm = await permissions(bucket, token);
  if (perm.missing.length > 0) fail("the service account lacks " + perm.missing.join(", ") + " on the bucket");

  // 1. The APK, under a name that includes the version, and only if that name is free.
  let status = await upload(bucket, token, prefix + info.apk, apk, APK_TYPE, APK_CACHE, !flags.force);
  if (status === 412) console.log("an APK with this name is already there: checking that it is this one");
  else if (status !== 200) fail("upload of the APK failed (HTTP " + status + ")");
  const served = await fetchPublic(at(info.apk));
  if (served.status !== 200 || sha256(served.bytes) !== info.sha256) {
    fail("the APK the folder serves is not this file (HTTP " + served.status + "); the page was not changed");
  }
  // Checked before the page changes: a PDA browser only offers to install this content type.
  if (!served.type.startsWith(APK_TYPE)) fail("the APK is served as " + served.type + "; the page was not changed");
  if (flags.force && current !== null && current.versionCode === info.versionCode && current.sha256 !== info.sha256) {
    console.log("note: the APK of this version was replaced; caches may serve the old file for up to an hour");
  }
  console.log("APK uploaded and read back: same sha256");

  // 2. The page, then the version file: the app starts announcing the version once that is there.
  status = await upload(bucket, token, prefix + "index.html", Buffer.from(page, "utf8"), "text/html; charset=utf-8", NO_CACHE, false);
  if (status !== 200) fail("upload of index.html failed (HTTP " + status + ")");
  status = await upload(bucket, token, prefix + "version.json", Buffer.from(versionJson(info), "utf8"), "application/json; charset=utf-8", NO_CACHE, false);
  if (status !== 200) fail("upload of version.json failed (HTTP " + status + ")");

  const checks = [
    ["index.html", await fetchPublic(at("index.html")), sha256(Buffer.from(page, "utf8")), "text/html"],
    ["version.json", await fetchPublic(at("version.json")), sha256(Buffer.from(versionJson(info), "utf8")), "application/json"],
  ];
  for (const [name, got, want, type] of checks) {
    if (got.status !== 200 || sha256(got.bytes) !== want) fail(name + " is not served as uploaded (HTTP " + got.status + ")");
    if (!got.type.startsWith(type) || !got.cache.includes("no-cache")) fail(name + " has the wrong headers: " + got.type + " / " + got.cache);
  }
  console.log("page and version file uploaded and read back");

  writeFileSync(join(UPDATE, "link.txt"), at("index.html") + "\n");
  execFileSync(java, ["-cp", jar(/^zxing-core-.*\.jar$/), join(ROOT, "tools", "QrPng.java"), join(UPDATE, "link.txt"), join(UPDATE, "update-qr.png"), "12"], { stdio: "inherit" });
  writeFileSync(join(UPDATE, "update-qr.html"), sheet(info));
  console.log(`published ${info.versionName} (${info.versionCode}).`);
  console.log("link: .build-cache/update/link.txt   QR: .build-cache/update/update-qr.png   sheet to print: .build-cache/update/update-qr.html");
}

/** A sheet to print and hang in the warehouse: the QR and what to do with it. Local file only. */
function sheet(info) {
  return `<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8"><title>Cập nhật RFID Tem Check</title>
<style>
  body { font: 18px/1.5 "Segoe UI", Arial, sans-serif; color: #111; text-align: center; margin: 24px; }
  h1 { font-size: 34px; margin: 0 0 4px; } img { width: 320px; height: 320px; image-rendering: pixelated; }
  ol { display: inline-block; text-align: left; margin: 8px 0 0; } p { margin: 6px 0; }
</style></head><body>
<h1>Cập nhật app RFID Tem Check</h1>
<p>Quét mã này bằng PDA (trong app từ bản 1.6.0, hoặc bằng app quét mã / camera của máy)</p>
<img src="update-qr.png" alt="QR trang tải">
<ol>
  <li>Quét mã, trang tải mở trong trình duyệt.</li>
  <li>Bấm <b>Tải bản cài đặt</b>, tải xong thì mở file.</li>
  <li>Bấm <b>Cập nhật</b>. Dữ liệu, khóa API và kho đã chọn giữ nguyên.</li>
</ol>
<p>Mã này dùng cho mọi bản sau. Bản khi in: ${escapeHtml(info.versionName)}.</p>
</body></html>
`;
}

async function main(argv) {
  const [command, ...rest] = argv;
  const flags = { withKey: rest.includes("--with-key"), force: rest.includes("--force") };
  const valueOf = new Set(["--bucket", "--key-from"]);
  const known = new Set(["--with-key", "--force", ...valueOf]);
  const positional = [];
  for (let i = 0; i < rest.length; i++) {
    if (valueOf.has(rest[i])) i++;
    else if (rest[i].startsWith("--")) { if (!known.has(rest[i])) fail("unknown option " + rest[i]); }
    else positional.push(rest[i]);
  }
  // A mistyped path must stop the run, not fall back to the default APK.
  if (positional.length > (command === "prepare" ? 0 : 1)) fail("unexpected argument " + positional[positional.length - 1]);
  const apkArg = positional[0];
  if (apkArg !== undefined && !apkArg.toLowerCase().endsWith(".apk")) fail("not an APK: " + apkArg);
  if (command === "prepare") return prepare(rest);
  if (command === "check") return void inspect(apkArg, { ...flags, withKey: true });
  if (command === "publish") return publish(apkArg, flags);
  console.error("usage: node tools/publish_apk.mjs prepare --bucket <name> [--key-from <file>] | check [apk] | publish [apk] [--with-key] [--force]");
  process.exit(2);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((e) => fail(e && e.message ? e.message : String(e)));
}
