// Vendor integrity: SHA256SUMS must match shipped bytes AND the
// hashes printed in NOTICE must match exactly — parsed as whole
// tokens, required to be 64 hex chars, and compared for equality.
// (A substring check once let a 65-char NOTICE hash pass.)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sums = fs.readFileSync(path.join(root, 'vendor/SHA256SUMS'), 'utf8')
  .trim().split('\n').map(l => l.split(/\s+/));
const notice = fs.readFileSync(path.join(root, 'NOTICE'), 'utf8');
// NOTICE lines: "sha256 <file>.js <hash>" or, for pdf-lib, "sha256 <hash>"
const noticeHashes = {};
let parsed = 0;
for (const m of notice.matchAll(/sha256\s+(?:(\S+\.js)\s+)?([0-9a-fA-F]+)/g)) {
  parsed++;
  const name = m[1] || 'pdf-lib.min.js';
  if (noticeHashes[name]) { console.log(name + ': DUPLICATE NOTICE hash'); process.exit(1); }
  noticeHashes[name] = m[2];
}
let ok = true;
const mentions = (notice.match(/sha256/g) || []).length;
if (mentions !== parsed) { console.log(`NOTICE: ${mentions} sha256 mentions, ${parsed} parsed — FAIL`); ok = false; }
for (const [hash, name] of sums) {
  const actual = crypto.createHash('sha256')
    .update(fs.readFileSync(path.join(root, 'vendor', name))).digest('hex');
  const inNotice = noticeHashes[name];
  const noticeOk = typeof inNotice === 'string'
    && /^[0-9a-f]{64}$/.test(inNotice) && inNotice === hash;
  const sumsOk = /^[0-9a-f]{64}$/.test(hash) && actual === hash;
  console.log(name + ': ' + (sumsOk ? 'bytes OK' : 'BYTES/SUMS MISMATCH')
    + ', ' + (noticeOk ? 'NOTICE OK' : `NOTICE MISMATCH (printed: ${inNotice || 'none'}, ${inNotice ? inNotice.length : 0} chars)`));
  if (!sumsOk || !noticeOk) ok = false;
}
for (const name of Object.keys(noticeHashes)) {
  if (!sums.some(([, n]) => n === name)) { console.log(name + ': NOTICE hash with no SHA256SUMS entry — FAIL'); ok = false; }
}
process.exit(ok ? 0 : 1);
