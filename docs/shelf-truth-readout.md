# Shelf truth (S0) — can Sommeasy read a real store shelf?

Branch `shelf-truth`, December 2026. A measurement session: nothing in `src/` changed, no migration, no deploy, nothing written to the production database. The harness is `scripts/shelf-truth/` (README there); the readings are `scripts/shelf-truth/captures/grocery-1/`. The photos, the account read for Part B, and both pages built from them stay outside the repository.

## Short answer

**Yes, with a newer model and the full photo — not with today's scanner.** On nine photos of one grocery store's wine aisle:

- **Today's scanner (A1)** read the right price for **17% of the wines whose tag is in the photo**, took 42 seconds a photo (57 at worst), and invented wines that aren't on the shelf. It fails a shelf by construction (below).
- **A3 — a shelf brief on claude-sonnet-5-5, the whole photo at up to 2,576px —** read the right price for **81% of the wines whose tag is in a full-size photo** (90% on the two photos Ed checked by hand), in 22 seconds a photo (28 at worst), for about five cents a photo. **It meets the pass bar on full-size photos, counted by the tags in the photo. Counted by every wine in the key, it reaches 70% and does not.**
- **Small photos defeat every setup, the answer key included.** The 1,024px photo gave one readable price to Opus at full resolution and none to any setup.

## How it was measured

| | |
|---|---|
| Photos | Nine phone photos of one store's aisle (`grocery-1`): five at 2,576px on the long side, three at 1,280px, one at 1,024px. Orientation applied and every byte of metadata stripped before any API call (`prepare.py`, Pillow — see Departures). |
| Answer key | claude-opus-5-5 at full resolution: one call finds the shelf rails and section signs, then each shelf row is read as its own overlapping crop (15% above and below) and the rows are merged. 309 wines, $2.44. |
| Hand check | **Only two photos were checked by hand: IMG_5608 and IMG_5612** (76 rows, every one marked). 71 right; four fixed (Trinch!, Laroche La Chevalière and Mary Taylor by name; the Argyle to $27.99 with Great Price); one dropped (its $27.99 tag is the Argyle's, and the slot beside it is empty); two added (Chiara Condello at $24.99 and Chapoutier Belleruche at $17.99, both on a side shelf at the photo's edge). The corrected key has 310 wines. **The other seven photos' key is Opus's reading, unchecked**: on the two that were checked it was right on 71 of 76 rows and missed two wines, so expect a few key errors on the others, in either direction. |
| A1 | Today's scanner exactly as production runs it: MatchList's `compressImage` run in Chromium (1,200px, JPEG 0.7), then the real `/api/parse-wine-list` POST handler on `CLAUDE_MODEL` (claude-sonnet-4-6). |
| A2 | A new shelf brief (`brief.mjs`) on `CLAUDE_MODEL`, the photo cut into two overlapping halves (top 57.5%, bottom 57.5%), each at that model's full size, merged. |
| A3 | The same brief on claude-sonnet-5-5, the whole photo at the high-resolution tier (up to 2,576px), thinking off (`between_tools`). |
| Scoring | `score.mjs` pairs each setup's wines with the key's by name (both ways for merges, one-to-one), then counts prices to the cent. `misses.mjs` sorts every key wine without a right price into one cause. |

Every model ID asked for was available. Prices: claude-sonnet-4-6 from `rateLimit.js` ($3 / $15 per million tokens); `rateLimit.js` lists no others, so claude-sonnet-5-5 at $2 / $10 and claude-opus-5-5 at $4 / $20 (Anthropic's published prices).

## Accuracy

Two denominators. **Every key wine** counts bottles whose tag is cut off or hidden, which no reader could price. **Tag in the photo** leaves those out (the key has neither a price nor any tag text for them).

| Setup | Photos | Key wines | Found | Invented | Right price, of every key wine | Right price, of tags in the photo | s / photo (worst) | Cost / photo |
|---|---|---|---|---|---|---|---|---|
| A1 today | 2,576px | 187 | 131 (70%) | 41 | 26 (14%) | 26 / 161 (16%) | 51.0 (56.8) | 9.7¢ |
| | 1,280px | 80 | 40 (50%) | 24 | 9 (11%) | 9 / 53 (17%) | 34.0 (44.2) | 6.6¢ |
| | 1,024px | 43 | 11 (26%) | 9 | 0 | 0 / 1 | 25.5 | 4.2¢ |
| | **all** | 310 | 182 (59%) | 74 | **35 (11%)** | **35 / 215 (16%)** | 42.5 (56.8) | 8.0¢ |
| A2 halves, Sonnet 4.6 | 2,576px | 187 | 139 (74%) | 9 | 102 (55%) | 102 / 161 (63%) | 17.5 (19.7) | 5.7¢ |
| | 1,280px | 80 | 49 (61%) | 11 | 20 (25%) | 20 / 53 (38%) | 11.6 (13.8) | 3.9¢ |
| | 1,024px | 43 | 12 (28%) | 6 | 0 | 0 / 1 | 9.3 | 3.4¢ |
| | **all** | 310 | 200 (65%) | 26 | **122 (39%)** | **122 / 215 (57%)** | 14.6 (19.7) | 4.8¢ |
| **A3 whole, Sonnet 5.5** | **2,576px** | 187 | **164 (88%)** | **2** | **131 (70%)** | **131 / 161 (81%)** | **22.1 (28.2)** | **5.2¢** |
| | 1,280px | 80 | 61 (76%) | 3 | 23 (29%) | 23 / 53 (43%) | 13.7 (14.6) | 2.9¢ |
| | 1,024px | 43 | 9 (21%) | 8 | 0 | 0 / 1 | 9.3 | 2.2¢ |
| | **all** | 310 | 234 (75%) | 13 | **154 (50%)** | **154 / 215 (72%)** | 17.9 (28.2) | 4.1¢ |

On the two hand-checked photos alone (both full size), A3 found 70 of 77 wines, invented none, and read 56 prices right: **73% of every key wine, 90% of the 62 tags in the photos.** It caught all eleven "Great Price" labels on them.

Other measures (all nine photos):

- **Unit price taken for the bottle price: zero, in every setup.** The tags print a price per ounce beside the bottle price; nothing read one for the other.
- **Store labels caught** (39 in the key): A1 0, A2 26, A3 28. A1's schema has nowhere to put them.
- **Section signs caught** (181 wines sit under a sign): A1 96, A2 59, A3 120.
- **Names the real engine recognizes** (matchEngine's photo path finds a producer, region, grape or country): A1 235 of 256, A2 199 of 226, A3 225 of 247 — about nine in ten for every setup. Recognition isn't the problem; reading is.

**The pass bar** (≥80% of the answer key's wines with the right price, ≤45s a photo), on the best setup, A3:

| Counted over | Full-size photos | All nine photos |
|---|---|---|
| Every key wine | 70% — **fails** | 50% — fails |
| Wines whose tag is in the photo | 81% — **passes** | 72% — fails |
| Seconds a photo | 22 (28 at worst) — passes | 18 (28 at worst) — passes |

A3 passes only on full-size photos, and only when a cut-off tag isn't held against it. The small photos pull the nine-photo numbers down. Most of their misses are tags too small for even the key to read; they count as "tag not in the photo", which is generous to the reader there.

## A3's price misses, by cause

Every key wine without a right price from A3 (`misses-A3.json`):

| Cause | 2,576px | 1,280px | 1,024px | All |
|---|---|---|---|---|
| Right | 131 | 23 | 0 | 154 |
| **Tag not in the photo** (cut off at a frame edge, hidden behind a bottle, or a top shelf with no rail in frame) | 26 | 27 | 42 | 95 |
| Tag in the photo but unreadable, even to the key | 3 | 0 | 0 | 3 |
| Wine not read at all | 11 | 9 | 1 | 21 |
| **Paired with the wrong wine** (A3's price is another wine's tag on the same photo) | 10 | 4 | 0 | 14 |
| **Misread**: the wine found, price left blank | 6 | 13 | 0 | 19 |
| **Misread**: a wrong price that isn't a neighbour's | 0 | 4 | 0 | 4 |

On full-size photos, **cut-off tags are the largest cause (26)**. Next come wines read but not priced, or priced from a neighbour (27 between them), then wines missed outright (11). "Paired with the wrong wine" is inferred: A3's price equals another tag's on the photo. Shelf prices bunch at .99, so a few of those 14 could be honest misreads that happen to match.

The neighbour errors cluster in the value tiers, where tags sit edge to edge under similar bottles. On IMG_5611, Simi read $24.99 (tag $19.99), Alamos $11.99 ($14.99), and Natura $13.99 ($11.99). On IMG_5614, Mark West read $11.99 ($12.99), Natura $10.99 ($11.99), and Alias $11.99 ($10.99): each took the price of the tag one slot over. The reader doesn't fail randomly; it shifts by one tag where a row is dense.

## What the tags carry

- **Name, by type more than producer.** Tags name the wine the way the store files it ("Medoc Bordeaux Rouge | $28.99 | Great Price", "Bourgogne Pinot Noir | $17.99", "Sangiovese Riserva | $1.03 | $25.99 ea"), often without the producer. **The label identifies the wine; the tag prices it.** A reader has to join the two by position, which is where neighbour errors come from. A tag alone can't tell two Bordeaux Rouges apart, and a label alone has no price.
- **Bottle price**, usually the largest number, sometimes with "ea".
- **Unit price per ounce** beside it, on 62 of the key's wines, in several forms: "$1.97 per oz", "Unit Price $3.35 per OUNCE", "79¢ / oz", or a bare "79¢". It is never the bottle price, and no setup confused the two.
- **The store's own labels.** "Great Price" (37 wines; the store's label, not a markdown — the paper case shows it as the store's, never as a deal of ours); one "Non GMO".
- **No sale tags** in these photos (no yellow sale or blue Prime tag in the key). The brief's `was_price` and sale kind are untested here.
- **Size:** one 1-litre bottle; everything else 750ml.
- **Section signs:** CABERNET, OTHER RED VARIETALS, SPARKLING, ROSE above four of the nine photos. The rest of the aisle had none in frame.
- **The label can carry what the tag doesn't.** Château Saint-Sulpice's label prints "Merlot · Cabernet · Malbec", with the 2023 and 2024 vintages side by side on the shelf. A3 put Malbec in its grape field from the label, not by inference.

## Failure examples

- **A1 lists bottles, not wines.** Today's prompt reads "a restaurant wine list" and returns one entry per bottle it sees, so two or three facings become two or three entries, often at different prices ("Domaine Rautanne" with no price and again at $56.99). After merging, 74 entries matched nothing in the key.
- **A1 invents.** "Cousin du Réduit"; "Croquante" at $17.99 when the tag says La Croquante Brouilly $38.59; "Bourgogne Pinot Noir" at $111.99 for a $17.99 tag; Dogajolo read as "Toscane $25.99" for a $13.99 tag. At 900×1,200 a tag is a few pixels tall, and the model fills the gap.
- **A1 fails worst on the photos most worth reading.** IMG_5611 and IMG_5617 are full size and full of readable tags. A1 read no price right on either (A3: 26 and 29).
- **MatchList caps every photo at 900×1,200** (1,200px on the long side, then JPEG 0.7, then 1,024 / 0.6 if still over 2MB). Production never sees more of a shelf than that, however good the phone. That is less than Sonnet 4.6 can take (about 1,280×960 on a 4:3 photo, set by its 1,568-token cap), and about a third of the high-resolution tier.
- **Cut-off top shelves.** The top row of most photos shows bottles whose tags sit on a rail out of frame; 26 of A3's 56 full-size misses are those.
- **Small photos.** On the 1,024px photo Opus, reading at full resolution row by row, priced one wine of 43; every setup priced none. Of the 1,280px photos' 80 wines, 27 had a tag no reader could see.
- **Halves (A2) cost accuracy.** Cutting the photo in two at Sonnet 4.6's full size beat A1 by a wide margin, but lost to A3's whole photo on every measure but speed. The overlap duplicates wines that then have to be merged, and each half loses the context of the other.

## Recommendation

**A3 for a shelf: claude-sonnet-5-5, a shelf brief, the whole photo at full resolution (up to 2,576px).** It found 88% of the wines on full-size photos, read 81% of the visible tags right, invented two wines in 187, and took 22 seconds and five cents a photo. That is faster and cheaper than today's scanner, and far more accurate. Before any build, three things follow from this:

1. **A shelf can't go through today's path.** The client caps the photo at 1,200px and the route's brief is written for a restaurant list. A shelf feature needs its own upload size and its own brief (`brief.mjs` is a starting point, not a final prompt).
2. **The model is a decision of its own.** `CLAUDE_MODEL` is Sonnet 4.6 for every route. A3 needs Sonnet 5.5 for one route; changing the model for the menu routes too would need its own replay.
3. **Neighbour pairing is the error to design around.** A confirmation step that shows the tag crop beside each read price would catch most of the remaining misses. So would a second, closer photo of a dense row.

## What to shoot at the state store

For the Fine Wine & Good Spirits trip, through the same harness:

- **Send the original photo.** Not a screenshot, not a photo shared through a chat app, which shrinks it to around 1,280px. Full-resolution originals are the difference between 81% and 43% here.
- **One section at a time, tags in frame.** Frame each shot so the price rail under the lowest row and the rail under the highest row are both visible. A top shelf whose rail is out of frame is a shelf no reader can price.
- **Straight on, at the shelf's middle height,** a step or two back. Angled tags (the side shelf on IMG_5608) were missed by every setup and by the key.
- **Include the section sign** where there is one. It is the only place the store says Cabernet or Sparkling.
- **Two photos of a dense value row** rather than one, if the tags sit edge to edge. That is where the reader takes a neighbour's price.
- **A note of any sale tag**, if the store uses them: this store's photos had none, so reading a sale price and a regular price is untested.

## Part B — a paper case, with engine findings for the build

Part B read the test palate, read-only (profile, accumulation and journal, with the service role, writing nothing), and built three cases from A3's reading of all nine photos as one store, scored by the real engine (`entriesFromVision` → `matchWinesAgainstDNA` with the test palate's journal feedback signals): "Just a few" (four bottles, the most a Pennsylvania grocery sells at a time), "Stock up" (a dozen, an illustration) and "Best two" (the best two at up to $35), each compared with the trip's purchases. The page and the palate stay outside the repo. What carries over to the build, without personal detail:

- **A journal bottle on the shelf surfaces.** A wine the test palate had rated was read on the shelf at its tag price, carried the picks' journal flag, and ranked first of 137 matches.
- **One bottle bought on the trip was in no photo**, so it is left out of every reading score. Read as a name alone, the engine scores it above several case picks.
- **A price read wrong lands in a case.** A3 read a $17.99 Anjou Blanc at $10.99 (a neighbour's tag), and it took an under-$15 slot. The case page now flags a pick whose read price disagrees with the key. A shelf feature would need the same check, from the confirmation step above.

**Engine findings — listed for the build, not fixed here:**

a) **Appellation and class earn no more than the broad region.** The Greysac (Médoc Cru Bourgeois Supérieur 2019, $28.99) ranks 25th of 137 for a test palate whose loved wines include another Médoc Cru Bourgeois. The engine credits only the broad region: Médoc resolves to Bordeaux for three points, and "Cru Bourgeois" counts for nothing. A palate that loves a Médoc Cru Bourgeois should find the next one near the top.

b) **A blend's minor grape scores like a varietal.** Château Saint-Sulpice Bordeaux Rouge ($19.99) outranks the Greysac on its Malbec. The grape is printed on the label ("Merlot · Cabernet · Malbec"), and the engine gives the third grape of a Bordeaux blend the same credit as a single-varietal Malbec.

c) **A grape that implies a country doesn't supply it.** Barista Pinotage scores nothing for a palate that loves South Africa, because no country was read from its tag or label. Pinotage alone points to South Africa. (The note-writer made the same inference, "from South Africa", that the engine did not.)

## Cost

| | |
|---|---|
| Answer key (Opus, 9 layouts + row reads) | $2.44 |
| A1 (and one probe call) | $0.72 + $0.09 |
| A2 (run twice: the first reading was stored with an early, wrong merge rule) | $0.43 + $0.45 |
| A3 | $0.37 |
| Paper case notes (two builds, one call each) | $0.02 |
| **Total** | **about $4.53** |

## Departures from the brief

- **Pillow, not sips, to apply orientation and strip metadata.** sips can't strip metadata, and it reported no orientation where Pillow found one and turned the photos upright. Pillow is already used by `scripts/scan-truth/render.py`; nothing was added to `package.json`. `prepare.py` checks that no metadata survives in what it writes.
- **The scorer's merge rule was fixed mid-session.** The first rule merged two different wines whenever one name contained the other at the same price ("Beaujolais-Villages" $18.99 swallowed "Georges Duboeuf Beaujolais-Villages" $18.99). Within one reading, only word-for-word repeats now merge. Across a reading's two halves, the names must agree both ways. Every number above uses the fixed rule; A2 was re-run because its first stored reading used the old one.

## Files

- `scripts/shelf-truth/` — `prepare.py` (orientation, metadata), `img.py` (crops), `lib.mjs` (calls, prices, image tiers), `key.mjs` (the answer key), `checksheet.mjs` (the check sheet), `compress-a1.mjs` (production's compression in Chromium), `brief.mjs` (the shelf brief and schema), `read.mjs` (A1, A2, A3), `match.mjs` (name pairing and merges), `score.mjs` (scores, applies the check sheet's corrections), `misses.mjs` (price misses by cause), `capture.mjs` (writes the captures, refusing dates, addresses and emails). Each takes a photo folder or a work folder as its argument.
- `scripts/shelf-truth/captures/grocery-1/` — the key (and corrected key), each setup's readings, the scores and the misses: wine names, prices and labels only.
