// Telling two readings of one wine apart from two wines: name similarity,
// the merge of overlapping crops, and the one-to-one pairing a reading is
// scored by. Pure — no network, no files.

import { fold } from "./lib.mjs";

// Words that say nothing about which wine it is
const STOP = new Set(("a an and the of de du des la le les el los las di del della da do dos das en et " +
  "chateau domaine bodega bodegas cantina tenuta weingut winery wines wine vineyards vineyard estate cellars " +
  "family famille maison red white rose rouge blanc tinto bianco rosso vin vino doc docg aoc aop igt dop " +
  "partial label tag wording unclear unknown ea").split(" "));

export function tokens(s) {
  return fold(s).split(" ").filter((t) => t && !STOP.has(t) && !/^(19|20)\d\d$/.test(t) && !/^\d+$/.test(t));
}

function editDistanceAtMost1(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}
const tokEq = (a, b) => a === b || (a.length >= 5 && b.length >= 5 && (a.startsWith(b) || b.startsWith(a))) ||
  (a.length >= 6 && b.length >= 6 && editDistanceAtMost1(a, b));

// Share of the shorter name's words the other name also has (0..1)
export function nameSim(a, b) {
  const A = [...new Set(tokens(a))], B = [...new Set(tokens(b))];
  if (!A.length || !B.length) return 0;
  const [small, big] = A.length <= B.length ? [A, B] : [B, A];
  const hit = small.filter((t) => big.some((u) => tokEq(t, u))).length;
  return hit / small.length;
}

// A store's item code, with leading zeros dropped: a strip prints 000084580
// where a card prints 84580
export const codeKey = (c) => String(c ?? "").replace(/\D/g, "").replace(/^0+/, "") || null;
export const sameCode = (a, b) => codeKey(a) != null && codeKey(a) === codeKey(b);

// Photos grouped by size (the reader sees every photo over about 1,676 × 2,235
// px resized to that) and by layout
export const sizeGroup = (longEdge) => (longEdge >= 2000 ? "over 2,000px" : longEdge >= 1200 ? "1,200–2,000px" : "under 1,200px");
export const layoutGroup = (keyPhoto) => (keyPhoto.layout === "floor_display" ? "floor displays" : "shelves");
// Its tag shows in the photo, readable or not
export const tagged = (w) => w.price != null || Boolean(w.tag_text);

const wineText = (w) => [w.producer, w.name].filter(Boolean).join(" ");

// Share of the LONGER name's words the shorter one has: high only when the
// two names say the same thing, not when one is a generic part of the other
// ("Beaujolais-Villages" inside "Georges Duboeuf Beaujolais-Villages")
export function nameSimBoth(a, b) {
  const A = [...new Set(tokens(a))], B = [...new Set(tokens(b))];
  if (!A.length || !B.length) return 0;
  const [small, big] = A.length <= B.length ? [A, B] : [B, A];
  return big.filter((t) => small.some((u) => tokEq(t, u))).length / big.length;
}

// One list repeats a wine only verbatim (one entry per bottle); overlapping
// crops read one wine twice in two lists, in words that may differ. Keep one,
// filling its gaps.
export function mergeReadings(lists) {
  const out = [];
  for (const [li, list] of lists.entries()) {
    for (const w of list) {
      const samePrice = (o) => o.price == null || w.price == null || o.price === w.price;
      const same = out.find((o) => (fold(wineText(o)) === fold(wineText(w)) && o.price === w.price) ||
        (o._list !== li && nameSim(wineText(o), wineText(w)) >= 0.75 && nameSimBoth(wineText(o), wineText(w)) >= 0.5 && samePrice(o)));
      if (!same) { out.push({ ...w, _list: li }); continue; }
      for (const [k, v] of Object.entries(w)) {
        if (same[k] == null || (Array.isArray(same[k]) && !same[k].length && Array.isArray(v) && v.length)) same[k] = v;
      }
    }
  }
  return out.map(({ _list, ...w }) => w);
}

// Pair a reading's wines with the key's, one to one. A pair needs half the
// shorter name's words, or a third of them and the same price.
export function pairWithKey(keyWines, readWines) {
  const cand = [];
  keyWines.forEach((k, i) => readWines.forEach((r, j) => {
    const sim = nameSim(k.name + " " + (k.tag_text || ""), wineText(r));
    const sim2 = nameSim(k.name, wineText(r));
    const s = Math.max(sim, sim2);
    const samePrice = k.price != null && r.price === k.price;
    const both = Math.max(nameSimBoth(k.name, wineText(r)), nameSimBoth(k.name + " " + (k.tag_text || ""), wineText(r)));
    if (s >= 0.5 || (s >= 0.34 && samePrice)) cand.push({ i, j, score: s + (samePrice ? 0.3 : 0) + 0.2 * both });
  }));
  cand.sort((a, b) => b.score - a.score);
  const usedK = new Set(), usedR = new Set(), pairs = [];
  for (const c of cand) {
    if (usedK.has(c.i) || usedR.has(c.j)) continue;
    usedK.add(c.i); usedR.add(c.j); pairs.push(c);
  }
  return pairs;
}
