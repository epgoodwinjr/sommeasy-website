// Score every setup's reading against the answer key, per photo, by photo
// size, by layout (shelves, floor displays) and in total.
//
//   node scripts/shelf-truth/score.mjs <work-dir> [corrections.json] [spot-fixes.json]
//
// With a corrections file (from the check sheet), the key is corrected first
// and written to <work-dir>/key-corrected.json; without one, a key-corrected
// file already there is used, else key.json. Spot fixes have the same shape but
// fix a row here and there: their photos are not counted as checked. Writes <work-dir>/scores.json
// and prints the tables the readout carries. Free — nothing is called.
//
// A reading's duplicate entries (one per bottle, or a wine read in both
// halves) are folded into one wine before scoring; the raw count is kept.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { REPO, fold } from "./lib.mjs";
import { codeKey, layoutGroup, mergeReadings, pairWithKey, sameCode, sizeGroup, tagged } from "./match.mjs";

const [work, correctionsFile, spotFile] = process.argv.slice(2);
const { entriesFromVision, matchWinesAgainstDNA } = await import(new URL("src/lib/matchEngine.js", REPO).href);

// ── The key, corrected ──
const num = (v) => { const n = Number(String(v ?? "").replace(/[$,\s]/g, "")); return String(v ?? "").trim() && Number.isFinite(n) ? n : null; };
const labelsOf = (s) => String(s || "").split(",").map((t) => t.trim()).filter(Boolean)
  .map((t) => ({ text: t.replace(/\s*\(sale\)$/i, ""), kind: /\(sale\)$/i.test(t) ? "sale" : "label" }));
let key = JSON.parse(readFileSync(join(work, "key.json"), "utf8"));
let corrected = false;
function correct(c, checking) {
  for (const [stem, p] of Object.entries(key.photos)) {
    p.wines = p.wines.filter((w) => c.marks[w.id] !== "gone").map((w) => {
      const f = c.fixes[w.id];
      const out = checking ? { ...w, checked: c.marks[w.id] || null } : { ...w };
      if (c.marks[w.id] === "wrong" && f) {
        if (f.name?.trim()) out.name = f.name.trim();
        if (num(f.price) != null) out.price = num(f.price);
        if (num(f.unit) != null) out.unit_price = num(f.unit);
        if (num(f.was) != null) out.was_price = num(f.was);
        if (num(f.quoted) != null) out.quoted_price = num(f.quoted);
        if (codeKey(f.code)) out.item_code = f.code.replace(/\D/g, "");
        // "none" in a box: the tag has no such value
        for (const [box, field] of [["price", "price"], ["unit", "unit_price"], ["was", "was_price"], ["quoted", "quoted_price"], ["code", "item_code"]]) if (/^\s*none\s*$/i.test(f[box] || "")) out[field] = null;
        if (f.labels != null && f.labels.trim()) out.labels = labelsOf(f.labels);
        if (f.note?.trim()) out.note = f.note.trim();
      }
      return out;
    });
    for (const [i, a] of (c.added[stem] || []).entries()) {
      if (!a.name?.trim()) continue;
      p.wines.push({ id: `${stem}-added.${i + 1}`, name: a.name.trim(), tag_text: null, price: num(a.price), unit_price: num(a.unit),
        was_price: num(a.was), quoted_price: num(a.quoted), item_code: codeKey(a.code) ? a.code.replace(/\D/g, "") : null,
        labels: labelsOf(a.labels), size: null, color: a.color || null, section: null, row: null, x: null, facings: null, confidence: "high", note: a.note || null, checked: checking ? "added" : null });
    }
  }
}
if (correctionsFile) {
  correct(JSON.parse(readFileSync(correctionsFile, "utf8")), true);
  if (spotFile) correct(JSON.parse(readFileSync(spotFile, "utf8")), false);
  key.corrections = { from: correctionsFile.split("/").pop(), checkedPhotos: Object.keys(key.photos).filter((s) => key.photos[s].wines.some((w) => w.checked)), ...(spotFile ? { spotFixes: spotFile.split("/").pop() } : {}) };
  writeFileSync(join(work, "key-corrected.json"), JSON.stringify(key, null, 1) + "\n");
  corrected = true;
} else if (existsSync(join(work, "key-corrected.json"))) {
  key = JSON.parse(readFileSync(join(work, "key-corrected.json"), "utf8"));
  corrected = true;
}

const { photos } = JSON.parse(readFileSync(join(work, "photos.json"), "utf8"));
const SETUPS = ["A1", "A2", "A3", "A3b", "A4"].filter((s) => existsSync(join(work, `reading-${s}.json`)));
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
    keyWines: keyWines.length, keyPriced: keyWines.filter((w) => w.price != null).length, keyTagged: keyWines.filter(tagged).length,
    // On sale: what you pay AND the regular price, both right
    keySale: keyWines.filter((w) => w.price != null && w.was_price != null).length, salePriceRight: 0, saleBothRight: 0, regularTaken: 0, wasInvented: 0,
    keyQuoted: keyWines.filter((w) => w.quoted_price != null).length, quotedRight: 0, quotedAsWas: 0, quotedAsPrice: 0,
    // Codes, leading zeros dropped: of the key's codes, on the wines that paired
    keyCodes: keyWines.filter((w) => codeKey(w.item_code)).length, codeRight: 0, codeWrong: 0, codeBlank: 0, codeExtra: 0,
    raw: raw.length, distinct: distinct.length, found: pairs.length, extra: distinct.length - pairs.length,
    priceRight: 0, priceWrong: 0, priceMissing: 0, unitAsPrice: 0,
    // A price given to a wine whose own price the key could not see: borrowed or guessed
    priceFromNowhere: 0,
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
    } else if (w.price != null) {
      s.priceFromNowhere++;
      if (k.unit_price != null && near(w.price, k.unit_price)) s.unitAsPrice++;
    }
    if (k.price != null && k.was_price != null) {
      if (near(w.price, k.price)) { s.salePriceRight++; if (near(w.was_price, k.was_price)) s.saleBothRight++; }
      else if (near(w.price, k.was_price)) s.regularTaken++;
    } else if (w.was_price != null && !near(w.was_price, k.quoted_price)) s.wasInvented++;
    if (k.quoted_price != null) {
      if (near(w.quoted_price, k.quoted_price)) s.quotedRight++;
      if (near(w.was_price, k.quoted_price)) s.quotedAsWas++;
      if (near(w.price, k.quoted_price)) s.quotedAsPrice++;
    }
    if (codeKey(k.item_code)) { if (sameCode(w.item_code, k.item_code)) s.codeRight++; else if (codeKey(w.item_code)) s.codeWrong++; else s.codeBlank++; }
    else if (codeKey(w.item_code)) s.codeExtra++;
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

const SUM = ["keyWines", "keyPriced", "keyTagged", "keySale", "salePriceRight", "saleBothRight", "regularTaken", "wasInvented", "keyQuoted", "quotedRight", "quotedAsWas", "quotedAsPrice", "keyCodes", "codeRight", "codeWrong", "codeBlank", "codeExtra", "raw", "distinct", "found", "extra", "priceRight", "priceWrong", "priceMissing", "unitAsPrice", "priceFromNowhere", "keyLabels", "labelsCaught", "keySections", "sectionsCaught", "tokensIn", "tokensOut", "cost"];
function total(list) {
  const t = Object.fromEntries(SUM.map((k) => [k, list.reduce((s, x) => s + (x[k] || 0), 0)]));
  t.photos = list.length;
  t.secondsMean = list.reduce((s, x) => s + (x.seconds || 0), 0) / (list.length || 1);
  t.secondsMax = Math.max(...list.map((x) => x.seconds || 0));
  t.recognized = Object.fromEntries(["any", "producer", "region", "grape", "country", "scored"].map((k) => [k, list.reduce((s, x) => s + x.recognized[k], 0)]));
  t.foundPct = t.found / t.keyWines; t.rightPricePct = t.priceRight / t.keyWines; t.rightPriceOfPricedPct = t.priceRight / t.keyPriced; t.rightPriceOfTaggedPct = t.priceRight / t.keyTagged;
  return t;
}

const groupBy = (f) => { const g = {}; for (const p of photos) if (key.photos[p.stem]) (g[f(p)] ||= []).push(p.stem); return g; };
const sizes = groupBy((p) => sizeGroup(p.longEdge)), layouts = groupBy((p) => layoutGroup(key.photos[p.stem]));

const out = { corrected, keySource: corrected ? "key-corrected.json" : "key.json", setups: {} };
for (const setup of SETUPS) {
  const reading = JSON.parse(readFileSync(join(work, `reading-${setup}.json`), "utf8"));
  const per = {};
  for (const stem of Object.keys(key.photos)) if (reading.photos[stem]) per[stem] = scorePhoto(stem, reading.photos[stem]);
  out.setups[setup] = {
    model: reading.model, perPhoto: per, total: total(Object.values(per)),
    ...Object.fromEntries([["bySize", sizes], ["byLayout", layouts]].map(([name, groups]) => [name, Object.fromEntries(Object.entries(groups)
      .map(([g, stems]) => [g, stems.filter((s) => per[s]).map((s) => per[s])]).filter(([, list]) => list.length).map(([g, list]) => [g, total(list)]))])),
  };
}
writeFileSync(join(work, "scores.json"), JSON.stringify(out, null, 1) + "\n");

// ── Tables ──
const pct = (x) => Number.isFinite(x) ? `${Math.round(x * 100)}%` : "—";
console.log(`Key: ${out.keySource}${corrected ? " (with the check sheet's corrections)" : ""}\n`);
const rowsOf = (S) => { const many = (g) => (Object.keys(g).length > 1 ? Object.entries(g) : []); return [["all", S.total], ...many(S.bySize), ...many(S.byLayout)]; };
console.log("| setup | group | photos | key wines | found | extra | right price, every wine | right price, tag in photo | wrong | blank | priced with no tag to read | unit as price | labels | sections | engine knows | s/photo (max) | in / out tokens | $ |");
console.log("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const setup of SETUPS) for (const [g, t] of rowsOf(out.setups[setup])) {
  console.log(`| ${setup} | ${g} | ${t.photos} | ${t.keyWines} | ${t.found} (${pct(t.foundPct)}) | ${t.extra} | ${t.priceRight} (${pct(t.rightPricePct)}) | ${t.priceRight}/${t.keyTagged} (${pct(t.rightPriceOfTaggedPct)}) | ${t.priceWrong} | ${t.priceMissing} | ${t.priceFromNowhere} | ${t.unitAsPrice} | ${t.labelsCaught}/${t.keyLabels} | ${t.sectionsCaught}/${t.keySections} | ${t.recognized.any}/${t.recognized.scored} | ${t.secondsMean.toFixed(1)} (${t.secondsMax.toFixed(1)}) | ${Math.round(t.tokensIn / t.photos)} / ${Math.round(t.tokensOut / t.photos)} | ${t.cost.toFixed(3)} (${(100 * t.cost / t.photos).toFixed(1)}¢/photo) |`);
}
if (SETUPS.some((s) => out.setups[s].total.keySale || out.setups[s].total.keyQuoted || out.setups[s].total.keyCodes)) {
  console.log("\n| setup | group | on sale | pays right | both prices right | regular taken | was invented | quoted | quoted right | quoted as was | quoted as price | codes | right | wrong | blank | read where the key has none |");
  console.log("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
  for (const setup of SETUPS) for (const [g, t] of rowsOf(out.setups[setup])) {
    console.log(`| ${setup} | ${g} | ${t.keySale} | ${t.salePriceRight} | ${t.saleBothRight} | ${t.regularTaken} | ${t.wasInvented} | ${t.keyQuoted} | ${t.quotedRight} | ${t.quotedAsWas} | ${t.quotedAsPrice} | ${t.keyCodes} | ${t.codeRight} | ${t.codeWrong} | ${t.codeBlank} | ${t.codeExtra} |`);
  }
}
