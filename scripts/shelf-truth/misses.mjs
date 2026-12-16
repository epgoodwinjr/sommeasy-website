// Why a setup didn't price a key wine right — every key wine without a right
// price, sorted into one cause, by photo size.
//
//   node scripts/shelf-truth/misses.mjs <work-dir> <setup>
//
// Uses key-corrected.json when it's there (score.mjs writes it), else key.json.
//   tag not in the photo     the key has no price and no tag text: the tag is
//                            cut off or hidden, so no reader could price it
//   tag too small to read    the key saw the tag but couldn't read its price
//                            either (the small photos)
//   not read                 the tag shows and the key priced it; the setup
//                            reported no wine that pairs with it
//   paired with wrong wine   the setup's price for it is another wine's price
//                            on the same photo — tag and bottle matched wrongly
//   left blank               the tag shows and the key priced it; the setup
//                            found the wine but gave no price
//   misread                  the tag shows; the setup's price is wrong, and is
//                            not another wine's price on the photo
// Free — nothing is called. Writes <work-dir>/misses-<setup>.json.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mergeReadings, pairWithKey } from "./match.mjs";

const [work, setup] = process.argv.slice(2);
const keyFile = existsSync(join(work, "key-corrected.json")) ? "key-corrected.json" : "key.json";
const key = JSON.parse(readFileSync(join(work, keyFile), "utf8"));
const reading = JSON.parse(readFileSync(join(work, `reading-${setup}.json`), "utf8"));
const { photos } = JSON.parse(readFileSync(join(work, "photos.json"), "utf8"));
const size = (stem) => { const e = photos.find((p) => p.stem === stem).longEdge; return e >= 2000 ? "2576px" : e >= 1200 ? "1280px" : "1024px"; };
const near = (a, b) => a != null && b != null && Math.abs(a - b) < 0.005;

const CAUSES = ["right", "tag not in the photo", "tag too small to read", "not read", "paired with wrong wine", "left blank", "misread"];
const table = {}, examples = Object.fromEntries(CAUSES.map((c) => [c, []]));
for (const [stem, kp] of Object.entries(key.photos)) {
  const r = reading.photos[stem];
  if (!r) continue;
  const distinct = mergeReadings(r.halfWines || [r.wines || []]);
  const pairs = pairWithKey(kp.wines, distinct);
  const byKey = new Map(pairs.map((p) => [p.i, distinct[p.j]]));
  const g = (table[size(stem)] ||= Object.fromEntries(CAUSES.map((c) => [c, 0])));
  kp.wines.forEach((k, i) => {
    const w = byKey.get(i);
    let cause;
    if (k.price == null) cause = k.tag_text ? "tag too small to read" : "tag not in the photo";
    else if (w && near(w.price, k.price)) cause = "right";
    else if (!w) cause = "not read";
    else if (w.price == null) cause = "left blank";
    else if (kp.wines.some((o, oi) => oi !== i && near(o.price, w.price))) cause = "paired with wrong wine";
    else cause = "misread";
    g[cause]++;
    if (cause !== "right" && examples[cause].length < 8) {
      examples[cause].push(`${stem}: ${k.name}${k.price != null ? ` $${k.price}` : ""}${w ? ` — read "${w.name}" ${w.price != null ? "$" + w.price : "no price"}` : ""}`);
    }
  });
}
const all = Object.fromEntries(CAUSES.map((c) => [c, Object.values(table).reduce((s, g) => s + g[c], 0)]));
writeFileSync(join(work, `misses-${setup}.json`), JSON.stringify({ setup, keyFile, bySize: table, all, examples }, null, 1) + "\n");
console.log(`${setup} against ${keyFile}\n`);
console.log(`| photos | key wines | ${CAUSES.join(" | ")} |\n|---|---|${CAUSES.map(() => "---").join("|")}|`);
for (const [g, t] of [...Object.entries(table), ["all", all]]) {
  console.log(`| ${g} | ${CAUSES.reduce((s, c) => s + t[c], 0)} | ${CAUSES.map((c) => t[c]).join(" | ")} |`);
}
for (const c of CAUSES.slice(1)) if (examples[c].length) console.log(`\n${c}:\n  ${examples[c].join("\n  ")}`);
