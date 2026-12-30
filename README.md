# PDF Security

![Ascend Security](assets/logo.svg)

Check a PDF before you send it. Free, open source, runs entirely on your device.

**Version 0.4.1 (2026-12-30)** — published on
Ascend Security: use it in your browser at
<https://ascendsecurity.co/pdf-tool>, or download the source zip
(`ascend-pdf-security-0.4.1.zip`) from that page or from
<https://github.com/ascendsecurity/pdf-security>. The live tool runs
this exact version. Our code is MIT-licensed (see `LICENSE`); bundled
libraries keep their own licences (see `NOTICE`).

Drop a PDF in. It shows what is hiding in it — text under fake black bars,
metadata, comments, attachments, scripts, sensitive lines. Fix it, or press
**Make safe to send**: it rebuilds a clean copy, re-scans the copy, and only
calls it safe if its checks find nothing and no page was left
unchecked (scanned/image pages and failed checks block the verdict). Otherwise the download is named `*-unverified.pdf` and says why.

Nothing is uploaded. There is no account, no server, no tracking, no analytics.
Open `index.html` from disk or serve the folder with any static file server:

```
python3 -m http.server
# then visit http://localhost:8000
```

Try it with `samples/sample-invoice.pdf`.

If you host it for other people, serve these headers too (the page's meta
CSP cannot set them): `Content-Security-Policy: frame-ancestors 'none'`,
`Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`.

## What it does

- **Scan** — hidden text behind black bars and annotation covers,
  metadata/XMP, comments, attachments, JavaScript/actions, links, form
  fields, embedded files, sensitive patterns (passwords/keys, card-like
  numbers, emails, phone numbers) including values split across text runs.
  Details live behind the **Details** button; the edit toolbar stays visible.
- **Edit** — tap text, change it. The change is baked into the downloaded PDF.
- **Redact / Erase** — drag over an area, or redact every occurrence of a word.
  The text is removed from the file, not just covered. Rotated and
  crop-offset pages redact where the page view shows.
- **Remove bars** — strips fake redactions so you can see what was under them.
- **Cover & retype** — for scanned/image pages: cover an area and type over it.
- **Make safe to send** — rebuilds the document without metadata, comments,
  attachments, scripts, or flagged sensitive text (after you redact it, or
  explicitly download anyway unverified); re-scans the result before
  naming it safe.
- **Editor shell** — ribbon tabs Home / Edit / Pages /
  Protect, page thumbnails, highlight, add image, draw/type signature
  placement (a placed picture, **not** a cryptographic digital signature),
  rotate/delete/reorder/merge pages, extract/split by range, extract text
  (.txt), and a compress quality choice. Page changes re-scan the document;
  pending edits are baked in first.

## Honest limits

- No OCR. Scanned/image pages are pictures; visible text inside them is
  not checked, and the tool says "not fully checked" instead of "safe".
- Both downloads are rebuilt as page images. That is what makes removal
  true instead of cosmetic — but original text in the output is not
  selectable or searchable. Your edited/added text stays selectable.
- A safe copy removes digital signatures and password protection.
  A rebuilt PDF cannot keep either.
- Edited/added text is drawn in a standard font; characters outside
  Latin-1 (CJK, emoji, €, smart quotes) are dropped, and the tool
  tells you how many.
- Detection is pattern-based. A clean result is not a guarantee — read the
  findings, and look at the pages yourself before sending anything sensitive.
  Failed checks report "unknown", never "clean". A passphrase after `password:` longer than 12 words may only be partly covered by redact-all, and a stop-word such as "the", "note", or "expires" mid-phrase can end the capture early, leaving the rest visible.
- The signature tool places a picture of your signature. It is not a
  cryptographic digital signature and proves nothing about who signed.
- Bundled pdf.js is old (3.11.174, in the CVE-2024-4367 range); eval is
  disabled and the CSP blocks the known exploit path — see `SECURITY.md`.
- Limits in code: 60 MB, 400 pages. Very large documents scan slowly —
  parsing runs on the main thread (see `SECURITY.md`).
- Tested in Chromium (desktop + mobile emulation) and headless
  Firefox (desktop + mobile viewport). Safari and real-device
  behaviour are not yet verified.

## Design

One job, done plainly. The whole tool is six readable JavaScript files
(~2,280 lines)
plus two vendored libraries. No build step, no framework,
no fonts to download, no network calls. If you can read JavaScript, you can
audit everything it does in an afternoon — that is the point.

```
index.html          the page (markup)
styles.css          the style (soft charcoal theme, modern system sans only)
src/version.js      release version (single source of truth)
src/app-core.js     state, open/render, colour helpers, stream parsing
src/app-scan.js     findings: what is hiding in the file
src/app-edit.js     page rendering, overlay, edit/redact/erase/add/cover
src/app-export.js   inline editor, rebuild, Make safe, download, re-scan
src/app-pages.js    ribbon tabs, page ops, signature/image, extract/compress
vendor/             pdf.js + pdf-lib (see NOTICE and vendor/README.md)
samples/            sample invoice with planted problems
tests/              browser test scripts (run.mjs, gestures.mjs,
                    verify-vendor.mjs; evidence screenshots are not
                    in the release zip)
```

## Tests

```
npm install        # dev only: playwright-core, pinned in package.json
CHROME=/path/to/chrome npm test
CHROME=/path/to/chrome npm run test:gestures
CHROME=/path/to/chrome npm run test:v04
FIREFOX=/path/to/firefox npm run test:firefox
FIREFOX=/path/to/firefox npm run test:gestures:firefox
```

## Updating

No build step: edit, test, bump the version, publish the folder.
`RELEASING.md` is the checklist; `vendor/README.md` covers dependency
updates (pdf.js/pdf-lib hashes and notices); `CHANGELOG.md` records
what changed. Verify vendored files any time with
`npm run verify-vendor`.

## Licence

Our code: MIT (see `LICENSE`). Bundled libraries keep their own licences
(see `NOTICE`): pdf.js is Apache-2.0, pdf-lib is MIT. The Ascend Security
name and logo are not licensed for reuse.
