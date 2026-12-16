// Score every setup's reading against the answer key, per photo, by photo
// size and in total.
//
//   node scripts/shelf-truth/score.mjs <work-dir> [corrections.json]
//
// With a corrections file (from the check sheet), the key is corrected first
// and written to <work-dir>/key-corrected.json; without one, a key-corrected
// file already there is used, else key.json. Writes <work-dir>/scores.json
// and prints the tables the readout carries. Free — nothing is called.
//
// A reading's duplicate entries (one per bottle, or a wine read in both
// halves) are folded into one wine before scoring; the raw count is kept.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { REPO, fold } from "./lib.mjs";
import { mergeReadings, pairWithKey } from "./match.mjs";

const [work, correctionsFile] = process.argv.slice(2);
const { entriesFromVision, matchWinesAgainstDNA } = await import(new URL("src/lib/matchEngine.js", REPO).href);

// ── The key, corrected ──
const num = (v) => { const n = Number(String(v ?? "").replace(/[$,\s]/g, "")); return String(v ?? "").trim() && Number.isFinite(n) ? n : null; };
const labelsOf = (s) => String(s || "").split(",").map((t) => t.trim()).filter(Boolean)
  .map((t) => ({ text: t.replace(/\s*\(sale\)$/i, ""), kind: /\(sale\)$/i.test(t) ? "sale" : "label" }));
let key = JSON.parse(readFileSync(join(work, "key.json"), "utf8"));
let corrected = false;
if (correctionsFile) {
  const c = JSON.parse(readFileSync(correctionsFile, "utf8"));
  for (const [stem, p] of Object.entries(key.photos)) {
    p.wines = p.wines.filter((w) => c.marks[w.id] !== "gone").map((w) => {
      const f = c.fixes[w.id];
      const out = { ...w, checked: c.marks[w.id] || null };
      if (c.marks[w.id] === "wrong" && f) {
        if (f.name?.trim()) out.name = f.name.trim();
        if (num(f.price) != null) out.price = num(f.price);
        if (num(f.unit) != null) out.unit_price = num(f.unit);
        if (f.labels != null && f.labels.trim()) out.labels = labelsOf(f.labels);
        if (f.note?.trim()) out.note = f.note.trim();
      }
      return out;
    });
    for (const [i, a] of (c.added[stem] || []).entries()) {
      if (!a.name?.trim()) continue;
      p.wines.push({ id: `${stem}-added.${i + 1}`, name: a.name.trim(), tag_text: null, price: num(a.price), unit_price: num(a.unit),
        labels: labelsOf(a.labels), section: null, row: null, x: null, facings: null, confidence: "high", note: a.note || null, checked: "added" });
    }
  }
  key.corrections = { from: correctionsFile.split("/").pop(), checkedPhotos: Object.keys(key.photos).filter((s) => key.photos[s].wines.some((w) => w.checked)) };
  writeFileSync(join(work, "key-corrected.json"), JSON.stringify(key, null, 1) + "\n");
  corrected = true;
} else if (existsSync(join(work, "key-corrected.json"))) {
  key = JSON.parse(readFileSync(join(work, "key-corrected.json"), "utf8"));
  corrected = true;
}

const { photos } = JSON.parse(readFileSync(join(work, "photos.json"), "utf8"));
const sizeOf = Object.fromEntries(photos.map((p) => [p.stem, p.longEdge]));
const SETUPS = ["A1", "A2", "A3"].filter((s) => existsSync(join(work, `reading-${s}.json`)));
const near = (a, b) => a != null && b != null && Math.abs(a - b) < 0.005;
const EMPTY_DNA = { countries: [], regions: {}, estates: {}, varietals: [], specificWines: [] };

function recognized(wines) {
  const { scoredEntries } = matchWinesAgainstDNA(entriesFromVision(wines), EMPTY_DNA, null);
  const any = (e) => e.detectedProducerId || e.detectedRegionIds.length || e.detectedVarietalIds.length || e.detectedCountryIds.length;
  return {
    any: scoredEntries.filter(any).length,
    producer: scoredEntries.filter((e) => e.detectedProducerId).length,
    region: scoredEntries.filter((e) => e.detectedRegionIds.length).length,
    grape: scoredEntries.filter((e) => e.detectedVarietalIds.length).length,
    country: scoredEntries.filter((e) => e.detectedCountryIds.length).length,
    scored: scoredEntries.length,
  };
}

function scorePhoto(stem, r) {
  const keyWines = key.photos[stem].wines;
  const lists = r.halfWines || [r.wines || []];
  const raw = lists.flat();
  const distinct = mergeReadings(lists);
  const pairs = pairWithKey(keyWines, distinct);
  const s = {
    keyWines: keyWines.length, keyPriced: keyWines.filter((w) => w.price != null).length,
    raw: raw.length, distinct: distinct.length, found: pairs.length, extra: distinct.length - pairs.length,
    priceRight: 0, priceWrong: 0, priceMissing: 0, unitAsPrice: 0,
    keyLabels: keyWines.reduce((n, w) => n + (w.labels?.length || 0), 0), labelsCaught: 0,
    keySections: keyWines.filter((w) => w.section).length, sectionsCaught: 0,
    seconds: r.seconds, tokensIn: r.usage?.in ?? null, tokensOut: r.usage?.out ?? null, cost: r.cost,
    error: r.error || null, source: r.source || null,
    recognized: recognized(distinct),
    failures: [],
  };
  for (const { i, j } of pairs) {
    const k = keyWines[i], w = distinct[j];
    if (k.price != null) {
      if (near(w.price, k.price)) s.priceRight++;
      else if (w.price == null) s.priceMissing++;
      else {
        s.priceWrong++;
        if (near(w.price, k.unit_price)) s.unitAsPrice++;
        if (s.failures.length < 6) s.failures.push({ kind: near(w.price, k.unit_price) ? "unit price taken" : "wrong price", key: `${k.name} $${k.price}`, read: `${w.name} $${w.price}` });
      }
    } else if (w.price != null && k.unit_price != null && near(w.price, k.unit_price)) s.unitAsPrice++;
    const readLabels = (w.labels || []).map((l) => fold(l.text));
    for (const l of k.labels || []) if (readLabels.some((t) => t && (t.includes(fold(l.text)) || fold(l.text).includes(t)))) s.labelsCaught++;
    if (k.section && w.section && fold(w.section).includes(fold(k.section).split(" ")[0])) s.sectionsCaught++;
  }
  const pairedR = new Set(pairs.map((p) => p.j));
  distinct.forEach((w, j) => { if (!pairedR.has(j) && s.failures.length < 10) s.failures.push({ kind: "not on the shelf (or unmatched)", read: `${w.name} ${w.price != null ? "$" + w.price : "no price"}` }); });
  const pairedK = new Set(pairs.map((p) => p.i));
  s.missedSample = keyWines.filter((_, i) => !pairedK.has(i)).slice(0, 6).map((k) => `${k.name}${k.price != null ? " $" + k.price : ""}`);
  return s;
}

const SUM = ["keyWines", "keyPriced", "raw", "distinct", "found", "extra", "priceRight", "priceWrong", "priceMissing", "unitAsPrice", "keyLabels", "labelsCaught", "keySections", "sectionsCaught", "tokensIn", "tokensOut", "cost"];
function total(list) {
  const t = Object.fromEntries(SUM.map((k) => [k, list.reduce((s, x) => s + (x[k] || 0), 0)]));
  t.photos = list.length;
  t.secondsMean = list.reduce((s, x) => s + (x.seconds || 0), 0) / (list.length || 1);
  t.secondsMax = Math.max(...list.map((x) => x.seconds || 0));
  t.recognized = Object.fromEntries(["any", "producer", "region", "grape", "country", "scored"].map((k) => [k, list.reduce((s, x) => s + x.recognized[k], 0)]));
  t.foundPct = t.found / t.keyWines; t.rightPricePct = t.priceRight / t.keyWines; t.rightPriceOfPricedPct = t.priceRight / t.keyPriced;
  return t;
}

const groups = { "2576px": [], "1280px": [], "1024px": [] };
for (const p of photos) groups[p.longEdge >= 2000 ? "2576px" : p.longEdge >= 1200 ? "1280px" : "1024px"].push(p.stem);

const out = { corrected, keySource: corrected ? "key-corrected.json" : "key.json", setups: {} };
for (const setup of SETUPS) {
  const reading = JSON.parse(readFileSync(join(work, `reading-${setup}.json`), "utf8"));
  const per = {};
  for (const stem of Object.keys(key.photos)) if (reading.photos[stem]) per[stem] = scorePhoto(stem, reading.photos[stem]);
  out.setups[setup] = {
    model: reading.model, perPhoto: per, total: total(Object.values(per)),
    bySize: Object.fromEntries(Object.entries(groups).map(([g, stems]) => [g, total(stems.filter((s) => per[s]).map((s) => per[s]))])),
  };
}
writeFileSync(join(work, "scores.json"), JSON.stringify(out, null, 1) + "\n");

// ── Tables ──
const pct = (x) => Number.isFinite(x) ? `${Math.round(x * 100)}%` : "—";
console.log(`Key: ${out.keySource}${corrected ? " (with the check sheet's corrections)" : ""}\n`);
console.log("| setup | group | key wines | found | extra | right price | wrong | missing | unit as price | labels | sections | engine knows | s/photo (max) | in / out tokens | $ |");
console.log("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const setup of SETUPS) {
  for (const [g, t] of [["all", out.setups[setup].total], ...Object.entries(out.setups[setup].bySize)]) {
    console.log(`| ${setup} | ${g} | ${t.keyWines} | ${t.found} (${pct(t.foundPct)}) | ${t.extra} | ${t.priceRight} (${pct(t.rightPricePct)}; ${pct(t.rightPriceOfPricedPct)} of priced) | ${t.priceWrong} | ${t.priceMissing} | ${t.unitAsPrice} | ${t.labelsCaught}/${t.keyLabels} | ${t.sectionsCaught}/${t.keySections} | ${t.recognized.any}/${t.recognized.scored} | ${t.secondsMean.toFixed(1)} (${t.secondsMax.toFixed(1)}) | ${Math.round(t.tokensIn / t.photos)} / ${Math.round(t.tokensOut / t.photos)} | ${t.cost.toFixed(3)} (${(100 * t.cost / t.photos).toFixed(1)}¢/photo) |`);
  }
}
