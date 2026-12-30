# Releasing

No build step; a release is this folder after the checklist.

## Checklist

1. **Version** — bump together: `src/version.js`, `package.json`,
   `CHANGELOG.md` (new entry with version + date; published docs
   carry no pre-release wording).
2. **Vendor integrity** — `npm run verify-vendor` passes; if any
   vendored file changed, NOTICE hashes/modifications and
   `vendor/SHA256SUMS` were updated in the same change
   (procedure: `vendor/README.md`).
3. **Tests, exact build** —
   ```
   npm install
   CHROME=/path/to/chrome npm test
   CHROME=/path/to/chrome npm run test:gestures
   ```
   Desktop + mobile, empty/wrong inputs included. Record the counts
   and what was not checked in the release notes.
4. **Download verification** — sample invoice Make-safe output checked
   independently (bytes contain no sensitive strings, metadata blank,
   redactions visibly cover). Rotated/crop fixtures in `npm test`
   cover geometry; eyeball the screenshots.
5. **Docs truth** — README/SECURITY claims match code (limits, verdict
   wording, browser support, residuals). Licence files unchanged
   unless dependencies changed. Own code stays MIT.
6. **No leftovers** — no `node_modules/` in the published folder
   (`.gitignore` covers it), no test PDFs with real data, no secrets,
   no personal identifiers, no analytics/network code added.
7. **Publish** — tag the release on GitHub and attach the versioned
   zip + `.sha256`. Put the same zip on ascendsecurity.co under
   `downloads/`, show version + size + SHA-256 on `/pdf-tool`, and
   copy the exact runtime files to the site so the live tool matches
   the zip byte for byte. Verify with `cmp`/hashes before deploying.

## Updating dependencies

See `vendor/README.md`. Short version: pdf.js upgrade is a test
project (ESM, worker, WASM assets, file:// decision), not a bump.
pdf-lib is unmaintained; replacing it is a dependency decision.
