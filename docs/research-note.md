# RangDesk | رنگ ڈیسک: research note and design decisions

Date: 13 Dec 2026. Status: design stage. Nothing is implemented yet. The design canvas is waiting for approval.

## Sources reviewed

| Source | Reachable | What we took from it (paraphrased) |
|---|---|---|
| https://uptrendpos.com/industries/paint-store-pos-software/ | Yes | Shade × pack variants with their own stock and price. Units include litre, gallon, drum and piece, plus loose paint. A4 quotations that convert to a sale. Udhaar khata for painters and contractors. Low-stock alerts, purchase orders, goods receipts (GRN), supplier ledger. Damage entries and stock audits. Hold bill, barcode scan, cash shifts. The page says it has no tinting-machine integration or colour formulas. |
| https://www.epicor.com/en-us/products/retail-management-systems-rms/decor-fusion/ | **No (HTTP 403)** | Gap. Nothing taken from it. Requirements fill this gap. |
| https://www.berger.com.pk/decorative-paints | Yes | Product families listed under Interior, Exterior, Ancillary and Wood Pro. Families relevant to the seed include Red Oxide Primer, Synthetic UnderCoat, Aluminium Paint, Sanding Sealer, Gloss Lacquer, Matt Lacquer and Synthetic Clear Varnish. No prices or shade codes are published there. |
| https://www.dulux.com.pk/en/products | Yes | Categories: Interior, Exterior, Primer, Special product, Waterproofing. Type filters include Enamel, Primer, Putty, Sealer, Thinner, Undercoat, Varnish and Wood lacquer. No prices or shade codes. |

## Decisions

1. **Brands in the seed.** "Berger" is used only for product families that appear on Berger's own page: Red Oxide Primer, Synthetic Undercoat, Aluminium Paint, Gloss/Matt Lacquer, Synthetic Clear Varnish and Sanding Sealer. Every other SKU uses the brand **"Generic (demo)"**. No official shade codes, SKUs or product images are invented, and the seed leaves the shade-code field empty.
2. **Prices and stock** are illustrative demo values. This is stated in the seed docs and on the POS screen.
3. **Pack sizes.** Each pack stores a local label (Quarter, Gallon, Drum, Bag, Bottle, Piece) **and** an explicit numeric size and unit. The demo uses Gallon = 3.64 L, but this is only a stored value, never a global constant.
4. **Variants.** A product family has many SKUs (shade × pack), and each SKU has its own stock. A tile with variants opens a shade and pack picker. A single-SKU tile adds straight to the cart.
5. **Tinting.** Manual only. Recipes are entered by the operator. There is no machine integration and no invented formulas.
6. **Visual system (v2, after first review).**
   - **Light mode:** warm `#F2EFE8` background, white cards, a deep green-black sidebar `#10211D` and an emerald-teal accent `#00806B`.
   - **Dark mode:** `#0C1110` background, raised surfaces at `#141A19` and `#1A2220`, and the accent `#2EC4A6`.
   - **Chart colours:** light uses `#00806B / #C07A12 / #3D6FD1 / #C2532E`, dark uses `#14A88C / #C98A26 / #6E95EC / #E0714A`. Both sets pass the colour-blind and contrast checks.
   - **Fonts:** Plus Jakarta Sans for English and numbers. Noto Nastaliq Urdu for Urdu, with line-height 2.
   - **Responsive layout:**
     - Desktop: 248 px sidebar.
     - At 1240 px and below: the sidebar shrinks to an 80 px icon rail.
     - At 760 px and below: a bottom navigation bar replaces the sidebar, and the bill becomes a drawer.
   - **Right-to-left text:** numbers, SKUs and phone numbers stay left-to-right inside Urdu text (`unicode-bidi: isolate`).
7. **Printing.** The baseline is the browser print dialog through the OS driver. Receipts are 80 mm (302 px) and 58 mm (219 px). The invoice is A4. For thermal printers without Urdu fonts, Urdu receipts go through an optional local bridge as a raster image. Unsupported Urdu text bytes are never sent to the printer.
8. **Tax.** A configurable rate, 0% by default. There is no FBR claim.
