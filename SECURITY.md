# Security

## Model

- Everything runs locally in the browser. The tool makes no network calls,
  sets no cookies, and stores nothing. Your PDF never leaves the device.
  The page CSP is `default-src 'none'` with scripts/styles same-origin only.
- PDF content is untrusted input. It is inserted into the page as text,
  never as HTML. JavaScript and actions inside a PDF are never executed:
  no annotation layer is built, XFA is disabled, and pdf.js eval is off
  (`isEvalSupported: false`, hard-coded in the vendored bundles).
- A "safe" verdict is shown only after the rebuilt file is re-scanned
  with the same sensitive-pattern set as the pre-scan (plus raw-marker,
  metadata, and page-count checks), no sensitive item is still visible,
  every page was text-checked, and no scan sub-check failed. Anything
  else downloads as `*-unverified.pdf` with the reason named. The rebuild
  itself (pages flattened to images, document rebuilt from scratch) is
  what structurally drops hidden content; the re-scan is a check on top,
  not proof.
- Failed sub-checks are reported as scan gaps ("unknown"), never folded
  into "no issues found". A clean result is not a guarantee.
- Findings mask card/SIN/phone numbers and credentials; emails, hidden
  text, and metadata values are shown in Details so you can judge them.
  Don't screen-share Details on a sensitive file.

## Known residuals (honest list)

- **Old pdf.js (3.11.174).** This version is in the range affected by
  CVE-2024-4367 (arbitrary JavaScript execution via crafted font). The
  exploit path is mitigated here: eval is disabled in code and in the
  vendored bundles, the dynamic-code compilers are stubbed, and the CSP
  has no `unsafe-eval`. Upgrading pdf.js is the top maintenance item:
  current pdf.js is ESM-only with a real worker (good — hostile files
  stop hanging the tab) but that breaks open-from-disk and needs WASM/
  cmap/font assets vendored for some page types, so it is a test
  project, not a version bump. See `vendor/README.md`.
- **False-clean edges.** Raw-marker scanning is substring matching:
  compressed object streams and hex-encoded names evade some markers.
  Content-stream checks cover page streams only, within a decoded-size
  budget (8 MB/page, 32 MB total; beyond that the check reports
  unknown). Fake-bar detection catches near-black rectangles and any
  annotation overlapping text; image bars and shaded/pattern fills can
  evade it. Sensitive patterns are regex-based over joined page text:
  they miss novel formats; spaced-out digits are flagged only when a
  checksum/shape check passes, and values split across a page break
  are flagged but search-and-redact stays per-page. Phone is
  North-American format, postal code Canadian.
  Scanned/image pages are never text-scanned (no OCR) — visible
  sensitive text inside a page image is not checked, and the verdict
  says so. Eyeball every page. A passphrase after `password:` longer than 12 words may only be partly covered by redact-all, and a stop-word such as "the", "note", or "expires" mid-phrase can end the capture early, leaving the rest visible.
- **Parsing runs on the main thread** with pdf.js worker code preloaded,
  so a hostile file can hang the tab. Budgets cap the known blow-ups
  (file 60 MB, 400 pages, decoded streams, canvas pixels, image size,
  regex shapes), and the open timeout destroys the loading task, but
  scan/export have no cancel. A real worker arrives with the pdf.js
  upgrade.
- **Output.** Both downloads are raster rebuilds: original text becomes
  pixels, cryptographic signatures and password protection are removed
  (a placed signature is only a picture, not a digital signature), metadata is
  blank with epoch dates. Edited/added text outside Latin-1 is dropped
  with a count shown. The download filename derives from your file's
  name.
- **Host trust.** If someone else hosts this tool, their server can
  serve tampered JavaScript; the CSP cannot prevent that. Self-host or
  open from disk for sensitive files. Hosted deployments should send
  `frame-ancestors 'none'`, `Referrer-Policy: no-referrer`, and
  `X-Content-Type-Options: nosniff` (meta CSP cannot set these).
- Rate limits, accounts, and servers do not exist here, so neither do
  their attack surfaces.

## Reporting

Found a PDF this tool calls safe that is not? That is the bug we care most
about. Contact: contact@ascendsecurity.co — include the file if you can
share it safely, or a minimal reproduction.
