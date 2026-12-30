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

3.11.174 is in the CVE-2024-4367 range; mitigations are in
`../SECURITY.md`. Current pdf.js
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

If the update keeps the old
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

A 6.5.438 spike (2026-12-30) passed both suites in Chromium; not
adopted because ESM/module workers break `file://` and vendor size
grows ~1.4 MB to ~6.0 MB. JPX/JBIG2/CCITT/CJK/XFA fixtures are
still missing.
