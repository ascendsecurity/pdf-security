# PDF Security

![Ascend Security](assets/logo.svg)

Check a PDF before you send it. Free, open source, runs entirely on your device.

**Version 0.3.0 (2026-12-30)** — the first public release, published on
Ascend Security: use it in your browser at
<https://ascendsecurity.co/pdf-tool>, or download the source zip
(`ascend-pdf-security-0.3.0.zip`) from that page. The live tool runs
this exact version.

Repo docs may be newer than the 0.3.0 zip. The zip and live tool are
the exact 0.3.0 build; runtime files here match them.

Drop a PDF in. It shows what is hiding in it — text under fake black bars,
metadata, comments, attachments, scripts, sensitive lines. Fix it, or press
**Make safe to send**: it rebuilds a clean copy, re-scans the copy, and only
calls it safe if its checks find nothing and no page was left
unchecked (scanned/image pages and failed checks block the verdict). Otherwise the download is named `*-unverified.pdf` and says why.

Nothing is uploaded, and the page makes no network calls.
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
- **Make safe to send** — rebuilds without metadata, comments,
  attachments, scripts, or flagged text; re-scans before naming it safe.

## Limits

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
- Detection is pattern-based. Failed checks report "unknown", never
  "clean". Read the findings before sending anything sensitive.
- Limits in code: 60 MB, 400 pages. Very large documents scan slowly —
  parsing runs on the main thread (see `SECURITY.md`).
- Tested in Chromium (desktop + mobile emulation) and headless
  Firefox (desktop + mobile viewport). Safari and real-device
  behaviour are not yet verified.

## Layout

Five files in `src/`, ~1,950 lines, plus pdf.js and pdf-lib in `vendor/`.
No build step.

```
index.html          the page (markup)
styles.css          the style (system fonts only)
src/version.js      release version
src/app-core.js     state, open/render, colour helpers, stream parsing
src/app-scan.js     findings: what is hiding in the file
src/app-edit.js     page rendering, overlay, edit/redact/erase/add/cover
src/app-export.js   inline editor, rebuild, Make safe, download, re-scan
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
FIREFOX=/path/to/firefox npm run test:firefox
FIREFOX=/path/to/firefox npm run test:gestures:firefox
```

## Updating

Release checklist: `RELEASING.md`. Vendored-library updates:
`vendor/README.md`.

## Licence

Code in `src/`, `index.html`, and `styles.css`: MIT (see `LICENSE`). Bundled libraries keep their own licences
(see `NOTICE`): pdf.js is Apache-2.0, pdf-lib is MIT. The Ascend Security
name and logo are not licensed for reuse.
