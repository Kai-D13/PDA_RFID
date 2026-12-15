// Tests for tools/no_rfid_sync.mjs (the hourly job that copies the product ids of the user's Google
// Sheet into web/data/no-rfid.json) and for the workflow that runs it. Nothing here touches the
// network or the real sheet: fetch is replaced by a stand-in.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";

import * as S from "../../tools/no_rfid_sync.mjs";
import { plan } from "../../tools/no_rfid_update.mjs";

const read = (path) => readFileSync(new URL("../../" + path, import.meta.url), "utf8");

// Not a real spreadsheet: 44 characters of the alphabet a sheet id uses.
const ID = "Abc_def-" + "0123456789".repeat(3) + "XyZ_-9";
const BASE = "https://docs.google.com/spreadsheets/d/" + ID;

test("sync: the export address of a sheet link", () => {
  const want = BASE + "/export?format=csv&gid=123456789";
  assert.equal(S.sheetCsvUrl(BASE + "/edit?gid=123456789#gid=123456789"), want);
  assert.equal(S.sheetCsvUrl("  " + BASE + "/edit#gid=123456789\n"), want);
  assert.equal(S.sheetCsvUrl(BASE + "/edit?usp=sharing&gid=123456789"), want);
  assert.equal(S.sheetCsvUrl(BASE + "/export?format=csv&gid=123456789"), want);
  assert.equal(S.sheetCsvUrl(BASE + "/htmlview#gid=123456789&range=A1"), want);
  // The address bar of someone signed in to several Google accounts.
  assert.equal(S.sheetCsvUrl(BASE.replace("/spreadsheets/d/", "/spreadsheets/u/0/d/") + "/edit?gid=123456789#gid=123456789"), want);
  // The tab that is open (the hash) wins over the one the link was first made for.
  assert.equal(S.sheetCsvUrl(BASE + "/edit?gid=1#gid=22"), BASE + "/export?format=csv&gid=22");
  assert.equal(S.sheetCsvUrl(BASE + "/edit?gid=0"), BASE + "/export?format=csv&gid=0");
});

test("sync: a link that does not name the tab is refused (it would read the first tab)", () => {
  for (const link of [BASE, BASE + "/edit", BASE + "/edit?usp=sharing", BASE + "/edit#gid=abc", BASE + "/edit?gid=abc", BASE + "/edit?gid="]) {
    assert.throws(() => S.sheetCsvUrl(link), /no tab number/, link);
  }
});

test("sync: links that are not a Google Sheet are refused, without quoting them", () => {
  const bad = [
    "", "not a link", "http://docs.google.com/spreadsheets/d/" + ID + "/edit",
    "https://docs.google.com.evil.example/spreadsheets/d/" + ID + "/edit",
    "https://evil.example/spreadsheets/d/" + ID + "/edit",
    "https://docs.google.com/document/d/" + ID + "/edit",
    "https://docs.google.com/spreadsheets/d/short/edit",
    "https://docs.google.com/spreadsheets/u/0/",
    "https://docs.google.com/spreadsheets/d/e/2PACX-short/pubhtml?gid=1",
    // Two links pasted into the secret, one per line.
    BASE + "/edit?gid=1\n" + BASE + "/edit?gid=2",
    BASE + "/edit?gid=1 x",
  ];
  for (const link of bad) {
    assert.throws(() => S.sheetCsvUrl(link), (e) => {
      assert.ok(!String(e.message).includes(ID), "the message quotes the link: " + e.message);
      return true;
    }, link);
  }
});

test("sync: CSV cells with commas, quotes and line breaks", () => {
  assert.deepEqual(S.parseCsv("a,b\r\n1,2\r\n"), [["a", "b"], ["1", "2"]]);
  assert.deepEqual(S.parseCsv("a,b\n1,2"), [["a", "b"], ["1", "2"]]);
  assert.deepEqual(S.parseCsv("\uFEFFid,name\n7,\"Kẹo, hộp 10\"\n"), [["id", "name"], ["7", "Kẹo, hộp 10"]]);
  assert.deepEqual(S.parseCsv("id,name\n7,\"hai\ndòng\"\n8,\"có \"\"nháy\"\"\"\n"),
    [["id", "name"], ["7", "hai\ndòng"], ["8", "có \"nháy\""]]);
  assert.deepEqual(S.parseCsv("a,,c\n,,\n"), [["a", "", "c"], ["", "", ""]]);
  assert.deepEqual(S.parseCsv(""), []);
  assert.throws(() => S.parseCsv("id,name\n7,\"cut short"), /quoted cell/);
});

test("sync: ids come from the product_id column, wherever it is", () => {
  assert.deepEqual(S.idsFromCsv("product_id,product_name\n5984,Kẹo\n16731,\"Quà, tặng\"\n"), [5984, 16731]);
  assert.deepEqual(S.idsFromCsv("stt,Product_ID ,ten\n1, 5984 ,a\n2,16731,b\n"), [5984, 16731]);
  // A name that spans two lines is still one row; repeats are kept (the caller counts them once).
  assert.deepEqual(S.idsFromCsv("product_id,product_name\n7,\"hai\ndòng\"\n7,x\n9,y\n"), [7, 7, 9]);
  // Rows with nothing in them are skipped, also at the end.
  assert.deepEqual(S.idsFromCsv("product_id,product_name\n7,a\n,\n\n9,b\n,\n"), [7, 9]);
  assert.deepEqual(S.idsFromCsv("product_id\n9999999999\n1\n"), [9999999999, 1]);
});

test("sync: a sheet that is not a clean list stops the run", () => {
  assert.throws(() => S.idsFromCsv(""), /empty/);
  assert.throws(() => S.idsFromCsv("id,name\n7,a\n"), /no "product_id" column/);
  assert.throws(() => S.idsFromCsv("product_id,product_id\n7,8\n"), /more than one/);
  assert.throws(() => S.idsFromCsv("product_id,product_name\n"), /no product id/);
  assert.throws(() => S.idsFromCsv("product_id,product_name\n,\n"), /no product id/);
  assert.throws(() => S.idsFromCsv("x".repeat(S.MAX_CSV_CHARS + 1)), /too large/);
  // The header is only looked for in the first row.
  assert.throws(() => S.idsFromCsv("Danh sách\nproduct_id\n7\n"), /no "product_id" column/);
});

test("sync: a row that is not a product id is named by number only", () => {
  const SECRET_NAME = "Tên sản phẩm nội bộ";
  const bad = ["abc", "7a", "1,178", "1.0", "-5", "0", "12345678901", "1e3", " 7 8 ", SECRET_NAME];
  for (const cell of bad) {
    const csv = "product_id,product_name\n5984,ok\n\"" + cell + "\"," + SECRET_NAME + "\n";
    assert.throws(() => S.idsFromCsv(csv), (e) => {
      assert.match(e.message, /^row 3 of the sheet: the product_id cell is not a product id$/, cell);
      assert.ok(!e.message.includes(SECRET_NAME), "the message quotes the sheet: " + e.message);
      return true;
    }, cell);
  }
  // A name without an id: the product would silently be missing from the list.
  assert.throws(() => S.idsFromCsv("product_id,product_name\n5984,ok\n," + SECRET_NAME + "\n"), /row 3 of the sheet has no product id$/);
});

test("sync: a change that looks like an accident is not applied", () => {
  // 55 products: at most 11 may leave in one run, at most 100 may join.
  assert.equal(S.tooBig(55, 1, 0), "");
  assert.equal(S.tooBig(55, 0, 11), "");
  assert.match(S.tooBig(55, 0, 12), /12 of 55 products would leave/);
  assert.match(S.tooBig(55, 3, 55), /would leave/);
  assert.equal(S.tooBig(55, 100, 0), "");
  assert.match(S.tooBig(55, 101, 0), /101 products would join/);
  // A short list may still lose a few.
  assert.equal(S.tooBig(8, 0, 5), "");
  assert.match(S.tooBig(8, 0, 6), /would leave/);
  // The first list ever has no size to compare with.
  assert.equal(S.tooBig(0, 500, 0), "");
});

test("sync: the plan for a sheet against the list in the repository", () => {
  const current = { rev: 4, updated: "2026-12-15", count: 3, ids: new Set([5, 7, 9]) };
  const same = plan(current, S.idsFromCsv("product_id\n9\n7\n5\n7\n"));
  assert.equal(same.changed, false);
  assert.equal(same.repeated, 1);
  const moved = plan(current, S.idsFromCsv("product_id\n9\n7\n11\n3\n"));
  assert.equal(moved.changed, true);
  assert.deepEqual(moved.added, [3, 11]);
  assert.deepEqual(moved.removed, [5]);
  assert.deepEqual([...moved.next].sort((a, b) => a - b), [3, 7, 9, 11]);
  assert.equal(plan(null, [1]).changed, true);
});

function reply(status, type, body) {
  return { status, headers: { get: (k) => (k.toLowerCase() === "content-type" ? type : null) }, text: async () => body };
}

test("sync: reading the sheet", async () => {
  const url = S.sheetCsvUrl(BASE + "/edit?gid=5");
  let asked = null;
  const ok = await S.fetchCsv(url, async (u, opts) => { asked = { u, opts }; return reply(200, "text/csv; charset=utf-8", "product_id\n7\n"); }, 0);
  assert.equal(ok, "product_id\n7\n");
  assert.equal(asked.u, url);
  assert.equal(asked.opts.redirect, "follow");
  assert.equal(asked.opts.cache, "no-store");
});

test("sync: a sheet that cannot be read fails without printing its address", async () => {
  const url = S.sheetCsvUrl(BASE + "/edit?gid=5");
  const cases = [
    [async () => reply(404, "text/html", "x"), /HTTP 404/],
    [async () => reply(401, "text/html", "x"), /HTTP 401/],
    // What a sheet that is no longer shared answers after the redirect: a sign-in page.
    [async () => reply(200, "text/html; charset=utf-8", "<html>Sign in</html>"), /did not answer with CSV/],
    [async () => reply(200, "", "product_id\n7\n"), /did not answer with CSV/],
    [async () => reply(200, "text/csv", "x".repeat(S.MAX_CSV_CHARS + 1)), /too large/],
    [async () => reply(503, "text/html", "x"), /HTTP 503/],
    // The answer is cut while it is being read.
    [async () => ({ status: 200, headers: { get: () => "text/csv" }, text: async () => { throw new TypeError("terminated " + url); } }), /could not be reached \(TypeError\)/],
    [async () => { const e = new TypeError("fetch failed for " + url); throw e; }, /could not be reached \(TypeError\)/],
    [async () => { const e = new Error("timeout " + url); e.name = "TimeoutError"; throw e; }, /could not be reached \(TimeoutError\)/],
  ];
  for (const [impl, want] of cases) {
    await assert.rejects(S.fetchCsv(url, impl, 0), (e) => {
      assert.match(e.message, want);
      assert.ok(!e.message.includes(ID) && !e.message.includes("docs.google.com"), "the message quotes the address: " + e.message);
      return true;
    });
  }
});

test("sync: a hiccup is tried again, a refusal is not", async () => {
  const url = S.sheetCsvUrl(BASE + "/edit?gid=5");
  const run = async (answers) => {
    let calls = 0;
    const impl = async () => {
      const a = answers[Math.min(calls, answers.length - 1)];
      calls++;
      if (a instanceof Error) throw a;
      return a;
    };
    let result;
    try {
      result = await S.fetchCsv(url, impl, 0);
    } catch (e) {
      result = e;
    }
    return { calls, result };
  };
  const good = reply(200, "text/csv", "product_id\n7\n");
  assert.deepEqual(await run([new TypeError("x"), reply(502, "", ""), good]), { calls: 3, result: "product_id\n7\n" });
  assert.deepEqual(await run([reply(429, "", ""), good]), { calls: 2, result: "product_id\n7\n" });
  assert.equal((await run([new TypeError("x")])).calls, S.FETCH_ATTEMPTS);
  assert.equal((await run([reply(500, "", "")])).calls, S.FETCH_ATTEMPTS);
  // Not shared any more, not found, a sign-in page: asking again would not help.
  assert.equal((await run([reply(404, "", ""), good])).calls, 1);
  assert.equal((await run([reply(401, "", ""), good])).calls, 1);
  assert.equal((await run([reply(200, "text/html", "<html>"), good])).calls, 1);
});

// ---- the repository must not name the spreadsheet ----

function filesUnder(dir, out) {
  for (const name of readdirSync(new URL("../../" + dir, import.meta.url))) {
    const rel = dir + "/" + name;
    if (statSync(new URL("../../" + rel, import.meta.url)).isDirectory()) filesUnder(rel, out);
    else out.push(rel);
  }
  return out;
}

test("sync: no file of the repository carries a spreadsheet address", () => {
  const files = ["CLAUDE.md", "README.md", "CHANGELOG.md"]
    .concat(filesUnder("tools", []), filesUnder(".github", []), filesUnder("docs", []), filesUnder("web/js", []), filesUnder("web/data", []), filesUnder("web/test", []))
    .filter((f) => /\.(md|mjs|js|json|yml|yaml|sh|html|java|py|txt)$/.test(f));
  assert.ok(files.includes("tools/no_rfid_sync.mjs") && files.includes(".github/workflows/no-rfid-sync.yml"));
  for (const f of files) {
    assert.doesNotMatch(read(f), /spreadsheets\/(u\/\d+\/)?d\/[A-Za-z0-9_-]{20,}/, f + " names a spreadsheet");
  }
});

test("sync: the workflow", () => {
  const y = read(".github/workflows/no-rfid-sync.yml");
  assert.match(y, /schedule:\s*\n\s*- cron: '\d{1,2} \* \* \* \*'/, "runs every hour");
  assert.match(y, /workflow_dispatch:/);
  // The link reaches the script only as a secret in the environment, never on a command line.
  assert.match(y, /NO_RFID_SHEET_URL: \$\{\{ secrets\.NO_RFID_SHEET_URL \}\}/);
  assert.equal(y.split("secrets.").length - 1, 1, "one use of a secret");
  for (const line of y.split("\n")) {
    if (/^\s*#/.test(line)) continue;
    assert.ok(!/\$\{\{[^}]*\}\}/.test(line) || /^\s*[A-Za-z_-]+: |^\s*if: /.test(line), "an expression inside a script line: " + line);
  }
  assert.match(y, /contents: write/);
  assert.match(y, /actions: write/);
  // Only the list is committed, after the same tests the site runs, and the site is published after.
  assert.match(y, /git add web\/data\/no-rfid\.json\n/);
  assert.doesNotMatch(y, /git add (-A|\.|--all)/);
  assert.ok(y.indexOf("node --test web/test/*.test.mjs") < y.indexOf("git commit"), "tests run before the commit");
  assert.ok(y.indexOf("git push") < y.indexOf("gh workflow run pages.yml"), "the site is published after the push");
  assert.doesNotMatch(y, /--dry-run/);
  // pages.yml must accept being started by this workflow.
  assert.match(read(".github/workflows/pages.yml"), /\n  workflow_dispatch:/);
});

test("sync: the script never prints what it reads apart from ids and row numbers", () => {
  const src = read("tools/no_rfid_sync.mjs");
  for (const line of src.split("\n")) {
    if (!/console\.(log|error)\(|new Error\(/.test(line)) continue;
    assert.doesNotMatch(line, /\+\s*(link|exportUrl|url|text|cell|row|rows|header|csv)\b/, line.trim());
  }
  assert.doesNotMatch(src, /process\.exit\(/, "process.exit can abort Node on Windows while a connection closes");
});
