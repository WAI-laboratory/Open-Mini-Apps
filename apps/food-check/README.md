# Food Check

**Scan a food barcode to see Nutri-Score, NOVA group, additives, allergens, ingredients and
nutrition.**

Food Check is for shoppers who want to know what is in a packaged food before buying it. Scan the
barcode with the phone camera or type the 8–14 digit number under it, and the app shows the
product's label data from Open Food Facts in one scrollable result. Products you check stay on the
device, so recent checks open again without a connection.

It is an **information tool, not medical or dietary advice.** Open Food Facts is crowd-sourced and
can be incomplete or out of date; always check the package label, especially for allergies.

## What it does

- **Scan or enter a barcode**: Runtime 5 `scanner.scanCode` in Snapnote opens the system scanner
  for EAN-13, EAN-8 and UPC-E. Typed codes and browser `BarcodeDetector` photo scans (where both
  `BarcodeDetector` and `createImageBitmap` exist) go through the same normalizer. A 12-digit UPC-A
  is zero-padded to its 13-digit EAN form, and UPC-E is expanded to UPC-A.
- **Nutri-Score**: the A–E grade and numeric score supplied by Open Food Facts, or “Not listed”
  when the product has no grade.
- **NOVA group**: 1–4 with a short processing description, or “Not listed”.
- **Additives**: E-numbers with English and Korean names and classes (color, preservative,
  emulsifier and so on), looked up from the bundled Open Food Facts additive extract. Unknown
  E-numbers still show their code.
- **Allergens**: declared “Contains” and “May contain” tags with a label-check reminder. A missing
  list is shown as unlisted, not as allergen-free.
- **Ingredients and nutrition**: ingredient text, palm-oil/vegan/vegetarian analysis chips, and a
  per-100 g or per-100 ml nutrition table. Energy falls back to kJ ÷ 4.184 when kcal is absent;
  salt falls back to sodium × 2.5 when salt is absent. Missing values are omitted.
- **Recent checks and offline copy**: the last 24 products and up to 80 cached product records live
  in IndexedDB. Opening a recent check or failing a network lookup uses the saved copy with a
  visible saved/offline note. Clear removes both lists.
- **Product photo**: the front image is fetched from Open Food Facts as a Blob and shown through an
  object URL because the runtime CSP allows only `self`, `data:` and `blob:` images. If it fails,
  the barcode placeholder stays.

## Data and network

| Source | Used for | Authentication | Notes |
| --- | --- | --- | --- |
| `https://world.openfoodfacts.org/api/v2/product/<code>.json` | Product name, brand, quantity, Nutri-Score, NOVA, additives, allergens, ingredients, nutriments, image URLs | None | A `fields=` list keeps the response small. Public read API, no key; requests are one product at a time and only on a scan/entry. |
| `https://images.openfoodfacts.org` | Front product photo | None | Only HTTPS URLs on this exact host are fetched, and only as a Blob. No other image URL is requested. |
| `src/additives.js` | Additive names and classes | Bundled | 582 entries extracted from the Open Food Facts additives taxonomy (ODbL), with English and partial Korean names. |

- No API keys, accounts, analytics, ads or tracking.
- No personal data is sent. The barcode being checked and the resulting photo request go to Open
  Food Facts; nothing else leaves the device.
- The app asks for the `scanner.scanCode` permission only. The host's system scanner runs outside
  the page and returns just the scanned code; there is no camera feed in the app.
- Open Food Facts is credited in the product footer and in [NOTICE.md](NOTICE.md). Data is ODbL;
  photos belong to Open Food Facts contributors.

## Offline and storage

- `openStore({ keys: ['products', 'recents'] })` holds all durable data. `products` maps a code to
  `{ product, savedAt }`; `recents` is a newest-first list of up to 24 codes. Old non-recent products
  are evicted beyond 80 records.
- The cache is written after every successful lookup. It holds normalized label fields, not image
  bytes; a cached view shows the barcode placeholder when offline.
- A network or timeout failure (12 s) falls back to the cached product with an offline banner. A
  `status: 0` / HTTP 404 response is shown as “Product not found” with a link to the product page
  on Open Food Facts.
- If IndexedDB is unavailable, the store falls back to memory and the home screen says data will be
  lost when the browser closes.

## Host compatibility

- Runtime 5, Snapnote 8.15.0 or later, with the `scanner.scanCode` capability. A device without a
  camera or scanner capability gets the manual entry form.
- Version 1.0.0 is **Snapnote-only** (`"hosts": ["snapnote-ios"]`). OpenMiniApp's network host
  allowlist is maintained by that host and has not been confirmed to include the Open Food Facts
  origins. Once the host team allowlists them, a later package can add
  `"openminiapp-android"` and `"hostVersions": { "openminiapp-android": "1.4.0" }`.
- Browsers get the manual form, a photo picker when `BarcodeDetector` is available, and the same
  offline cache. Without `BarcodeDetector`, the scan card says scanning is unavailable and points
  to the number field.

## Development

```bash
npm run miniapps -- preview food-check
npx jest test/apps/food-check.test.ts --runInBand
npm run miniapps -- build food-check
npm run miniapps -- screenshots food-check
```

The screenshot script types real US and international barcodes and renders live Open Food Facts
lookups (no mock), in light and dark US English.

## Known limitations

- Product data is only as good as the Open Food Facts entry; grade, NOVA, allergen and nutrition
  fields are often missing for less popular products and are never inferred by the app.
- Nutrition is shown per 100 g or 100 ml as listed by Open Food Facts; there is no serving-size
  multiplier or daily-value calculation.
- Additive names come from a bundled snapshot of the Open Food Facts taxonomy; new additives show
  their E-number without a name until the extract is regenerated.
- There is no camera live-preview scanner in the browser: web photo scanning relies on the
  browser's `BarcodeDetector`, and Snapnote's system scanner is the primary phone path.
