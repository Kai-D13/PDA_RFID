// Rewrites web/data/no-rfid.json (products that get no RFID label) from a list of product ids.
//
//   node tools/no_rfid_update.mjs ids.txt        # one id per line, or a CSV / TSV export of the sheet
//   node tools/no_rfid_update.mjs -              # the same from stdin
//   node tools/no_rfid_update.mjs --check        # only checks the file that is there
//
// Source of the ids: Google Sheet "Report tiến độ kiểm kê", tab "List sku không dán RFID", column
// product_id. Only the first column of each line is read; a header line is skipped. Any other line
// whose first cell is not a product id stops the run, so a typo cannot silently drop a product.
// The file changes only when the set of ids changes: rev goes up by one and updated becomes today.
// Both apps read the published copy, so the change is live once it is pushed (docs/HANDOFF.md 2i).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse, format, MAX_ID } from "../web/js/notag.js";

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "web", "data", "no-rfid.json");

function fail(message) {
  console.error(message);
  process.exit(1);
}

function readCurrent() {
  if (!fs.existsSync(FILE)) return null;
  const list = parse(fs.readFileSync(FILE, "utf8"));
  if (list === null) fail("web/data/no-rfid.json is not a well-formed list; fix or delete it first.");
  return list;
}

/** Product ids of the first column; throws on a line that is neither an id, empty nor the header. */
export function readIds(text) {
  const ids = [];
  const lines = String(text).replace(/^﻿/, "").split(/\r?\n/);
  let seenData = false;
  for (let i = 0; i < lines.length; i++) {
    const cell = lines[i].split(/[\t,;]/)[0].trim().replace(/^"(.*)"$/, "$1").trim();
    if (cell === "") continue;
    if (/^\d{1,10}$/.test(cell) && Number(cell) >= 1 && Number(cell) <= MAX_ID) {
      ids.push(Number(cell));
      seenData = true;
      continue;
    }
    if (!seenData && /^[A-Za-z_ ]+$/.test(cell)) continue; // header
    throw new Error("line " + (i + 1) + ": \"" + cell + "\" is not a product id");
  }
  return ids;
}

function today() {
  const d = new Date();
  const pad = (n) => (n < 10 ? "0" + n : "" + n);
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

function main(argv) {
  const arg = argv[0];
  if (!arg) fail("usage: node tools/no_rfid_update.mjs <file | - | --check>");
  const current = readCurrent();
  if (arg === "--check") {
    if (current === null) fail("web/data/no-rfid.json does not exist.");
    console.log("ok: rev " + current.rev + ", updated " + current.updated + ", " + current.count + " products");
    return;
  }
  let ids;
  try {
    ids = readIds(fs.readFileSync(arg === "-" ? 0 : arg, "utf8"));
  } catch (e) {
    fail(String(e.message || e));
  }
  const next = new Set(ids);
  if (next.size !== ids.length) console.log("note: " + (ids.length - next.size) + " repeated id(s) in the input, counted once");
  const before = current === null ? new Set() : current.ids;
  const added = [...next].filter((id) => !before.has(id)).sort((a, b) => a - b);
  const removed = [...before].filter((id) => !next.has(id)).sort((a, b) => a - b);
  if (current !== null && added.length === 0 && removed.length === 0) {
    console.log("no change: " + current.count + " products, rev " + current.rev);
    return;
  }
  const rev = current === null ? 1 : current.rev + 1;
  const text = format(rev, today(), next);
  if (parse(text) === null) fail("internal error: the new file does not read back");
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, text);
  console.log("written: rev " + rev + ", " + next.size + " products");
  console.log("added (" + added.length + "): " + added.join(" "));
  console.log("removed (" + removed.length + "): " + removed.join(" "));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
