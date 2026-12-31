# Changelog

## 0.4.3 — 2026-12-30

- Security fix: credential scan no longer swallows neighbouring
  credential lines into a multi-word value. A page listing password,
  passwd, pwd, passcode, PIN, API key, api_key, secret, token and
  private key lines now flags all 10 (0.4.0–0.4.2 flagged 6), and
  redact-all covers every value. Regression test added.

## 0.4.2 — 2026-12-30

### Fixed
- Phone layout: menu and tool items took up most of the screen (PDF stage
  was 25-43% of viewport height on phones, 14% in short landscape). Mobile
  chrome is now one slim row each: single header row (verdict/Details chip,
  undo/redo/download icons, Make safe), one compact tab row, and a single
  horizontally scrollable tool row instead of wrapping stacks. The pager
  floats over the bottom of the page, the thumbnail rail is hidden on
  phones (Page previews still opens it as an overlay), and the status bar
  is slim (hidden in short landscape). The PDF stage is now 70-79% of
  viewport height on phones and ~62% in short landscape, every tab.
  Desktop layout unchanged.

## 0.4.1 — 2026-12-30

### Fixed
- Phone scrolling: the PDF could not be scrolled on touch devices because
  Protect landed in Redact mode and the drawing overlay covers the whole
  page with `touch-action:none`, so every swipe was a redact drag. Touch
  devices now land in a new **Scroll** tool (swipe on the page scrolls to
  view the whole PDF, both directions, bottom reachable); Redact/Erase
  arm drawing only when tapped, and Home/Pages tabs switch to Scroll so
  they never trap scrolling. Desktop still lands in Redact. The mobile
  toolbar is also height-capped (scrollable) so it cannot squeeze the
  PDF stage to a sliver on small phones.

## 0.4.0 — 2026-12-30

- Familiar PDF-editor app shell: ribbon tabs Home / Edit / Pages / Protect
  (Protect emphasised, security first), left page-thumbnail rail, centre
  page, right findings panel behind Details, status bar. Ascend styling,
  no copied branding.
- Pages: rotate, delete, reorder (move up/down), merge another PDF,
  extract/split by page range. Page changes re-scan; pending edits are
  baked in first, never silently dropped.
- Edit: highlight, add image, draw/type signature placement (visual only,
  NOT a cryptographic digital signature).
- Home: extract text (.txt), compress quality choice (high/balanced/small)
  with the rebuilt-page-image tradeoff stated in the UI.
- Fix: multi-word passphrase after `password:` (Capitalised words included)
  is captured for redact-all (up to 12 words; a stop-word like "the" or "note" mid-phrase can still end the capture early — see README limits); masked values (`********`,
  `[redacted]`) and advice text are not flagged.
- Soft charcoal editor theme with modern system sans.
- Still local-only: no account, server, tracking, analytics, or network
  calls; no OCR/AI/Word conversion. Known limits: signature placement is
  visual only (not cryptographic), downloads are rebuilt page images
  (original text not selectable), passphrases over 12 words after
  `password:` may be partly missed, and bundled pdf.js 3.11.174 remains
  an old, mitigated dependency (see SECURITY.md).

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
files in the zip and on the site are byte-identical. No GitHub release.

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

## 0.2.0 — internal audit-fix build (folded into 0.3.0)

Audit-fix build. Internal only; never published on its own —
first shipped publicly as part of 0.3.0 above.

### Fixed (security / accuracy)
- Dark-page false alarm: the hidden-text pixel check passed a scale
  number where `sampleBg` expects a viewport, so it always sampled
  "white" — white text on a dark page image was flagged as hidden.
  Now samples the rendered pixels; white-on-dark is cleared and
  white-on-white still flagged (dark-page fixture).
- Sensitive patterns: spaced-out digits ("4 1 1 1 …") for card/phone/
  SIN, flagged only when the checksum/shape check passes and never as
  a sub-sequence of a longer spaced run; dotted card/SIN separators;
  values split across a page break (card, email, credential) are
  flagged as "split across pages" and redact on both pages. The
  output re-scan checks the same joins. Search-and-redact remains
  per-page.
- pdf.js 6.x readiness (no vendor swap): fill colours given as
  "#rrggbb" strings and Map-returning `getAttachments()`/
  `getJSActions()` are handled; both are no-ops on vendored 3.11.
- Redactions, edits, and covers now land correctly on rotated and
  crop-offset pages, and on vertical text (export geometry goes through
  the page viewport instead of assuming unrotated, zero-origin pages).
- Sensitive patterns and search run over joined page text, so values
  split across text runs/lines are found. Credential values redact to
  the end of the value. Added private-key/AWS/Bearer/JWT patterns, SSN
  format, valid postal-code letters, checksum notes for card/SIN.
- Annotations covering text (any meaningful overlap, incl. one word
  of a long line) or part of a page image are flagged and painted
  over in output (previously a white annotation cover revealed the
  text in the "safe" copy). Annotation contents of all subtypes are
  reported. Link annotations are not treated as covers.
- Honest verdicts: scanned/image pages, failed sub-checks, and
  incomplete scans can no longer produce "Safe to send" or
  "No issues found". Unverified downloads are named `*-unverified.pdf`;
  a failed re-scan is not auto-downloaded.
- Re-scan uses the same pattern set as the pre-scan, plus metadata,
  page-count, and more raw markers.
- Zero-page PDFs rejected; benign `/OpenAction` destinations no longer
  flagged as JavaScript; partial off-page and tiny text flagged;
  metadata/bookmark/attachment-name strings pattern-scanned.
- DoS budgets: bounded email regex (was quadratic), decoded content
  streams capped (8 MB/page, 32 MB total, streaming abort), canvas
  pixel budget, pdf.js image-size caps, findings/hotspot/match caps,
  open timeout destroys the loading task, editing locked during build.
- Password is no longer retained; output metadata dates are epoch;
  non-Latin-1 characters dropped from edited text are counted and shown.
- NOTICE vendor hashes corrected to match shipped bytes.

### Changed
- Modern UI: system sans, pill toolbar/buttons, refined spacing and
  focus states. Edit toolbar stays visible; metadata stays behind
  Details. CSS moved to `styles.css`; CSP tightened
  (`default-src 'none'`, no `unsafe-inline`).
- Accessibility: aria-expanded/pressed/labels, no nested interactive
  elements, keyboard guards.

### Maintainability
- `src/version.js` single version constant, this changelog,
  `RELEASING.md` checklist, `vendor/README.md` update procedure,
  `vendor/SHA256SUMS` + `npm run verify-vendor`, pinned dev dependency,
  one-command tests (`npm test`, `npm run test:gestures`), gesture
  suite and regression fixtures (rotated/crop/split/annotation-cover/
  OpenAction/zero-page/scanned) committed to `tests/`.
- More fixtures: dark page, rotated 180/270 and vertical-text
  redaction pixel checks, spaced digits, cross-page splits, and a
  password-protected PDF end-to-end (generated in the test harness,
  Standard R2; wrong password re-prompts, safe copy unencrypted).
  Both suites also run headless in Firefox
  (`npm run test:firefox`, `npm run test:gestures:firefox`; mobile
  section is viewport-only there). pdf.js 6.5.438 upgrade spike done
  in /tmp only — see `vendor/README.md`; vendor not swapped.

## 0.1.0 — initial internal build

Standalone extraction of the Ascend PDF Security Tool:
local-only scan, edit/redact/erase/add/cover, Make safe to send with
re-scan, MIT licence for own code, README/SECURITY/NOTICE.
