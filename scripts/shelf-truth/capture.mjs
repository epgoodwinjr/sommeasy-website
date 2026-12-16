// Copy a run's results into the repo under a neutral name: the answer key,
// each setup's reading and the scores — wine names, prices, tag text and
// labels only. No images, no dates, no store, town or address, no palate.
//
//   node scripts/shelf-truth/capture.mjs <work-dir> <name, e.g. grocery-1>
//
// Fails if anything that looks like a date, a street address or an email
// survived into the copy.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [work, name] = process.argv.slice(2);
if (!name || !/^[a-z0-9-]+$/.test(name)) { console.error("usage: node capture.mjs <work-dir> <neutral-name>"); process.exit(1); }
const out = new URL(`captures/${name}/`, import.meta.url).pathname;
mkdirSync(out, { recursive: true });

const strip = (obj) => JSON.parse(JSON.stringify(obj, (k, v) => (["savedAt", "from", "capturedAt"].includes(k) ? undefined : v)));
const files = ["photos.json", "key.json", "key-corrected.json", "key-calls.json", "reading-A1.json", "reading-A2.json", "reading-A3.json", "scores.json", "misses-A1.json", "misses-A2.json", "misses-A3.json"];
const SUSPECT = [/\b20\d\d[-./]\d\d[-./]\d\d\b/, /\b\d{1,5}\s+[A-Z][a-z]+\s+(Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Pike)\b/, /@[a-z0-9-]+\.[a-z]/i];
for (const f of files) {
  if (!existsSync(join(work, f))) continue;
  let data = strip(JSON.parse(readFileSync(join(work, f), "utf8")));
  if (f.startsWith("reading-")) for (const r of Object.values(data.photos)) delete r.rawText; // Path B text is in the wines when there are any
  const text = JSON.stringify(data, null, 1) + "\n";
  const hit = SUSPECT.find((re) => re.test(text));
  if (hit) throw new Error(`${f}: something like personal data survived (${hit}) — not written`);
  writeFileSync(join(out, f), text);
  console.log(`captures/${name}/${f}`);
}
