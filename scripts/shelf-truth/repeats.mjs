// The same wine in more than one photo: a free test of how distance changes a
// reading. Groups the answer key's wines across photos (item code first, then
// name with the same size and no contradicting price), and says for each setup
// whether the closest view and the widest view of that wine read right.
//
//   node scripts/shelf-truth/repeats.mjs <work-dir>
//
// "Close" and "wide" are by how many wines share the photo: the reader sees
// every full-size photo at the same size, so the more wines in it, the smaller
// each tag. Only photos where the wine's tag shows are compared. Writes
// <work-dir>/repeats.json. Free.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { layoutGroup, mergeReadings, nameSim, nameSimBoth, pairWithKey, sameCode, codeKey, tagged } from "./match.mjs";

const work = process.argv[2];
const read = (f) => JSON.parse(readFileSync(join(work, f), "utf8"));
const key = read(existsSync(join(work, "key-corrected.json")) ? "key-corrected.json" : "key.json");
const SETUPS = ["A1", "A2", "A3", "A3b", "A4"].filter((s) => existsSync(join(work, `reading-${s}.json`)));
const near = (a, b) => a != null && b != null && Math.abs(a - b) < 0.005;
const contradict = (a, b) => a != null && b != null && !near(a, b);

// One wine, two photos
const NAMELESS = /\b(unidentified|unknown|illegible|unreadable)\b/i;
function same(a, b) {
  if ((a.size || "") !== (b.size || "")) return false;
  if (codeKey(a.item_code) && codeKey(b.item_code)) return sameCode(a.item_code, b.item_code);
  if (NAMELESS.test(a.name) || NAMELESS.test(b.name)) return false;
  return !contradict(a.price, b.price) && nameSim(a.name, b.name) >= 0.75 && nameSimBoth(a.name, b.name) >= 0.6;
}

const all = Object.entries(key.photos).flatMap(([stem, p]) => p.wines.map((w, i) => ({ stem, i, w })));
const groups = [];
for (const e of all) {
  const g = groups.find((g) => !g.some((m) => m.stem === e.stem) && g.some((m) => same(m.w, e.w)));
  if (g) g.push(e); else groups.push([e]);
}

// What each setup made of each key wine
const verdicts = {};
for (const setup of SETUPS) {
  const reading = read(`reading-${setup}.json`);
  for (const [stem, p] of Object.entries(key.photos)) {
    const r = reading.photos[stem];
    if (!r) continue;
    const list = mergeReadings(r.halfWines || [r.wines || []]);
    const pairs = new Map(pairWithKey(p.wines, list).map(({ i, j }) => [i, list[j]]));
    p.wines.forEach((w, i) => {
      const got = pairs.get(i);
      (verdicts[setup] ||= {})[`${stem}|${i}`] = !got ? "not read" : near(got.price, w.price) ? "right" : got.price == null ? "blank" : "wrong";
    });
  }
}

const crowd = (stem) => key.photos[stem].wines.length;
const repeated = groups.filter((g) => g.length > 1).map((g) => {
  const views = g.map((m) => ({ photo: m.stem, layout: layoutGroup(key.photos[m.stem]), winesInPhoto: crowd(m.stem), tag: tagged(m.w), price: m.w.price, item_code: codeKey(m.w.item_code),
    ...Object.fromEntries(SETUPS.map((s) => [s, verdicts[s][`${m.stem}|${m.i}`] ?? null])) })).sort((a, b) => a.winesInPhoto - b.winesInPhoto);
  return { name: g[0].w.name, views, keyDisagrees: views.some((v) => contradict(v.price, views.find((x) => x.price != null)?.price)) };
});

const summary = Object.fromEntries(SETUPS.map((s) => {
  const t = { compared: 0, closeRight: 0, wideRight: 0, eitherRight: 0, displayRight: 0, displayOf: 0, shelfRight: 0, shelfOf: 0 };
  for (const r of repeated) {
    const v = r.views.filter((x) => x.price != null && x[s]);
    if (v.length < 2) continue;
    t.compared++;
    if (v[0][s] === "right") t.closeRight++;
    if (v.at(-1)[s] === "right") t.wideRight++;
    if (v.some((x) => x[s] === "right")) t.eitherRight++;
    // The same wine on a floor display and on a shelf
    const floor = v.filter((x) => x.layout === "floor displays"), shelf = v.filter((x) => x.layout === "shelves");
    if (floor.length && shelf.length) { t.displayOf++; t.shelfOf++; if (floor.some((x) => x[s] === "right")) t.displayRight++; if (shelf.some((x) => x[s] === "right")) t.shelfRight++; }
  }
  return [s, t];
}));
writeFileSync(join(work, "repeats.json"), JSON.stringify({ distinctWines: groups.length, repeated: repeated.length, summary, wines: repeated }, null, 1) + "\n");

console.log(`${all.length} key entries, ${groups.length} distinct wines, ${repeated.length} in more than one photo`);
for (const r of repeated) console.log(`- ${r.name}${r.keyDisagrees ? " (THE KEY'S PRICES DISAGREE)" : ""}: ` + r.views.map((v) => `${v.photo.replace("IMG_", "")} (${v.winesInPhoto} wines) ${v.price != null ? "$" + v.price : v.tag ? "tag unreadable" : "no tag"}${SETUPS.map((s) => `, ${s} ${v[s] ?? "—"}`).join("")}`).join(" · "));
if (SETUPS.length) {
  console.log("\n| setup | wines priced in two or more photos | right in the closest | right in the widest | right in any | on a display and a shelf | right on the display | right on the shelf |\n|---|---|---|---|---|---|---|---|");
  for (const [s, t] of Object.entries(summary)) console.log(`| ${s} | ${t.compared} | ${t.closeRight} | ${t.wideRight} | ${t.eitherRight} | ${t.displayOf} | ${t.displayRight} | ${t.shelfRight} |`);
}
