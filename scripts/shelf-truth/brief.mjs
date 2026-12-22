// The shelf briefs. SHELF_BRIEF (round one, a grocery) is what A2 and A3 ask of
// a store photo; SHELF_BRIEF_2 (round two, below) is what A3b and A4 ask.
// Neither is edited once a reading has used it: a change is a new brief.
//
// SHELF_BRIEF: Written for the
// engine — the fields entriesFromVision reads, plus the few a shopper needs
// (the unit price kept apart so it can't be taken for the price, the store's
// labels, a sale) — and nothing else, because output tokens are most of the
// wait. JSON only, through output_config's json_schema, as the somm route does.

const nul = (type) => ({ anyOf: [{ type }, { type: "null" }] });

export const SHELF_SCHEMA = {
  type: "object",
  properties: {
    page_kind: { type: "string", enum: ["shelf", "list", "label"] },
    wines: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          producer: nul("string"),
          vintage: nul("string"),
          price: nul("number"),
          unit_price: nul("number"),
          was_price: nul("number"),
          labels: {
            type: "array",
            items: {
              type: "object",
              properties: { text: { type: "string" }, kind: { type: "string", enum: ["label", "sale"] } },
              required: ["text", "kind"], additionalProperties: false,
            },
          },
          size: nul("string"),
          section: nul("string"),
          color: { anyOf: [{ type: "string", enum: ["red", "white", "rosé", "sparkling"] }, { type: "null" }] },
          variety: nul("string"),
          region: nul("string"),
          country: nul("string"),
        },
        required: ["name", "producer", "vintage", "price", "unit_price", "was_price", "labels", "size", "section", "color", "variety", "region", "country"],
        additionalProperties: false,
      },
    },
  },
  required: ["page_kind", "wines"],
  additionalProperties: false,
};

export const SHELF_BRIEF = `You are reading a photo taken in a wine store or at a wine list. First say what it is (page_kind): "shelf" for bottles on store shelves with price tags, "list" for a printed wine list or menu, "label" for one bottle's label. Then read every wine.

On a shelf:
- Read every facing — every bottle you can see, including the ones at the edges and on cut-off shelves — and every price tag. One entry per distinct wine: several bottles of the same wine side by side are one entry.
- Pair each wine with its own tag on the shelf edge under it. Tags are not always centred under their bottles: match them by the producer and wine name printed on the tag, not by position alone. A tag whose bottles are sold out is still a wine. A wine whose tag you can't see or can't read has price null.
- price is the BOTTLE price: the large price for one bottle. A tag also prints a small unit price (per ounce, per liter, per 100ml) — that goes in unit_price, never in price. If a sale price is printed, price is the sale price and was_price the regular price. If you can't read the price clearly, price is null — never guess it.
- labels: every badge or flag on a tag, word for word ("Great Price", "Local", "Organic", "Staff Pick"). kind "sale" only for a temporary markdown (a sale tag, a member deal); a store's own standing label is kind "label".
- section: the section sign that hangs over the wine (CABERNET, SPARKLING, ROSE…) if one shows, else null.
- size: only if the bottle isn't 750ml ("1.5L", "375ml", "3L box"); else null.

On a list or a label, read the wines the same way: price is the bottle price, null when there is none.

For every wine:
- name: producer, wine and vintage as the label and tag show them, in the original spelling and accents.
- producer, vintage: when shown.
- color: "red", "white", "rosé" or "sparkling" (Champagne, Cava, Prosecco, Crémant, any bottle-fermented or sparkling wine), or null.
- variety: the grape or grapes when the label, the tag or the name shows them ("Pinot Noir", "Cabernet Sauvignon-Merlot blend"); null if not shown.
- region, country: when the label, the tag or the name shows them (an appellation is a region: "Médoc", "Langhe", "Willamette Valley"); null if not shown.
Null is better than a wrong value.`;

// Round two: a store where one wine can carry up to three tags (a strip on the
// rail, a sale tag hanging from it, a bigger card), where a card may quote a
// price from elsewhere, where item codes are printed, and where some wine
// stands in cartons on the floor with its sign above. Written from the
// description of the tags before any reading of that store was scored.
const { name, producer, vintage, price, unit_price, was_price, ...rest } = SHELF_SCHEMA.properties.wines.items.properties;
const wine2 = { name, producer, vintage, item_code: nul("string"), price, was_price, quoted_price: nul("number"), unit_price, ...rest };
export const SHELF_SCHEMA_2 = {
  ...SHELF_SCHEMA,
  properties: {
    ...SHELF_SCHEMA.properties,
    wines: { type: "array", items: { type: "object", properties: wine2, required: Object.keys(wine2), additionalProperties: false } },
  },
};

export const SHELF_BRIEF_2 = `You are reading a photo taken in a wine store or at a wine list. First say what it is (page_kind): "shelf" for bottles on store shelves or in a floor display with price tags, "list" for a printed wine list or menu, "label" for one bottle's label. Then read every wine.

In a store:
- Read every wine you can see, including the ones at the edges and on cut-off shelves, and every price tag. One entry per distinct wine: several bottles of the same wine, or the same wine in two places, are one entry. The same wine in two sizes is two entries. A tag whose bottles are sold out is still a wine.
- Where the tags are. On shelves, a wine's tags are on the rail UNDER its bottles, or hang down from that rail; a hanging tag or card often covers the necks of the bottles on the shelf below, but it belongs to the wine ABOVE it. In a floor display, bottles stand in open cartons and the price sign stands ABOVE them.
- Pair each wine with its own tags by the producer and wine name printed on them, not by position alone: tags are not always centred under their bottles.
- One wine can carry several tags: a small strip with the regular price, a sale tag hanging from it ("Now Only $28.99, You Save $3.00"), and a bigger card. Read them together as one wine.
- price is what you would pay for one bottle today: the "Now Only" or sale price when there is one, otherwise the regular price. was_price is this store's own regular price when the wine is on sale, else null. A bigger card may still show the regular price beside a sale tag: the sale tag wins. "You Save" is an amount saved, never a price.
- quoted_price: a price the tag quotes from elsewhere ("Quoted at $30"). It was never this store's price, so it never goes in price or was_price. Null if none.
- unit_price: the small price per ounce, liter or 100ml. Never in price.
- If you can't see or can't read a price clearly, it is null. Never guess it, and never borrow a neighbour's.
- item_code: the store's item number printed on the strip or the card ("Code 100066212", or a bare number such as 000084580), digits only. Not the digits under a barcode. Null if you can't read every digit.
- labels: the store's own badges on the tags, word for word ("Great Price", "Staff Pick", "Premium Collection", "Chairman's Selection"), kind "label"; a temporary markdown ("Sale") is kind "sale". Leave out scores, reviews, tasting notes, sale dates and any other small print.
- section: the section sign that hangs over the wine (CABERNET, SPARKLING, ROSE…) if one shows, else null.
- size: only if the bottle isn't 750ml ("1.5L", "375ml", "3L box"); else null.

On a list or a label, read the wines the same way: price is the bottle price, null when there is none.

For every wine:
- name: producer, wine and vintage as the label and tag show them, in the original spelling and accents.
- producer, vintage: when shown.
- color: "red", "white", "rosé" or "sparkling" (Champagne, Cava, Prosecco, Crémant, any bottle-fermented or sparkling wine), or null.
- variety: the grape or grapes when the label, the tag or the name shows them ("Pinot Noir", "Cabernet Sauvignon-Merlot blend"); null if not shown.
- region, country: when the label, the tag or the name shows them (an appellation is a region: "Médoc", "Langhe", "Willamette Valley"); null if not shown.
Null is better than a wrong value.`;
