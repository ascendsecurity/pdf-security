# Releasing

No build step. A release is the folder as-is, after this checklist.
Pushing an update later should be: change code → run tests → bump
version → publish folder. Nothing else.

## Checklist

1. **Version** — bump together: `src/version.js`, `package.json`,
   `package-lock.json`, the two hardcoded version tags in
   `index.html` (brand + status bar), the site wrapper
   (`pdf-tool.html` download block) and `_headers`/`_redirects`
   download rules, and `CHANGELOG.md` (new entry with version +
   date; published docs carry no pre-release wording).
2. **Vendor integrity** — `npm run verify-vendor` passes; if any
   vendored file changed, NOTICE hashes/modifications and
   `vendor/SHA256SUMS` were updated in the same change
   (procedure: `vendor/README.md`).
3. **Tests, exact build** —
   ```
   npm install
   CHROME=/path/to/chrome npm test
   CHROME=/path/to/chrome npm run test:gestures
   CHROME=/path/to/chrome npm run test:v04
   ```
   Desktop + mobile, empty/wrong inputs included. Record the new
   counts and what was not checked in the release notes. Never
   claim a check that did not run.
4. **Download verification** — sample invoice Make-safe output checked
   independently (bytes contain no sensitive strings, metadata blank,
   redactions visibly cover). Rotated/crop fixtures in `npm test`
   cover geometry; eyeball the screenshots.
5. **Docs truth** — README/SECURITY claims match code (limits, verdict
   wording, browser support, residuals). Licence files unchanged
   unless dependencies changed. Own code stays MIT.
6. **No leftovers** — the zip/repo exclude `node_modules/`,
   `tests/evidence*/`, top-level `evidence/`, and internal notes
   (`BRIEF.md`); `.gitignore` covers all of these. No test PDFs
   with real data, no secrets, no personal identifiers, no
   analytics/network code added.
7. **Publish** — only with explicit approval. The public release is
   the versioned source zip on ascendsecurity.co plus the matching
   GitHub release at github.com/ascendsecurity/pdf-security:
   `downloads/ascend-pdf-security-<version>.zip` with a top folder
   `ascend-pdf-security-<version>/` (clean source: no
   `node_modules/`, no `tests/evidence*/`, no `evidence/`, no
   `BRIEF.md`), a `.sha256` file beside
   it, and the version + size + SHA-256 shown on the live
   `/pdf-tool` page. Copy the exact runtime files (`styles.css`,
   `src/`, `vendor/`, `samples/`, `assets/logo.svg`, licence files)
   to the site's `pdf-security/` folder so the live tool is
   byte-identical to the zip; verify with `cmp`/hashes before
   deploying, and note the changelog entry in the release notes.

## Updating dependencies

See `vendor/README.md`. Short version: pdf.js upgrade is a test
project (ESM, worker, WASM assets, file:// decision), not a bump.
pdf-lib is unmaintained; replacing it is a dependency decision.
