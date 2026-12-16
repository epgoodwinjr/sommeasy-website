// The shelf brief: what A2 and A3 ask of a store photo. Written for the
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
