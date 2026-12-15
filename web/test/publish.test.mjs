// Tests for tools/publish_apk.mjs (the script that puts the PDA app's APK and its download page
// on Cloud Storage). Only the pure parts: nothing here touches the network or a real key.

import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createVerify } from "node:crypto";
import { deflateRawSync } from "node:zlib";
import { readFileSync } from "node:fs";

import * as P from "../../tools/publish_apk.mjs";

const read = (path) => readFileSync(new URL("../../" + path, import.meta.url), "utf8");

const INFO = {
  versionName: "1.6.0", versionCode: 10, apk: "rfid-tem-check-1.6.0-10.apk",
  sha256: "ab".repeat(32), size: 1992294, published: "2026-12-15",
  notes: ["Quét ra **KHÔNG DÁN TEM** <mới>", "Dòng `Có bản mới` & nút tải"],
};

test("publish: names and addresses", () => {
  assert.equal(P.apkObjectName("1.6.0", 10), "rfid-tem-check-1.6.0-10.apk");
  assert.equal(P.newPrefix("0123456789ab"), "public-docs/rfid-tem-check-0123456789ab/");
  assert.throws(() => P.newPrefix("0123"), /12 hex/);
  assert.throws(() => P.newPrefix("0123456789AB"), /12 hex/);
  assert.equal(P.validPrefix("public-docs/rfid-tem-check-0123456789ab/"), true);
  for (const bad of ["", "public-docs/", "public-docs/rfid-tem-check-0123456789ab", "public-docs/other-0123456789ab/",
    "public-docs/rfid-tem-check-0123456789ab/../x/", "/public-docs/rfid-tem-check-0123456789ab/"]) {
    assert.equal(P.validPrefix(bad), false, bad);
  }
  assert.equal(P.validBucket("my-bucket.1"), true);
  for (const bad of ["", "a", "My-Bucket", "a/b", "a b", "-ab", "ab-", "a?b"]) assert.equal(P.validBucket(bad), false, bad);
  assert.equal(P.publicUrl("b-1", "public-docs/rfid-tem-check-0123456789ab/", "version.json"),
    "https://storage.googleapis.com/b-1/public-docs/rfid-tem-check-0123456789ab/version.json");
});

test("publish: what is new comes from CHANGELOG.md", () => {
  const log = "# T\n\n## 1.6.0 (15/12/2026)\n\n- Một\n  dòng nối\n- Hai\n\nGhi chú không phải mục.\n\n## 1.5.0 (01/12/2026)\n\n- Cũ\n## 1.6.0-beta\n- Khác\n";
  assert.deepEqual(P.changelogNotes(log, "1.6.0"), ["Một dòng nối", "Hai"]);
  assert.deepEqual(P.changelogNotes(log.replace(/\n/g, "\r\n"), "1.5.0"), ["Cũ"]);
  assert.deepEqual(P.changelogNotes(log, "1.6.0-beta"), ["Khác"]);
  assert.throws(() => P.changelogNotes(log, "1.6"), /no "## 1\.6" section/);
  assert.throws(() => P.changelogNotes("## 2.0.0\n\nchưa có gì\n", "2.0.0"), /2\.0\.0/);
});

test("publish: the repo's CHANGELOG.md has notes for the version being built", () => {
  const version = /^VERSION_NAME="(.*)"/m.exec(read("build_apk.sh"))[1];
  const notes = P.changelogNotes(read("CHANGELOG.md"), version);
  assert.ok(notes.length >= 1);
  for (const n of notes) assert.ok(n.length > 10 && !n.includes("\n"), n);
});

test("publish: the page is filled in and escaped", () => {
  const page = P.renderPage(read("tools/update_page.html"), INFO);
  assert.equal(/\{\{|\}\}/.test(page), false, "no placeholder left");
  assert.ok(page.includes('<a class="get" href="rfid-tem-check-1.6.0-10.apk">'));
  assert.ok(page.includes("Đăng ngày 15/12/2026 · 1,9 MB · mã bản 10"));
  assert.ok(page.includes("<li>Quét ra <b>KHÔNG DÁN TEM</b> &lt;mới&gt;</li>"));
  assert.ok(page.includes("<li>Dòng <code>Có bản mới</code> &amp; nút tải</li>"));
  assert.ok(page.includes("ab".repeat(32)));
  assert.ok(page.includes('<meta name="robots" content="noindex, nofollow">'));
  // The page is public: it names no bucket, no key, no address but the APK next to it.
  assert.equal(/https?:\/\//.test(page), false);
  assert.throws(() => P.renderPage("{{NOPE}}", INFO), /unknown placeholder/);
  assert.equal(P.dateLabel("2027-01-02"), "02/01/2027");
  assert.throws(() => P.dateLabel("02/01/2027"), /yyyy-mm-dd/);
});

test("publish: version.json is what the app reads", () => {
  const text = P.versionJson(INFO);
  assert.ok(text.endsWith("}\n"));
  const o = JSON.parse(text);
  assert.deepEqual(Object.keys(o), ["versionCode", "versionName", "apk", "sha256", "size", "published", "notes"]);
  assert.equal(o.versionCode, 10);
  assert.equal(o.versionName, "1.6.0");
  // UpdateInfo.parse takes a whole number written without a fraction.
  assert.ok(/"versionCode": 10,/.test(text));
  assert.throws(() => P.versionJson({ ...INFO, versionCode: 10.5 }), /versionCode/);
  assert.throws(() => P.versionJson({ ...INFO, versionCode: 0 }), /versionCode/);
  assert.throws(() => P.versionJson({ ...INFO, versionName: "1.6.0 <b>" }), /versionName/);
});

test("publish: reads the version of an APK from aapt2", () => {
  const out = "package: name='com.buymed.rfidtag' versionCode='10' versionName='1.6.0' platformBuildVersionName='14'\nsdkVersion:'21'\n";
  assert.deepEqual(P.parseBadging(out), { package: "com.buymed.rfidtag", versionCode: 10, versionName: "1.6.0" });
  assert.throws(() => P.parseBadging("ERROR: no such file"), /no package line/);
});

test("publish: UPDATE_URL goes into the local BuiltinKeys.java", () => {
  const url = "https://storage.googleapis.com/b-1/public-docs/rfid-tem-check-0123456789ab/version.json";
  const fresh = P.setUpdateUrl("", url);
  assert.ok(fresh.includes("public final class BuiltinKeys {"));
  assert.ok(fresh.includes('public static final String NW_KEY = "";'));
  assert.ok(fresh.includes(`public static final String UPDATE_URL = "${url}";`));

  const old = 'package com.buymed.rfidtag;\n\npublic final class BuiltinKeys {\n    public static final String NW_KEY = "k:s";\n}\n';
  const added = P.setUpdateUrl(old, url);
  assert.ok(added.includes('public static final String NW_KEY = "k:s";'), "the key is kept");
  assert.ok(added.includes(`    public static final String UPDATE_URL = "${url}";\n}\n`));
  assert.equal(P.setUpdateUrl(added, url), added, "same address: nothing changes");

  const other = url.replace("0123456789ab", "ba9876543210");
  const moved = P.setUpdateUrl(added, other);
  assert.equal(moved.split("UPDATE_URL =").length, 2, "replaced, not added twice");
  assert.ok(moved.includes(other) && !moved.includes(url));

  for (const bad of ["http://x/version.json", "https://x/y.json", 'https://x/"/version.json', "https://x/a b/version.json"]) {
    assert.throws(() => P.setUpdateUrl(old, bad), /https address of version\.json/, bad);
  }
  assert.throws(() => P.setUpdateUrl("no brace", url), /closing brace/);
});

/** A tiny zip with one stored and one deflated entry. */
function zipOf(entries) {
  const locals = [], central = [];
  let offset = 0;
  for (const [name, data, deflate] of entries) {
    const body = deflate ? deflateRawSync(data) : data;
    const n = Buffer.from(name, "utf8");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(n.length, 26);
    locals.push(local, n, body);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(deflate ? 8 : 0, 10);
    dir.writeUInt32LE(body.length, 20);
    dir.writeUInt32LE(data.length, 24);
    dir.writeUInt16LE(n.length, 28);
    dir.writeUInt32LE(offset, 42);
    central.push(dir, n);
    offset += 30 + n.length + body.length;
  }
  const dirBytes = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dirBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dirBytes, end]);
}

test("publish: looks inside the APK's classes.dex", () => {
  const url = "https://storage.googleapis.com/b-1/public-docs/rfid-tem-check-0123456789ab/version.json";
  const keyed = Buffer.from("dex\n035\0....nwc_pk_abc:nwc_sk_def...." + url + "....".repeat(50), "latin1");
  const plain = Buffer.from("dex\n035\0....no key here...." + "....".repeat(50), "latin1");
  const zip = zipOf([["AndroidManifest.xml", Buffer.from("<manifest/>"), false], ["classes.dex", keyed, true], ["assets/a.dat", plain, false]]);
  assert.deepEqual(P.zipEntry(zip, "classes.dex"), keyed);
  assert.deepEqual(P.zipEntry(zip, "assets/a.dat"), plain);
  assert.throws(() => P.zipEntry(zip, "classes2.dex"), /not in the zip/);
  assert.throws(() => P.zipEntry(Buffer.from("not a zip at all, just some text here"), "x"), /not a zip/);
  assert.equal(P.dexHasNwKey(keyed), true);
  assert.equal(P.dexHasNwKey(plain), false);
  assert.equal(P.dexHasText(keyed, url), true);
  assert.equal(P.dexHasText(plain, url), false);
});

test("publish: finds the service account key inside a hand-over note", () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  const key = { type: "service_account", project_id: "p", private_key: pem, client_email: "sa@p.iam.gserviceaccount.com", token_uri: P.TOKEN_URI };
  const note = "gcs.tar\0\0\0 0000644 {not json}\nGCP_PROJECT_ID=p\n" + JSON.stringify(key, null, 2) + "\nBUCKET=https://example.com/b {x}\n";
  const out = JSON.parse(P.extractServiceKey(note));
  assert.equal(out.client_email, key.client_email);
  assert.equal(out.private_key, pem);
  assert.throws(() => P.extractServiceKey("GCP_PROJECT_ID=p\nno key here {\"type\":\"user\"}\n"), /no service account key/);
  assert.throws(() => P.extractServiceKey(""), /no service account key/);
  // A file that starts with a brace and is another kind of key, or cut off: an answer, not a hang.
  assert.throws(() => P.extractServiceKey('{"type":"authorized_user","client_id":"x"}'), /no service account key/);
  assert.throws(() => P.extractServiceKey('{"type":"service_account","private_key":"'), /no service account key/);

  // The token request is signed with that key, asks for object access only, and goes to Google.
  const jwt = P.tokenAssertion(out, 1800000000);
  const [h, c, s] = jwt.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url")), { alg: "RS256", typ: "JWT" });
  const claim = JSON.parse(Buffer.from(c, "base64url"));
  assert.deepEqual(claim, { iss: key.client_email, scope: "https://www.googleapis.com/auth/devstorage.read_write",
    aud: "https://oauth2.googleapis.com/token", iat: 1800000000, exp: 1800000600 });
  assert.equal(createVerify("RSA-SHA256").update(h + "." + c).verify(privateKey, Buffer.from(s, "base64url")), true);
  assert.throws(() => P.tokenAssertion({ ...out, token_uri: "https://evil.example/token" }, 1), /token_uri/);
});

test("publish: upload body and the rules for replacing a version", () => {
  const body = P.multipartBody({ name: "a/b.json", contentType: "application/json", cacheControl: P.NO_CACHE }, Buffer.from("{}"), "BOUND").toString("utf8");
  assert.equal(body, '--BOUND\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'
    + '{"name":"a/b.json","contentType":"application/json","cacheControl":"no-cache, max-age=0"}\r\n'
    + "--BOUND\r\nContent-Type: application/json\r\n\r\n{}\r\n--BOUND--\r\n");
  assert.equal(P.sha256(Buffer.from("abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");

  assert.equal(P.refusal(null, INFO, false), null, "first publication");
  assert.equal(P.refusal({ versionCode: 9, versionName: "1.5.0", sha256: "x" }, INFO, false), null, "a newer version");
  assert.equal(P.refusal({ versionCode: 10, versionName: "1.6.0", sha256: INFO.sha256 }, INFO, false), null, "the same file again");
  assert.match(P.refusal({ versionCode: 11, versionName: "1.7.0", sha256: "x" }, INFO, false), /newer than this APK/);
  assert.match(P.refusal({ versionCode: 11, versionName: "1.7.0", sha256: "x" }, INFO, true), /newer than this APK/, "never downgraded, even forced");
  assert.match(P.refusal({ versionCode: 10, versionName: "1.6.0", sha256: "other" }, INFO, false), /already published with other bytes/);
  assert.equal(P.refusal({ versionCode: 10, versionName: "1.6.0", sha256: "other" }, INFO, true), null);
});

test("publish: the script and the page hold no bucket, link or key", () => {
  for (const path of ["tools/publish_apk.mjs", "tools/update_page.html", "CHANGELOG.md", "tools/QrPng.java", "tools/ApkCert.java"]) {
    const text = read(path);
    assert.equal(/rfid-tem-check-[0-9a-f]{12}/.test(text), false, path + " names a published folder");
    assert.equal(/nwc_sk_[0-9A-Za-z]/.test(text), false, path + " holds a Nextwaves key");
    assert.equal(/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text), false, path + " holds a private key");
    assert.equal(/ck_u_[0-9A-Za-z]/.test(text), false, path + " holds a Circa key");
    assert.equal(/storage\.googleapis\.com\/[a-z0-9][a-z0-9._-]+\/public-docs/.test(text), false, path + " names the bucket");
  }
});
