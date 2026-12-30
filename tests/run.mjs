// Real-browser test of the exact release build. No deploy, no network
// beyond localhost. Run: npm install && CHROME=/path/to/chrome npm test
// Firefox: BROWSER=firefox FIREFOX=/path/to/firefox npm test
// (mobile section is viewport-only there; isMobile/touch are Chromium-only)
import { chromium, firefox } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.env.ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'tests', process.env.BROWSER === 'firefox' ? 'evidence-firefox' : 'evidence');
fs.mkdirSync(out, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.pdf': 'application/pdf', '.svg': 'image/svg+xml', '.css': 'text/css', '.md': 'text/plain' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0] === '/' ? '/index.html' : req.url.split('?')[0]));
  if (!p.startsWith(root) || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const isFirefox = process.env.BROWSER === 'firefox';
const browser = isFirefox
  ? await firefox.launch({ executablePath: process.env.FIREFOX })
  : await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] });
console.log('browser:', isFirefox ? 'firefox' : 'chromium');
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log((ok ? 'PASS' : 'FAIL'), name, detail); };

// fixtures: benign + image-only PDFs (minimal hand-written), wrong type, empty
function pdf(objs, trailerExtra = '') {
  let s = '%PDF-1.4\n', offs = [];
  objs.forEach((o, i) => { offs.push(s.length); s += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = s.length;
  s += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  s += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R ${trailerExtra} >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(s, 'latin1');
}
const streamObj = c => `<< /Length ${Buffer.byteLength(c, 'latin1')} >>\nstream\n${c}\nendstream`;
const fontObj = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
const pagePdf = (pageDict, content, extra = []) => pdf([
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  `<< /Type /Page /Parent 2 0 R ${pageDict} /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>`,
  streamObj(content), fontObj, ...extra]);
const benign = pagePdf('/MediaBox [0 0 612 792]',
  'BT /F1 18 Tf 72 720 Td (Hello world. Nothing sensitive here.) Tj ET');
const imageOnly = pagePdf('/MediaBox [0 0 612 792]',
  'q 468 0 0 120 72 600 cm BI /W 1 /H 1 /CS /RGB /BPC 8 ID \xff\x00\x00 EI Q');
const rotated = pagePdf('/MediaBox [0 0 612 792] /Rotate 90',
  'BT /F1 18 Tf 72 720 Td (Call 519-555-0142 now) Tj ET');
const cropOffset = pagePdf('/MediaBox [100 100 712 892] /CropBox [100 100 712 892]',
  'BT /F1 18 Tf 172 820 Td (Call 519-555-0142 now) Tj ET');
const split = pagePdf('/MediaBox [0 0 612 792]', [
  'BT /F1 18 Tf 72 720 Td (Card 4111 1111) Tj ET',
  'BT /F1 18 Tf 72 690 Td (1111 1111) Tj ET',
  'BT /F1 18 Tf 72 650 Td (Mail jordan@) Tj ET',
  'BT /F1 18 Tf 72 620 Td (example.com) Tj ET'].join('\n'));
const annotCover = pagePdf('/MediaBox [0 0 612 792] /Annots [6 0 R]',
  'BT /F1 18 Tf 72 720 Td (SECRET-UNDER-ANNOT) Tj ET',
  ['<< /Type /Annot /Subtype /Square /Rect [60 705 330 745] /C [1 1 1] /IC [1 1 1] /F 4 >>']);
const partialCover = pagePdf('/MediaBox [0 0 612 792] /Annots [6 0 R]',
  'BT /F1 18 Tf 72 720 Td (The secret word is SECRETWORD inside this long line of text) Tj ET',
  ['<< /Type /Annot /Subtype /Square /Rect [215 705 330 745] /C [1 1 1] /IC [1 1 1] /F 4 >>']);
const openAction = pdf([
  '<< /Type /Catalog /Pages 2 0 R /OpenAction [3 0 R /XYZ null null null] >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
  streamObj('BT /F1 18 Tf 72 720 Td (Hello world.) Tj ET'), fontObj]);
const zeroPage = pdf([
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [] /Count 0 >>']);
// dark page: white text on a black page IMAGE (legitimate — the fill
// tracker cannot see image backgrounds, so only pixel sampling can
// clear it; regression for the sampleBg viewport bug) plus white text
// on the white page below (genuinely hidden). Filler keeps the page
// from counting as image-dominant.
const darkPage = pagePdf('/MediaBox [0 0 612 792]', [
  'q 612 0 0 300 0 492 cm BI /W 1 /H 1 /CS /RGB /BPC 8 ID \x00\x00\x00 EI Q',
  '1 1 1 rg BT /F1 18 Tf 72 720 Td (WHITE ON DARK LEGITIMATE LINE) Tj ET',
  '0 0 0 rg BT /F1 14 Tf 72 440 Td (Ordinary dark text on the light part of the page for filler.) Tj ET',
  'BT /F1 14 Tf 72 415 Td (More ordinary filler text so this page has a real text layer.) Tj ET',
  'BT /F1 14 Tf 72 390 Td (And a third filler line with enough words to pass two hundred) Tj ET',
  'BT /F1 14 Tf 72 365 Td (characters of extractable text on this page in total here.) Tj ET',
  '1 1 1 rg BT /F1 18 Tf 72 300 Td (WHITE ON WHITE HIDDEN LINE) Tj ET'].join('\n'));
const rotated180 = pagePdf('/MediaBox [0 0 612 792] /Rotate 180',
  'BT /F1 18 Tf 72 720 Td (Call 519-555-0142 now) Tj ET');
const rotated270 = pagePdf('/MediaBox [0 0 612 792] /Rotate 270',
  'BT /F1 18 Tf 72 720 Td (Call 519-555-0142 now) Tj ET');
// vertical text: advance direction is +y (text matrix 0 1 -1 0)
const vertical = pagePdf('/MediaBox [0 0 612 792]',
  'BT /F1 18 Tf 0 1 -1 0 200 200 Tm (Call 519-555-0142 now) Tj ET');
// spaced-out digits + a counting row that must stay quiet
const spaced = pagePdf('/MediaBox [0 0 612 792]', [
  'BT /F1 16 Tf 72 720 Td (Card 4 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 end) Tj ET',
  'BT /F1 16 Tf 72 690 Td (Phone 5 1 9 5 5 5 0 1 4 2 end) Tj ET',
  'BT /F1 16 Tf 72 660 Td (SIN 0 4 6 4 5 4 2 8 6 end) Tj ET',
  'BT /F1 16 Tf 72 630 Td (Count 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 end) Tj ET',
  'BT /F1 16 Tf 72 600 Td (Dotted 4111.1111.1111.1111 end) Tj ET'].join('\n'));
const multiPage = contents => {
  const kids = contents.map((_, i) => `${3 + i * 2} 0 R`).join(' ');
  const fontId = 3 + contents.length * 2;
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${contents.length} >>`];
  contents.forEach((c, i) => {
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${4 + i * 2} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`);
    objs.push(streamObj(c));
  });
  objs.push(fontObj);
  return pdf(objs);
};
// values split across page breaks: card p.1->p.2, email p.2->p.3
const crossPage = multiPage([
  'BT /F1 18 Tf 72 720 Td (First page heading here) Tj ET\nBT /F1 18 Tf 72 90 Td (Card 4111 1111) Tj ET',
  'BT /F1 18 Tf 72 720 Td (1111 1111) Tj ET\nBT /F1 18 Tf 72 90 Td (Mail jordan@) Tj ET',
  'BT /F1 18 Tf 72 720 Td (example.com) Tj ET\nBT /F1 18 Tf 72 690 Td (Last page closing line) Tj ET']);
// password-protected PDF: Standard handler V1/R2 (RC4-40), generated
// here so no binary fixture or external tool is needed. Only the
// content stream needs encrypting (no strings elsewhere).
function rc4(key, data) {
  const S = [...Array(256).keys()]; let j = 0;
  for (let i = 0; i < 256; i++) { j = (j + S[i] + key[i % key.length]) % 256; [S[i], S[j]] = [S[j], S[i]]; }
  let a = 0, b = 0; const out = Buffer.alloc(data.length);
  for (let n = 0; n < data.length; n++) {
    a = (a + 1) % 256; b = (b + S[a]) % 256; [S[a], S[b]] = [S[b], S[a]];
    out[n] = data[n] ^ S[(S[a] + S[b]) % 256];
  }
  return out;
}
const md5 = buf => crypto.createHash('md5').update(buf).digest();
function passwordPdf(userPw, ownerPw, content) {
  const PAD = Buffer.from([0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08, 0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a]);
  const padPw = pw => Buffer.concat([Buffer.from(pw, 'latin1').subarray(0, 32), PAD]).subarray(0, 32);
  const O = rc4(md5(padPw(ownerPw)).subarray(0, 5), padPw(userPw));
  const P = -3904, id = md5(Buffer.from('pdf-security-test-fixture'));
  const pBuf = Buffer.alloc(4); pBuf.writeInt32LE(P);
  const key = md5(Buffer.concat([padPw(userPw), O, pBuf, id])).subarray(0, 5);
  const U = rc4(key, PAD);
  const objKey = n => md5(Buffer.concat([key, Buffer.from([n & 255, (n >> 8) & 255, (n >> 16) & 255, 0, 0])])).subarray(0, 10);
  const encContent = rc4(objKey(4), Buffer.from(content, 'latin1')).toString('latin1');
  const hex = b => '<' + b.toString('hex') + '>';
  return pdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    streamObj(encContent), fontObj,
    `<< /Filter /Standard /V 1 /R 2 /Length 40 /O ${hex(O)} /U ${hex(U)} /P ${P} >>`],
    `/Encrypt 6 0 R /ID [${hex(id)} ${hex(id)}]`);
}
const password = passwordPdf('open1234', 'owner5678',
  'BT /F1 18 Tf 72 720 Td (Call 519-555-0142 now) Tj ET');
fs.writeFileSync('/tmp/benign.pdf', benign);
fs.writeFileSync('/tmp/image-only.pdf', imageOnly);
fs.writeFileSync('/tmp/rotated.pdf', rotated);
fs.writeFileSync('/tmp/crop.pdf', cropOffset);
fs.writeFileSync('/tmp/split.pdf', split);
fs.writeFileSync('/tmp/annot-cover.pdf', annotCover);
fs.writeFileSync('/tmp/partial-cover.pdf', partialCover);
fs.writeFileSync('/tmp/openaction.pdf', openAction);
fs.writeFileSync('/tmp/zero-page.pdf', zeroPage);
fs.writeFileSync('/tmp/dark-page.pdf', darkPage);
fs.writeFileSync('/tmp/rotated180.pdf', rotated180);
fs.writeFileSync('/tmp/rotated270.pdf', rotated270);
fs.writeFileSync('/tmp/vertical.pdf', vertical);
fs.writeFileSync('/tmp/spaced.pdf', spaced);
fs.writeFileSync('/tmp/cross-page.pdf', crossPage);
fs.writeFileSync('/tmp/password.pdf', password);
fs.writeFileSync('/tmp/not-a-pdf.txt', 'hello');
fs.writeFileSync('/tmp/empty.pdf', '');

async function open(page, file) {
  await page.goto(base, { waitUntil: 'load' });
  await page.setInputFiles('#file', file);
  await page.waitForTimeout(2500);
}

async function makeSafe(page) {
  const dlP = page.waitForEvent('download', { timeout: 20000 }).catch(() => null);
  await page.click('#safebtn');
  await page.waitForTimeout(1000);
  const redactAll = page.locator('#banner button', { hasText: 'Redact all' });
  if (await redactAll.count()) await redactAll.first().click();
  const dl = await dlP;
  await page.waitForTimeout(800);
  return dl;
}
async function darkPixels(page, bytes) {
  return page.evaluate(async (b64) => {
    const data = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const doc = await pdfjsLib.getDocument({ data, isEvalSupported: false }).promise;
    const pg = await doc.getPage(1);
    const vp = pg.getViewport({ scale: 1 });
    const c = document.createElement('canvas');
    c.width = vp.width; c.height = vp.height;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await pg.render({ canvasContext: ctx, viewport: vp }).promise;
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let dark = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] < 60 && d[i + 1] < 60 && d[i + 2] < 60) dark++;
    const tc = await pg.getTextContent();
    return { dark, text: tc.items.map(x => x.str).join(' ') };
  }, bytes.toString('base64'));
}

// Dark pixels inside vs outside the region where a redaction bar must
// land. Region is derived from the ORIGINAL fixture's viewport (the
// output page has the viewport's dimensions), so a bar in the wrong
// place — or glyphs alone with no bar — fails the inside threshold.
async function regionDark(page, origBytes, outBytes, box) {
  return page.evaluate(async ({ orig, out, box }) => {
    const dec = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const odoc = await pdfjsLib.getDocument({ data: dec(orig), isEvalSupported: false }).promise;
    const ovp = (await odoc.getPage(1)).getViewport({ scale: 1 });
    const pts = [[box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]]
      .map(q => ovp.convertToViewportPoint(q[0], q[1]));
    const rx = Math.min(...pts.map(q => q[0])) - 6, ry = Math.min(...pts.map(q => q[1])) - 6;
    const rw = Math.max(...pts.map(q => q[0])) - rx + 6, rh = Math.max(...pts.map(q => q[1])) - ry + 6;
    const doc = await pdfjsLib.getDocument({ data: dec(out), isEvalSupported: false }).promise;
    const pg = await doc.getPage(1);
    const vp = pg.getViewport({ scale: 1 });
    const c = document.createElement('canvas');
    c.width = vp.width; c.height = vp.height;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await pg.render({ canvasContext: ctx, viewport: vp }).promise;
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let inside = 0, outside = 0;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      const i = (y * c.width + x) * 4;
      if (d[i] < 60 && d[i + 1] < 60 && d[i + 2] < 60) {
        if (x >= rx && x < rx + rw && y >= ry && y < ry + rh) inside++; else outside++;
      }
    }
    const tc = await pg.getTextContent();
    return { inside, outside, text: tc.items.map(x => x.str).join(' ') };
  }, { orig: origBytes.toString('base64'), out: outBytes.toString('base64'), box });
}

// desktop: empty state + sample flow
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
await page.goto(base, { waitUntil: 'load' });
await page.screenshot({ path: path.join(out, 'desktop-empty.png') });
check('desktop empty state', await page.locator('#dropopen').isVisible());
const audit = async pg => pg.evaluate(() => {
  const vis = [...document.querySelectorAll('body *')].filter(e => {
    const r = e.getBoundingClientRect(), st = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && st.display !== 'none' && st.visibility !== 'hidden'
      && e.children.length === 0 && e.textContent.trim();
  });
  const words = document.body.innerText.split(/\s+/).filter(Boolean);
  return { elements: vis.length, words: words.length, text: vis.map(e => e.textContent.trim()).join(' | ') };
});
let a = await audit(page); console.log('AUDIT desktop-empty', JSON.stringify(a));
check('first screen: headline+button+one line only', a.words <= 13 && a.elements <= 5, a.words + ' words/' + a.elements + ' elements');
await open(page, path.join(root, 'samples/sample-invoice.pdf'));
const findings = await page.locator('#flist').innerText();
const verdict = await page.locator('#verdict').innerText().catch(() => '');
await page.screenshot({ path: path.join(out, 'desktop-sample.png') });
check('sample opens + scans', /issue|finding|hidden|metadata|sensitive/i.test(findings + verdict), verdict.replace(/\n/g, ' '));
a = await audit(page); console.log('AUDIT desktop-sample-default', JSON.stringify(a));
check('post-scan default: verdict+toolbar+Make safe, no findings text', /10 issues found/.test(a.text) && /Details/.test(a.text) && /Make safe/.test(a.text) && /Edit/.test(a.text) && /Redact/.test(a.text) && !/Sensitive|metadata|SIN/i.test(a.text), a.words + ' words/' + a.elements + ' elements');
check('post-scan default: findings/toast hidden, toolbar+pager+download visible',
  !(await page.locator('#findings').isVisible()) && !(await page.locator('#toast').isVisible())
  && await page.locator('#toolbar').isVisible() && await page.locator('#pager').isVisible()
  && await page.locator('#exportbtn').isVisible());
await page.click('#issuesbtn');
check('Details expands findings+toolbar', await page.locator('#findings').isVisible() && await page.locator('#toolbar').isVisible());
await page.click('#issuesbtn');
check('Details collapses again', !(await page.locator('#findings').isVisible()));
console.log('--- findings ---\n' + findings.slice(0, 1500));
const dlPromise = page.waitForEvent('download', { timeout: 20000 }).catch(() => null);
await page.click('#safebtn');
await page.waitForTimeout(1200);
const redactAll = page.locator('#banner button', { hasText: 'Redact all' });
if (await redactAll.count()) await redactAll.first().click();
const dl = await dlPromise;
await page.waitForTimeout(1500);
const banner = await page.locator('#banner').innerText().catch(() => '');
await page.screenshot({ path: path.join(out, 'desktop-safe.png') });
check('make safe downloads', !!dl, banner.replace(/\n/g, ' ').slice(0, 200));
if (dl) {
  const p = path.join(out, 'sample-safe.pdf');
  await dl.saveAs(p);
  const bytes = fs.readFileSync(p);
  // independent verify: extract text + metadata with pdf.js in-page
  const info = await page.evaluate(async (b64) => {
    const data = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const doc = await pdfjsLib.getDocument({ data, isEvalSupported: false, enableScripting: false }).promise;
    let text = '';
    for (let i = 1; i <= doc.numPages; i++) {
      const tc = await (await doc.getPage(i)).getTextContent();
      text += tc.items.map(x => x.str).join(' ') + '\n';
    }
    const meta = await doc.getMetadata().catch(() => null);
    return { pages: doc.numPages, text, info: meta && meta.info };
  }, bytes.toString('base64'));
  fs.writeFileSync(path.join(out, 'sample-safe-text.txt'), info.text);
  console.log('--- safe text ---\n' + info.text.slice(0, 800));
  console.log('--- safe metadata ---', JSON.stringify(info.info));
  const raw = bytes.toString('latin1').replace(/startxref\s*\d+/g,''); // xref offset can contain '4111' by chance
  check('safe copy is raster rebuild (2 pages, no text layer)', info.pages === 2 && info.text.trim() === '');
  check('safe copy bytes: no sensitive strings', !/jordan\.miller|519-555|4111|046 454|N6A 1C2|password/i.test(raw));
  check('safe copy metadata blank', !info.info || (!info.info.Title && !info.info.Author && !info.info.Creator));
  check('safe copy bytes: no sample metadata strings', !/Maple Street|Ascend Security \(sample\)|ReportLab/.test(raw));
}

// regression: rotated + crop-offset redaction must land on the secret
for (const [name, file] of [['rotated', '/tmp/rotated.pdf'], ['crop-offset', '/tmp/crop.pdf']]) {
  await open(page, file);
  const dl = await makeSafe(page);
  const banner2 = await page.locator('#banner').innerText().catch(() => '');
  let dark = 0, text = '';
  if (dl) {
    const pth = '/tmp/' + name + '-safe.pdf';
    await dl.saveAs(pth);
    ({ dark, text } = await darkPixels(page, fs.readFileSync(pth)));
  }
  check(name + ': safe copy actually covers the phone number',
    !!dl && dark > 2000 && !/519/.test(text), 'dark=' + dark + ' ' + banner2.slice(0, 80));
}
// regression: split-run values are found
await open(page, '/tmp/split.pdf');
const splitFindings = await page.locator('#flist').innerText();
check('split card/email across runs flagged',
  /Card-like/.test(splitFindings) && /Email/.test(splitFindings),
  splitFindings.replace(/\n/g, ' ').slice(0, 160));
// regression: annotation cover flagged + covered in output
await open(page, '/tmp/annot-cover.pdf');
const annotFindings = await page.locator('#flist').innerText();
check('annotation cover flagged', /Annotation covers/.test(annotFindings),
  annotFindings.replace(/\n/g, ' ').slice(0, 160));
{
  const dl = await makeSafe(page);
  let dark = 0;
  if (dl) { await dl.saveAs('/tmp/annot-safe.pdf'); ({ dark } = await darkPixels(page, fs.readFileSync('/tmp/annot-safe.pdf'))); }
  check('annotation cover painted over in safe copy', dark > 2000, 'dark=' + dark);
}
// regression: partial annotation cover (one word of a long line)
await open(page, '/tmp/partial-cover.pdf');
const pcFindings = await page.locator('#flist').innerText();
check('partial annotation cover flagged', /Annotation covers/.test(pcFindings),
  pcFindings.replace(/\n/g, ' ').slice(0, 160));
{
  const dl = await makeSafe(page);
  let dark = 0;
  if (dl) { await dl.saveAs('/tmp/partial-safe.pdf'); ({ dark } = await darkPixels(page, fs.readFileSync('/tmp/partial-safe.pdf'))); }
  check('partial cover painted over in safe copy', dark > 3000, 'dark=' + dark);
}
// regression: benign OpenAction destination is not JavaScript
await open(page, '/tmp/openaction.pdf');
const oaFindings = await page.locator('#flist').innerText();
check('benign OpenAction not flagged as JS', !/JavaScript/.test(oaFindings),
  oaFindings.replace(/\n/g, ' ').slice(0, 120));
// regression: zero-page rejected, no half-loaded workspace
await open(page, '/tmp/zero-page.pdf');
const zp = (await page.locator('#banner').innerText().catch(() => ''));
check('zero-page PDF rejected plainly', /no pages/.test(zp) && await page.locator('#dropopen').isVisible(),
  zp.slice(0, 120));

// regression: white-on-dark-image is legitimate, white-on-white hidden
// (sampleBg must sample the rendered pixels, not assume white)
await open(page, '/tmp/dark-page.pdf');
const darkFindings = await page.locator('#flist').innerText();
check('dark page: white-on-dark not flagged, white-on-white flagged',
  /WHITE ON WHITE HIDDEN/.test(darkFindings) && !/LEGITIMATE/.test(darkFindings)
  && (darkFindings.match(/Text matching its background/g) || []).length === 1,
  darkFindings.replace(/\n/g, ' ').slice(0, 200));
// regression: rotated 180/270 + vertical-text redaction pixel checks
for (const [name, file, box] of [
  ['rotated-180', '/tmp/rotated180.pdf', { x: 72, y: 712, w: 240, h: 26 }],
  ['rotated-270', '/tmp/rotated270.pdf', { x: 72, y: 712, w: 240, h: 26 }],
  ['vertical-text', '/tmp/vertical.pdf', { x: 178, y: 195, w: 32, h: 245 }]]) {
  await open(page, file);
  const dl = await makeSafe(page);
  let r = { inside: 0, outside: 0, text: '' };
  if (dl) {
    const pth = '/tmp/' + name + '-safe.pdf';
    await dl.saveAs(pth);
    r = await regionDark(page, fs.readFileSync(file), fs.readFileSync(pth), box);
  }
  check(name + ': redaction bar lands on the phone number',
    !!dl && r.inside > 1500 && r.outside < r.inside * 0.25 && !/519/.test(r.text),
    `inside=${r.inside} outside=${r.outside}`);
}
// pattern edges: spaced digits flagged (checksum-gated), counting row quiet
await open(page, '/tmp/spaced.pdf');
const spacedFindings = await page.locator('#flist').innerText();
check('spaced card/phone/SIN + dotted card flagged, counting row quiet',
  /Card-like number \(spaced digits\)/.test(spacedFindings)
  && /Phone number \(spaced digits\)/.test(spacedFindings)
  && /SIN-like number \(spaced digits\)/.test(spacedFindings)
  && /Card-like number —/.test(spacedFindings)
  && (spacedFindings.match(/spaced digits/g) || []).length === 3,
  spacedFindings.replace(/\n/g, ' ').slice(0, 260));
// pattern edges: values split across page breaks
await open(page, '/tmp/cross-page.pdf');
const crossFindings = await page.locator('#flist').innerText();
check('card + email split across pages flagged',
  /Card-like number — p\.1–2/.test(crossFindings) && /Email address — p\.2–3/.test(crossFindings)
  && (crossFindings.match(/split across pages/g) || []).length === 2,
  crossFindings.replace(/\n/g, ' ').slice(0, 260));
{
  const dl = await makeSafe(page);
  const banner3 = await page.locator('#banner').innerText().catch(() => '');
  let text = '', pages = 0;
  if (dl) {
    await dl.saveAs('/tmp/cross-safe.pdf');
    const info = await page.evaluate(async b64 => {
      const data = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      const doc = await pdfjsLib.getDocument({ data, isEvalSupported: false }).promise;
      let t = '';
      for (let i = 1; i <= doc.numPages; i++)
        t += (await (await doc.getPage(i)).getTextContent()).items.map(x => x.str).join(' ') + ' ';
      return { pages: doc.numPages, text: t };
    }, fs.readFileSync('/tmp/cross-safe.pdf').toString('base64'));
    text = info.text; pages = info.pages;
  }
  check('cross-page safe copy: 3 pages, no split value readable',
    !!dl && pages === 3 && !/4111|jordan/.test(text) && /Safe to send/.test(banner3),
    banner3.slice(0, 100));
}
// password PDF end-to-end: wrong password re-prompts, correct opens,
// scan flags phone + encryption, safe copy is unencrypted
await page.goto(base, { waitUntil: 'load' });
await page.setInputFiles('#file', '/tmp/password.pdf');
await page.waitForSelector('#modal.show', { timeout: 10000 });
check('password PDF prompts for password', /password-protected/.test(await page.locator('#modalmsg').innerText()));
await page.fill('#modalinput', 'wrongpass');
await page.click('#modalok');
await page.waitForSelector('#modal.show', { timeout: 10000 });
check('wrong password re-prompts, input cleared',
  /did not work/.test(await page.locator('#modalmsg').innerText())
  && (await page.locator('#modalinput').inputValue()) === '');
await page.fill('#modalinput', 'open1234');
await page.click('#modalok');
await page.waitForTimeout(2500);
const pwFindings = await page.locator('#flist').innerText();
check('correct password opens + scans (phone + encrypted flagged)',
  /Phone number/.test(pwFindings) && /Encrypted/.test(pwFindings),
  pwFindings.replace(/\n/g, ' ').slice(0, 200));
{
  const dl = await makeSafe(page);
  const banner4 = await page.locator('#banner').innerText().catch(() => '');
  let raw = '';
  if (dl) { await dl.saveAs('/tmp/password-safe.pdf'); raw = fs.readFileSync('/tmp/password-safe.pdf').toString('latin1'); }
  check('password safe copy: unencrypted, phone gone, named safe',
    !!dl && !/\/Encrypt/.test(raw) && !/519-555/.test(raw)
    && /-safe\.pdf$/.test(await dl.suggestedFilename()) && /Safe to send/.test(banner4),
    banner4.slice(0, 100));
}

// benign / image-only / wrong-type / empty
await open(page, '/tmp/benign.pdf');
const bf = await page.locator('#flist').innerText();
const bv = await page.locator('#verdict').innerText();
check('benign PDF no sensitive findings', !/password|secret|sensitive/i.test(bf) && /No issues found/.test(bv), bv);
await open(page, '/tmp/image-only.pdf');
const imf = (await page.locator('#verdict').innerText()) + ' ' + (await page.locator('#flist').innerText());
await page.screenshot({ path: path.join(out, 'desktop-image-only.png') });
check('image-only explained, not called clean', /not checked/i.test(imf), imf.slice(0, 200).replace(/\n/g, ' '));
{
  const dl = await makeSafe(page);
  const fname = dl ? await dl.suggestedFilename() : '';
  const btxt = await page.locator('#banner').innerText().catch(() => '');
  check('scanned make-safe is unverified, never "Safe to send"',
    /unverified/.test(fname) && /not fully checked/.test(btxt),
    fname + ' ' + btxt.slice(0, 100));
}
await open(page, '/tmp/not-a-pdf.txt');
const wt = (await page.locator('#banner').innerText().catch(() => '')) + (await page.locator('#openstatus').innerText().catch(() => ''));
check('wrong type rejected plainly', wt.trim().length > 0, wt.slice(0, 160).replace(/\n/g, ' '));
await open(page, '/tmp/empty.pdf');
const em = (await page.locator('#banner').innerText().catch(() => '')) + (await page.locator('#openstatus').innerText().catch(() => ''));
check('empty file rejected plainly', em.trim().length > 0, em.slice(0, 160).replace(/\n/g, ' '));
check('no page errors', errors.length === 0, errors.join('; ').slice(0, 200));

// mobile
const mob = await browser.newPage(isFirefox
  ? { viewport: { width: 390, height: 844 }, acceptDownloads: true }
  : { viewport: { width: 390, height: 844 }, acceptDownloads: true, hasTouch: true, isMobile: true });
await mob.goto(base, { waitUntil: 'load' });
await mob.screenshot({ path: path.join(out, 'mobile-empty.png') });
check('mobile empty state, one action', await mob.locator('#dropopen').isVisible());
a = await audit(mob); console.log('AUDIT mobile-empty', JSON.stringify(a));
check('mobile first screen minimal', a.words <= 13 && a.elements <= 5, a.words + ' words/' + a.elements + ' elements');
await open(mob, path.join(root, 'samples/sample-invoice.pdf'));
await mob.screenshot({ path: path.join(out, 'mobile-sample.png') });
const overflow = await mob.evaluate(() => document.documentElement.scrollWidth <= 391);
check('mobile no horizontal overflow', overflow);
check('mobile Make safe visible', await mob.locator('#safebtn').isVisible());
a = await audit(mob); console.log('AUDIT mobile-sample-default', JSON.stringify(a));
check('mobile post-scan: toolbar visible, findings sheet closed', await mob.locator('#toolbar').isVisible() && !(await mob.locator('#findings').isVisible()) && !(await mob.locator('#toast').isVisible()), a.words + ' words/' + a.elements + ' elements');
await mob.click('#issuesbtn');
check('mobile Details opens sheet on tap', await mob.locator('#findings').isVisible());

await browser.close(); server.close();
const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
