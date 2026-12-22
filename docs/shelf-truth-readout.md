# Shelf truth (S0) — can Sommeasy read a real store shelf?

Branch `shelf-truth`, December 2026. A measurement session: nothing in `src/` changed, no migration, no deploy, nothing written to the production database. The harness is `scripts/shelf-truth/` (README there); the readings are `scripts/shelf-truth/captures/grocery-1/`. The photos, the account read for Part B, and both pages built from them stay outside the repository.

**Two rounds.** Round one, a grocery store, is measured first. Round two, a state wine store, has its own section near the end, and it holds the decision: **[go, on claude-sonnet-5-6](#round-two-the-state-store).** Where round one recommends A3, round two replaces it with A4.

## Short answer (round one)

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

## Round two: the state store

December 21, 2026. Sixteen full-size photos (4284×5712) of one state wine store: twelve of shelves, four of floor displays, where the price sign stands above open cartons. Same harness and same rules as round one: nothing in `src/` changed, no migration, no deploy, nothing written to the production database. Readings are in `scripts/shelf-truth/captures/state-store-1/`.

### Recommendation: go

**Go, on claude-sonnet-5-6 with the new brief (A4).** Where the price tag is in the photo, A4 read the right price for **95% of wines at this store and 94% on round one's five full-size grocery photos**: 330 of 349 tags across two very different stores. It gave no wine a neighbour's price, and it got every sale right.

Three limits come with that:

1. **It doesn't reach 80% of every wine at this store, and no reader could.** Of 233 wines, 50 have no price anyone can read in the photo, so the ceiling is 79%. A4 reached 77%.
2. **Dense photos are slow.** This store averaged 18 seconds a photo (31 at worst). The grocery averaged 38, and its worst photo took 45.7, just over the 45-second limit.
3. **Matching is now the weak part, not reading.** The engine findings below decide whether the right bottle is recommended, and they should be fixed before a shelf feature ships.

**What to build on:** a shelf route of its own on Sonnet 5.6 (not `CLAUDE_MODEL` for every route), the full-size photo, results shown as they arrive or a wait that says what it is doing, and "no price in the photo" as an ordinary answer.

### How sure this is

- **Only IMG_5634 and IMG_5641 were fully checked by hand**: 43 rows, 38 right, four fixed, one dropped as a duplicate. No price changed. Two rows on IMG_5643 and one price on IMG_5642 were spot-fixed, and those photos do not count as checked. The other fourteen photos' key is claude-opus-5-5's reading.
- On the two checked photos alone, A4 read 35 of 36 readable prices right, A3 35 and A3b 32. On round one's two checked photos A4 read 59 of 60.
- A4 ran once on each store. A3 and A3b ran twice on the grocery photos, and the same setup moved by up to seven wines in 187 between runs. Treat gaps smaller than that as luck.
- Both stores were photographed with care. A hurried or shared-through-chat photo is still round one's 43%.

### The pass bar

At least 80% of wines at the right price, and at most 45 seconds a photo.

| Setup | Store | Right price, every wine | Right price, tag in the photo | s / photo (worst) | Cost / photo |
|---|---|---|---|---|---|
| A3 (Sonnet 5.5, round one's brief) | state store | 171 / 233 (73%) | 171 / 188 (91%) | 12.4 (22.8) | 3.1¢ |
| A3b (Sonnet 5.5, new brief) | state store | 161 / 233 (69%) | 161 / 188 (86%) | 13.0 (26.3) | 3.3¢ |
| **A4 (Sonnet 5.6, new brief)** | **state store** | **179 / 233 (77%)** | **179 / 188 (95%)** | **17.9 (31.3)** | **4.3¢** |
| A3 | grocery, full size | 131, then 124 / 187 (70%, 66%) | 81%, then 77% | 22.1 (28.2) | 5.2¢ |
| A3b | grocery, full size | 119, then 123 / 187 (64%, 66%) | 74%, then 76% | 23.6 (28.2) | 5.7¢ |
| **A4** | **grocery, full size** | **151 / 187 (81%)** | **151 / 161 (94%)** | **38.4 (45.7)** | **8.3¢** |

A4 passes over tags in the photo at both stores. Over every wine it passes at the grocery and misses at the state store by three points, against a ceiling of 79%.

**Shelves and floor displays** (state store, tags in the photo):

| | Shelves (12 photos, 174 tags) | Floor displays (4 photos, 14 tags) |
|---|---|---|
| A3 | 159 (91%) | 12 (86%) |
| A3b | 149 (86%) | 12 (86%) |
| A4 | 167 (96%) | 12 (86%) |

The same two went uncredited in every setup: a sign cut through its price by the photo's edge, which the key left blank, and a small sign far behind the display.

### The model did it, not the brief

The new brief was written from a description of the tags before any reading ran, and it was not changed afterwards.

- **On prices it did not help Sonnet 5.5.** A3b read 10 fewer prices than A3 at the state store. At the grocery it read 119 and 123 against A3's 131 and 124, which is within the run-to-run spread. So it got no better there and may be slightly worse.
- **It is still needed for what the tags mean.** Round one's brief filed the "Quoted at" figure as this store's regular price on 35 of 40 cards, which would show shoppers a markdown that never happened. The new brief did that on none, in either model.
- The old brief was not run on Sonnet 5.6, so the split between model and brief is inferred from Sonnet 5.5.

### Misses, by cause

State store, all sixteen photos:

| Cause | A3 | A3b | A4 |
|---|---|---|---|
| Right | 171 | 161 | 179 |
| **Tag not in the photo** | 45 | 45 | 45 |
| Tag in the photo but unreadable, even to the key | 5 | 5 | 5 |
| Not read | 2 | 6 | 3 |
| Regular price taken for the sale price | 2 | 1 | 0 |
| Paired with the wrong wine | 0 | 3 | 0 |
| Wine found, price left blank | 6 | 10 | 0 |
| Misread | 2 | 2 | 1 |

A4's four real misses are small. One is a misread ($10.19 for $10.39, on a strip cut by the photo's edge). One is the far-off display sign, and one a wine cut by the right edge. The last it read at the right price but spelled too differently for the scorer to pair.

At the grocery, where round one's main worry was a price taken from the tag next door, A3 did that 10 and then 16 times and A3b 17 and then 15. **A4 did it zero times.** A price given to a wine with no readable price was rare: A3 three, A3b three, A4 one.

### Sales, quoted prices and store labels

| Of the key's | A3 | A3b | A4 |
|---|---|---|---|
| 30 wines on sale: sale and regular price both right | 27 | 27 | **30** |
| 40 "Quoted at" figures: kept apart and right | 0 | 37 | **38** |
| 40 "Quoted at" figures: filed as the regular price | 35 | 0 | 0 |
| 133 store labels caught | 119 | 122 | **131** |

A bigger card often still shows the regular price beside the sale tag, and the two can hang at opposite ends of the same bottles. A4 was never fooled by that.

### The same wine, close and far

Twenty-two wines are priced in two or more photos.

| Setup | Right in the closest photo | Right in the widest | Right in any |
|---|---|---|---|
| A3 | 20 | 21 | 21 |
| A3b | 21 | 17 | 22 |
| A4 | 22 | 21 | 22 |

**For A4, distance hardly matters for prices.** Its one miss in the wide view is the spelling case above. All six wines on both a floor display and a shelf were read right in both places by every setup. Going closer is worth it for item codes, not prices.

### Item codes can't replace name matching

| | Codes in the key | Right | Wrong | Blank |
|---|---|---|---|---|
| A4, close photos (nine wines or fewer) | 15 | **15** | 0 | 0 |
| A4, wide photos | 46 | 16 | 10 | 20 |
| A3b, all photos | 61 | 20 | 10 | 31 |

Close up, the code is dependable. On a normal shelf photo A4 gets a third of them, and when it gives a code there it is wrong about four times in ten, usually by one digit. A wrong code points at a different product, which is worse than no code. Seven of the ten were confirmed wrong, five on a hand-checked photo and two by eye. The other three are too small to be certain of even at full size, so the key may be the one that is wrong. The key itself could read a code on only 61 of 233 wines, often because a sale tag covers it.

**Use the code to confirm a match when there is one, and in a close-up "scan this tag" step. Don't build the match on it.** Color has to be checked too: this store sells a red and a white under one name, side by side.

### Engine findings, for the matching session

Not fixed here. The case was built from A4's reading: 188 distinct wines, 160 priced, 153 matches for the test palate. Repeats were joined by item code first, then name.

| Wine | Rank of 153 | Why |
|---|---|---|
| Mulderbosch Chenin Blanc, $14.99 | 6 | Region and grape both credited, plus reviews |
| Château Haut-Maurac, Médoc Cru Bourgeois, $14.99 | 7 | Médoc earns the broad Bordeaux credit; the sign prints a grape blend, which earns the rest |
| Château Greysac, Médoc Cru Bourgeois Supérieur, $28.99 on sale | 57 | The same broad Bordeaux credit and nothing else: no grape is printed |
| Barista Pinotage, $18.99 | 141 | Country only. Pinotage earns nothing |
| G.D. Vajra Langhe Nebbiolo, $24.99 | 4 | Grape, region, producer and reviews |
| G.D. Vajra Dolcetto, $19.99, and Barbera, $24.99 | 15, 16 | Region, producer and reviews; no grape credit |
| G.D. Vajra Albe Barolo, $42.99 | 18 | Scored without its grape: nothing told the engine that Barolo is Nebbiolo |

1. **Class still counts for nothing** (round one's finding a). Two Médoc Crus Bourgeois sit fifty places apart because one sign prints its grapes and the other doesn't.
2. **A place that implies a grape doesn't supply it.** Barolo is Nebbiolo by law, but the engine credits the grape only when the tag or label prints it.
3. **A producer the engine doesn't place scores zero.** David Finlayson's Pepper Pot, a South African red, scored nothing, so it landed in the case as the "adventure" when it should have been a match. This is the cousin of round one's finding c.
4. **A blend's minor grape still scores like a varietal** (round one's finding b). Château Saint-Sulpice takes a slot on its Malbec again.
5. **One wine under two house names isn't recognized.** A shelf wine that is in the test palate's journal under a different house name got no journal flag and no favorite's credit from the engine, and ranked 32nd.
6. **A named estate drowns everything else.** Wines from estates named in the quiz score 9.0 and the next best wine 5.6, so one large producer takes both of the "best two" slots.
7. **Name matching drops color words.** "Rouge", "Blanc" and "Rosso" are ignored by the harness's matcher. It took a producer's other wines for a journal bottle until the case builder required every word.

### What to tell a shopper

Hold the phone so the rail under the lowest shelf is in the picture. Forty-five of A4's 54 misses are wines whose tag was never in the photo. Nothing else a shopper does would help as much.

### Cost

| | |
|---|---|
| Answer key (Opus 5.5) | $5.44 |
| A3, A3b and A4 at the state store | $1.71 |
| A3b and A4 on the grocery photos | $0.70 |
| A3 and A3b again on the grocery photos | $0.54 |
| Paper case notes (four builds) | $0.04 |
| **Recorded total** | **$8.42** |

A first start of A3 and A4 was interrupted before it saved anything. Those calls are not in the total and would have cost at most 46¢.

### Departures from the brief

- **A4 also read the grocery photos, and A3 and A3b read them twice.** Neither was asked for. The first tests the winning setup at the other store, and the second shows how much a score moves by luck.
- **A step was added to the answer key.** Wide rows are read in two overlapping halves, and a wine at the cut could be listed twice. `key.mjs`'s tidy step joins those and prints each change. One price the key had missed (a strip cut by the photo's edge on IMG_5642) was added by eye before any reading ran, and confirmed later.
- **A4 runs at low effort.** Sonnet 5.6 can't turn thinking off as A3 does, and low is the nearest setting. Its image limits and price are the same as Sonnet 5.5's.

## Files

- `scripts/shelf-truth/` — `prepare.py` (orientation, metadata), `img.py` (crops), `lib.mjs` (calls, prices, image tiers), `key.mjs` (the answer key), `checksheet.mjs` (the check sheet), `compress-a1.mjs` (production's compression in Chromium), `brief.mjs` (the shelf brief and schema), `read.mjs` (A1, A2, A3), `match.mjs` (name pairing and merges), `score.mjs` (scores, applies the check sheet's corrections), `misses.mjs` (price misses by cause), `capture.mjs` (writes the captures, refusing dates, addresses and emails). Each takes a photo folder or a work folder as its argument.
- Added in round two: `repeats.mjs` (the same wine in several photos), the `layout`, `crops`, `rows` and `tidy` stages of `key.mjs`, and A3b and A4 in `read.mjs`.
- `scripts/shelf-truth/captures/state-store-1/` — round two's key, readings, scores, misses and repeats. `captures/grocery-1-again/` — the second A3 and A3b runs on the grocery photos.
- `scripts/shelf-truth/captures/grocery-1/` — the key (and corrected key), each setup's readings, the scores and the misses: wine names, prices and labels only.
