// Copy a run's results into the repo under a neutral name: the answer key,
// each setup's reading and the scores — wine names, prices, tag text and
// labels only. No images, no dates, no store, town or address, no palate.
//
//   node scripts/shelf-truth/capture.mjs <work-dir> <name, e.g. grocery-1>
//
// A sale tag prints its dates and a small number that may identify the store.
// Label texts and notes are cleaned of dates first; then nothing is written if
// anything that looks like a date, a street address, an email, a bare
// three-digit tag number, or a line of <work-dir>/never-capture.txt (private
// strings, one a line, kept out of the repository) is still in any file.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [work, name] = process.argv.slice(2);
if (!name || !/^[a-z0-9-]+$/.test(name)) { console.error("usage: node capture.mjs <work-dir> <neutral-name>"); process.exit(1); }
const out = new URL(`captures/${name}/`, import.meta.url).pathname;

const strip = (obj) => JSON.parse(JSON.stringify(obj, (k, v) => (["savedAt", "from", "capturedAt"].includes(k) ? undefined : v)));
const SETUPS = ["A1", "A2", "A3", "A3b", "A4"];
const files = ["photos.json", "layouts.json", "key.json", "key-corrected.json", "key-calls.json", ...SETUPS.map((s) => `reading-${s}.json`), "scores.json", ...SETUPS.map((s) => `misses-${s}.json`), "repeats.json"];
const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const DAY = `\\b${MONTH}\\.?\\s*\\d{1,2}(?!\\d)(?:\\s*,?\\s*20\\d\\d)?`; // "MAR 02", "March 2, 2025"; not "Mar 2025"
const DATES = new RegExp(`(?:sale dates?:?\\s*)?${DAY}(?:\\s*(?:-|–|to|thru|through)\\s*(?:${DAY}|\\d{1,2}(?!\\d)))?`, "gi");
const never = existsSync(join(work, "never-capture.txt")) ? readFileSync(join(work, "never-capture.txt"), "utf8").split("\n").map((l) => l.trim()).filter(Boolean) : [];
const SUSPECT = [
  new RegExp(DAY, "i"), /\bsale dates?\b/i, /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/, /\b\d{1,2}\/\d{1,2}\s*(-|–|to|thru)\s*\d{1,2}\/\d{1,2}\b/,
  /\b20\d\d[-./]\d\d[-./]\d\d\b/, /\b\d{1,5}\s+[A-Z][a-z]+\s+(Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Pike)\b/, /@[a-z0-9-]+\.[a-z]/i,
  /(^|\||\n)\s*#?\d{3}\s*(?=\||\n|$)/, // a line of a tag that is three digits and nothing else
  /\bsale\W{0,4}#?\d{3}\b(?!\.)/i, /\bcorner\b.{0,40}\b\d{3}\b|(?<![\d.$])\b\d{3}\b.{0,40}\bcorner\b/i,
  ...never.map((t) => new RegExp(`(?<![\\d.])${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\d.])`, "i")),
];
// Every string in a file, with the path to it (numbers can't carry a date)
function* strings(v, path = "") {
  if (typeof v === "string") yield [path, v];
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) yield* strings(x, `${path}.${k}`);
}
let cleaned = 0;
const cleanText = (s) => { const t = s.replace(DATES, "").replace(/\s*\|\s*(?=\||$)/g, "").trim(); if (t !== s) cleaned++; return t; };
const cleanWine = (w) => { for (const k of ["note", "tag_text"]) if (w[k]) w[k] = cleanText(w[k]) || null; if (w.labels) w.labels = w.labels.map((l) => ({ ...l, text: cleanText(l.text) })).filter((l) => l.text); };
const ready = [];
for (const f of files) {
  if (!existsSync(join(work, f))) continue;
  let data = strip(JSON.parse(readFileSync(join(work, f), "utf8")));
  if (f.startsWith("reading-")) for (const r of Object.values(data.photos)) delete r.rawText; // Path B text is in the wines when there are any
  for (const p of Object.values(data.photos || {})) for (const w of [...(p.wines || []), ...(p.halfWines || []).flat()]) cleanWine(w);
  // Say where, not what: this line may end up in a log
  for (const [path, v] of strings(data)) if (SUSPECT.some((re) => re.test(v))) throw new Error(`${f}${path}: a date, an address, an email or a store number — nothing written`);
  const text = JSON.stringify(data, null, 1) + "\n";
  ready.push([f, text]);
}
mkdirSync(out, { recursive: true });
for (const [f, text] of ready) { writeFileSync(join(out, f), text); console.log(`captures/${name}/${f}`); }
console.log(`${cleaned} label texts, notes or tag texts had a date taken out`);
