// Brings web/data/no-rfid.json in line with the user's Google Sheet, without anyone in between.
// Run every hour by .github/workflows/no-rfid-sync.yml, which then commits the file and publishes
// the site; both apps pick the list up from there (docs/HANDOFF.md 2i).
//
//   NO_RFID_SHEET_URL=<link of the sheet tab>  node tools/no_rfid_sync.mjs [--dry-run] [--force]
//
// The link is the one in the browser's address bar with the list tab open (".../spreadsheets/d/<id>/edit
// ?gid=<tab>"); a link without the tab number is refused, since it would read whichever tab comes
// first. The sheet must be readable by "anyone with the link". The link opens the whole
// spreadsheet, so it is a repository secret: it is never written into this repository and this
// script never prints it, nor anything else it reads except product ids and row numbers (the log of
// a workflow in a public repository is public; product names stay out of it).
//
// What stops a run instead of changing the list (the job fails, GitHub mails whoever owns the
// schedule, the published list stays as it was):
//   - the sheet cannot be read as CSV, or has no "product_id" column, or has no id at all;
//   - a row whose product_id cell is not a product id (a typo cannot silently drop a product);
//   - a change that looks like an accident: see MAX_REMOVED_SHARE / MAX_ADDED below.
// --force (the "force" box of a manual run) skips only the last check.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MAX_ID } from "../web/js/notag.js";
import { currentList, plan, writeList } from "./no_rfid_update.mjs";

export const COLUMN = "product_id";
export const MAX_CSV_CHARS = 2 * 1024 * 1024;
export const FETCH_TIMEOUT_MS = 30000;
export const FETCH_ATTEMPTS = 3;
export const FETCH_RETRY_MS = 10000;
// One run may take off at most a fifth of the list (always at least MIN_REMOVED_ALLOWED ids) ...
export const MAX_REMOVED_SHARE = 0.2;
export const MIN_REMOVED_ALLOWED = 5;
// ... and may add at most this many products (no limit while there is no list yet).
export const MAX_ADDED = 100;

/** The CSV export address of the tab a Google Sheets link points at. Throws on any other link. */
export function sheetCsvUrl(link) {
  let url;
  try {
    const trimmed = String(link).trim();
    // new URL() drops line breaks inside the text: two links pasted together would become one.
    if (/\s/.test(trimmed)) throw new Error("space");
    url = new URL(trimmed);
  } catch (e) {
    throw new Error("the sheet link is not a web address");
  }
  if (url.protocol !== "https:" || url.hostname !== "docs.google.com") {
    throw new Error("the sheet link must start with https://docs.google.com/spreadsheets/d/");
  }
  // "/u/<n>/" is in the address bar of someone signed in to several Google accounts.
  const m = /^\/spreadsheets\/(?:u\/\d{1,2}\/)?d\/([A-Za-z0-9_-]{20,})(?:\/|$)/.exec(url.pathname);
  if (!m) throw new Error("the sheet link must start with https://docs.google.com/spreadsheets/d/");
  // The tab: "#gid=" is what the browser shows for the open tab, "?gid=" is what newer links carry.
  const fromHash = /(?:^|[#&])gid=(\d{1,12})(?:&|$)/.exec(url.hash);
  const fromQuery = url.searchParams.get("gid");
  let gid = "";
  if (fromHash) gid = fromHash[1];
  else if (fromQuery !== null && /^\d{1,12}$/.test(fromQuery)) gid = fromQuery;
  // Without it the export is the first tab of the spreadsheet, whatever that is.
  if (gid === "") throw new Error("the sheet link has no tab number (gid=...): open the list tab and copy the address again");
  return "https://docs.google.com/spreadsheets/d/" + m[1] + "/export?format=csv&gid=" + gid;
}

/** Rows of a CSV text (RFC 4180: quoted cells may hold commas, quotes and line breaks). */
export function parseCsv(text) {
  const s = String(text).replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { cell += '"'; i += 2; continue; }
        quoted = false; i++; continue;
      }
      cell += c; i++; continue;
    }
    if (c === '"' && cell === "") { quoted = true; i++; continue; }
    if (c === ",") { row.push(cell); cell = ""; i++; continue; }
    if (c === "\r" || c === "\n") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = ""; i++; continue;
    }
    cell += c; i++;
  }
  if (quoted) throw new Error("the sheet export ends inside a quoted cell (cut short?)");
  if (cell !== "" || row.length > 0) { row.push(cell); rows.push(row); }
  return rows;
}

/**
 * Product ids of the "product_id" column, in sheet order, repeats included. Throws, naming only the
 * row number, on a row whose id cell is not a product id. Rows that are empty altogether are skipped.
 */
export function idsFromCsv(text) {
  if (String(text).length > MAX_CSV_CHARS) throw new Error("the sheet export is too large");
  const rows = parseCsv(text);
  if (rows.length === 0) throw new Error("the sheet export is empty");
  const header = rows[0].map((c) => c.trim().toLowerCase());
  const col = header.indexOf(COLUMN);
  if (col < 0) throw new Error("the first row of the sheet has no \"" + COLUMN + "\" column");
  if (header.indexOf(COLUMN, col + 1) >= 0) throw new Error("the sheet has more than one \"" + COLUMN + "\" column");
  const ids = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const cell = (row[col] || "").trim();
    if (cell === "") {
      if (row.every((c) => c.trim() === "")) continue;
      throw new Error("row " + (r + 1) + " of the sheet has no product id");
    }
    if (!/^\d{1,10}$/.test(cell) || Number(cell) < 1 || Number(cell) > MAX_ID) {
      throw new Error("row " + (r + 1) + " of the sheet: the " + COLUMN + " cell is not a product id");
    }
    ids.push(Number(cell));
  }
  if (ids.length === 0) throw new Error("the sheet has no product id: refusing to empty the list");
  return ids;
}

/**
 * Why a change of this size is not applied on its own, or "" when it is fine. {@code before} is the
 * number of products now in the list (0 when there is no list yet).
 */
export function tooBig(before, added, removed) {
  const allowedOff = Math.max(MIN_REMOVED_ALLOWED, Math.floor(before * MAX_REMOVED_SHARE));
  if (removed > allowedOff) {
    return removed + " of " + before + " products would leave the list (at most " + allowedOff + " in one run)";
  }
  if (before > 0 && added > MAX_ADDED) {
    return added + " products would join the list (at most " + MAX_ADDED + " in one run)";
  }
  return "";
}

async function fetchOnce(exportUrl, doFetch) {
  let res;
  let text = "";
  try {
    res = await doFetch(exportUrl, { redirect: "follow", cache: "no-store", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (res.status === 200) text = await res.text();
  } catch (e) {
    // The message of a network error can quote the address: only its kind is reported.
    const err = new Error("the sheet could not be reached (" + (e && e.name ? e.name : "network error") + ")");
    err.again = true;
    throw err;
  }
  if (res.status !== 200) {
    const err = new Error("the sheet answered HTTP " + res.status + " (is it still shared with \"anyone with the link\"?)");
    err.again = res.status === 429 || res.status >= 500;
    throw err;
  }
  const type = String(res.headers.get("content-type") || "").toLowerCase();
  if (!type.startsWith("text/csv")) {
    throw new Error("the sheet did not answer with CSV (is it still shared with \"anyone with the link\"?)");
  }
  if (text.length > MAX_CSV_CHARS) throw new Error("the sheet export is too large");
  return text;
}

/**
 * The CSV text behind {@code exportUrl}. Errors never carry the address. A network error, a cut
 * answer, HTTP 429 and 5xx are tried again (FETCH_ATTEMPTS in all): one hiccup at Google should not
 * turn the hourly job red.
 */
export async function fetchCsv(exportUrl, fetchImpl, waitMs) {
  const doFetch = fetchImpl || fetch;
  const wait = waitMs === undefined ? FETCH_RETRY_MS : waitMs;
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetchOnce(exportUrl, doFetch);
    } catch (e) {
      if (!e.again || attempt >= FETCH_ATTEMPTS) throw e;
      await new Promise((done) => setTimeout(done, wait));
    }
  }
}

function output(values) {
  const file = process.env.GITHUB_OUTPUT;
  if (!file) return;
  fs.appendFileSync(file, Object.keys(values).map((k) => k + "=" + values[k] + "\n").join(""));
}

async function main(argv) {
  const known = ["--dry-run", "--force"];
  for (const a of argv) if (!known.includes(a)) throw new Error("unknown option (usage: node tools/no_rfid_sync.mjs [--dry-run] [--force])");
  const dryRun = argv.includes("--dry-run");
  const force = argv.includes("--force");
  const link = process.env.NO_RFID_SHEET_URL || "";
  if (link.trim() === "") throw new Error("NO_RFID_SHEET_URL is not set");

  const ids = idsFromCsv(await fetchCsv(sheetCsvUrl(link)));
  const current = currentList();
  const { next, added, removed, repeated, changed } = plan(current, ids);
  console.log("sheet: " + next.size + " products" + (repeated > 0 ? " (" + repeated + " repeated row(s), counted once)" : ""));
  if (!changed) {
    console.log("no change: rev " + current.rev);
    output({ changed: "false" });
    return;
  }
  console.log("added (" + added.length + "): " + added.join(" "));
  console.log("removed (" + removed.length + "): " + removed.join(" "));
  const reason = tooBig(current === null ? 0 : current.count, added.length, removed.length);
  if (reason !== "") {
    if (!force) throw new Error("stopped, nothing changed: " + reason + ". If the sheet is right, run the workflow by hand with \"force\".");
    console.log("forced past the size check: " + reason);
  }
  if (dryRun) {
    console.log("dry run: the file is left as it is");
    output({ changed: "false" });
    return;
  }
  const rev = writeList(current, next);
  console.log("written: rev " + rev + ", " + next.size + " products");
  output({ changed: "true", rev: String(rev), count: String(next.size), added: String(added.length), removed: String(removed.length) });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => {
    console.error("no_rfid_sync: " + String(e && e.message ? e.message : e));
    // An exit code, not an immediate exit: on Windows that can abort Node while the connection closes.
    process.exitCode = 1;
  });
}
