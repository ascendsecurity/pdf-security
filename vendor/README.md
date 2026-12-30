# Vendored libraries

Two libraries, pinned by hash. Verify any time:

```
npm run verify-vendor     # cd vendor && sha256sum -c SHA256SUMS
```

| File | Library | Version | Licence |
|---|---|---|---|
| `pdf.min.js`, `pdf.worker.min.js` | pdf.js (Mozilla) | 3.11.174, modified (see NOTICE) | Apache-2.0 |
| `pdf-lib.min.js` | pdf-lib | version not in bundle, hash-pinned | MIT (+ sub-deps, see NOTICE) |

## Updating pdf.js

This is the top maintenance item (3.11.174 is in the CVE-2024-4367
range; mitigations are documented in `../SECURITY.md`). Current pdf.js
is ESM-only: no UMD global, no classic-script worker preload. An update
therefore means, in one change:

1. Module bootstrap in `index.html`; real module Worker (retires the
   main-thread parsing residual).
2. Decide open-from-disk: ESM + worker breaks `file://`. Either accept
   http-only and update README, or bundle to a single file.
3. Vendor the extra assets newer pdf.js fetches (`wasm/` for JPX/JBIG2/
   CCITT, `cmaps/`, `standard_fonts/`) with their licences in NOTICE,
   and widen the CSP accordingly (`connect-src 'self'`, likely
   `'wasm-unsafe-eval'`).
4. API changes: `isEvalSupported` removed; `getAttachments()` /
   `getJSActions()` return Maps in newer versions; text-item
   segmentation changes (re-test colour/invisible detection and edit
   granularity); keep the loading task for `destroy()`.
5. Re-run both test suites plus new fixtures (JPX/JBIG2/CCITT/CJK/
   non-embedded fonts/rotated/password/XFA), desktop + mobile, and
   update NOTICE hashes, `SHA256SUMS`, SECURITY.md, and CHANGELOG.

Do not drop a new pdf.js in blind. If the update keeps the old
dynamic-code patches, re-apply them and record the exact steps here;
if upstream fixed the issue, say so in NOTICE and drop the patch notes.

## Updating pdf-lib

pdf-lib is unmaintained upstream; treat any replacement as a dependency
decision under CONTRIBUTING.md rules. If the bundle changes: update
NOTICE (version, source, sub-dependency licences), `SHA256SUMS`, and
re-run both suites — export geometry depends on its exact behaviour.

## Rule for every vendor change

Hashes in NOTICE and `SHA256SUMS` must match the shipped bytes, the
modification list must match the actual diff from upstream, and
`npm run verify-vendor` must pass before release (see RELEASING.md).

## Spike: pdf.js 6.5.438 (2026-12-30, /tmp only — not adopted)

A throwaway copy with pdf.js 6.5.438 vendored passed both suites in
Chromium (44/44 + 26/26). What the swap actually took:

1. External module bootstrap (`src/bootstrap.mjs` importing
   `vendor/pdf.min.mjs`, setting `workerSrc` to the module worker) —
   inline modules are blocked by the CSP, correctly. Classic app
   scripts run before the module, so opening a file immediately raced
   it ("Tools failed to load"); the spike added a readiness wait in
   `loadBytes`. A real swap should gate the Open button instead.
2. CSP widened: `script-src 'self' 'wasm-unsafe-eval'`,
   `connect-src 'self'`, `font-src 'self'`. pdf.js also tries a
   `data:,` image on load, blocked by `img-src 'none'`; harmless in
   tests, identify before widening `img-src`.
3. Assets vendored: `cmaps/` (1.7 MB), `standard_fonts/` (816 KB),
   `wasm/` (1.4 MB), `iccs/` (20 KB); `pdf.min.mjs` 464 KB,
   `pdf.worker.min.mjs` 1.3 MB. Vendor total ~6.0 MB vs ~1.4 MB.
   `getDocument` needs `cMapUrl`/`standardFontDataUrl`/`wasmUrl`/
   `iccUrl`. The test static server needs `.mjs`/`.wasm` MIME types.
4. API changes that bit: `setFillRGBColor` arg is now `["#rrggbb"]`
   (all fills normalised to it) — unhandled, white text reads as
   black and white-on-white is missed. Fixed in `src/app-scan.js`
   (both shapes handled). `getAttachments()`/`getJSActions()` Map
   returns normalised there too. `isEvalSupported`/`enableXfa` are
   still passed and ignored without error; XFA behaviour unverified.

Why not swapped yet: open-from-disk (`file://`) breaks — ESM and
module workers are blocked there, and the README promises it; that
is a product decision (http-only vs single-file bundle). JPX/JBIG2/
CCITT/CJK/XFA/non-embedded-font fixtures and Firefox/Safari
module-worker runs are still missing. NOTICE would need the new
licence files (cmaps, Foxit/Liberation standard fonts, JBIG2,
OpenJPEG, QCMS, QuickJS, ICC profiles) and fresh hashes.
