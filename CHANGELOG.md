# Changelog

## 0.3.1 — 2026-12-30

### Fixed
- Credential lines sitting right next to each other could be missed:
  when a page's text was joined together, one credential's value
  could swallow the lines after it, so a following password,
  passcode, or API key line never got flagged — and could stay
  visible in a "Make safe to send" copy. The scan now stops each
  value before the next credential line, so every one is flagged
  and covered. Advice text ("password must be…") is still not
  flagged. If you downloaded 0.3.0, replace it with this version.

## 0.3.0 — 2026-12-30

First public release, published on Ascend Security
(https://ascendsecurity.co/pdf-tool) as a downloadable MIT-licensed
source zip (`ascend-pdf-security-0.3.0.zip`, SHA-256 published beside
it). The live tool on that page runs this exact version; the runtime
files in the zip and on the site are byte-identical.

### Changed
- Version 0.3.0 is the 0.2.0 audit-fix build (below, never published
  on its own) plus this release packaging: website integration
  (site navigation and a download link on the live page), a
  versioned zip with checksum, and release wording in the docs.
- pdf.js worker fallback path now resolves relative to the script
  URL instead of the page URL, so it works opened from disk and
  hosted under a sub-path. Normal runs still use the preloaded
  worker code on the main thread; this is only the fallback.
- SECURITY.md residuals corrected: spaced-out digits and values
  split across pages are now flagged (see 0.2.0 notes), with the
  checksum/shape limits stated there.

## 0.2.0 — internal, folded into 0.3.0

- Rotated/crop-offset and vertical-text redactions land where the page
  view shows; annotation covers over text or images are flagged and
  painted over in output instead of revealing what was under them.
- Patterns and search run over joined page text, so values split across
  runs, lines, or a page break are found. Spaced/dotted card, phone,
  and SIN formats are flagged when checksum/shape checks pass.
- Scanned/image pages, failed sub-checks, and incomplete scans no
  longer produce "Safe to send" or "No issues found". Unverified
  downloads are named `*-unverified.pdf`.
- DoS budgets: bounded regexes, decoded-stream caps (8 MB/page,
  32 MB total), canvas/image/findings caps, open timeout.
- Password not retained; output metadata dates are epoch; dropped
  non-Latin-1 characters are counted and shown.

## 0.1.0 — internal

First standalone build: local scan, edit/redact, Make safe to send.
