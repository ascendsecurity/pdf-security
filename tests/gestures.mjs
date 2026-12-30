// Edit-gesture suite: exact release build, desktop + mobile. CHROME=/path/to/chrome npm run test:gestures
// Firefox: BROWSER=firefox FIREFOX=/path/to/firefox npm run test:gestures (mobile = viewport + click)
import { chromium, firefox } from 'playwright-core';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = process.env.ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isFirefox = process.env.BROWSER === 'firefox';
const out = path.join(root, 'tests', isFirefox ? 'evidence-firefox' : 'evidence');
const types = { '.html':'text/html', '.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm', '.pdf':'application/pdf', '.svg':'image/svg+xml', '.css':'text/css' };
const server = http.createServer((req,res)=>{
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]==='/'?'/index.html':req.url.split('?')[0]));
  if(!p.startsWith(root)||!fs.existsSync(p)){res.writeHead(404);return res.end();}
  res.writeHead(200,{'Content-Type':types[path.extname(p)]||'application/octet-stream'});
  fs.createReadStream(p).pipe(res);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = isFirefox ? await firefox.launch({ executablePath:process.env.FIREFOX })
  : await chromium.launch({ executablePath:process.env.CHROME, args:['--no-sandbox'] });
console.log('browser:', isFirefox?'firefox':'chromium');
const results=[]; const check=(n,ok,d='')=>{results.push({n,ok});console.log(ok?'PASS':'FAIL',n,d);};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

async function openSample(page){
  await page.goto(base,{waitUntil:'load'});
  await page.setInputFiles('#file', path.join(root,'samples/sample-invoice.pdf'));
  await page.waitForTimeout(2500);
}
async function hotBox(page, text){
  return page.evaluate((t)=>{
    const els=[...document.querySelectorAll('.hot')];
    const el=els.find(e=>(e.title||'').includes(t));
    if(!el) return null;
    const r=el.getBoundingClientRect();
    return {x:r.x,y:r.y,w:r.width,h:r.height,title:el.title};
  }, text);
}
async function scrollToWord(page,text){
  await page.evaluate((t)=>{
    const el=[...document.querySelectorAll('.hot')].find(e=>(e.title||'').includes(t));
    if(!el)return;
    const stage=document.querySelector('#stage');
    const r=el.getBoundingClientRect(),sr=stage.getBoundingClientRect();
    stage.scrollTop+=r.top-sr.top-120;
  },text);
  await page.waitForTimeout(350);
  return hotBox(page,text);
}
async function drag(page,x1,y1,x2,y2){
  await page.mouse.move(x1,y1); await page.mouse.down();
  await page.mouse.move((x1+x2)/2,(y1+y2)/2,{steps:6});
  await page.mouse.move(x2,y2,{steps:6}); await page.mouse.up();
  await page.waitForTimeout(500);
}
const overlayText = page => page.evaluate(()=>document.querySelector('#overlay').innerText);
const boxCount = (page,sel)=>page.evaluate(s=>document.querySelectorAll(s).length,sel);

/* ---------- DESKTOP ---------- */
const page = await browser.newPage({viewport:{width:1280,height:900},acceptDownloads:true});
const errors=[]; page.on('pageerror',e=>errors.push(String(e)));
await openSample(page);
check('desktop post-scan: toolbar visible, findings hidden',
  await page.locator('#toolbar').isVisible() && !(await page.locator('#findings').isVisible()));
check('desktop post-scan: verdict+Make safe+Download visible',
  await page.locator('#verdict').isVisible() && await page.locator('#safebtn').isVisible() && await page.locator('#exportbtn').isVisible());
await page.screenshot({path:path.join(out,'desktop-sample.png')});

// Protect/redact is the default; edit hotspots live under Edit tab
await page.click('[data-tab="edit"]');await page.waitForTimeout(400);
// capture word boxes before modes change overlay
const boxes={};
for(const t of ['Sourdough','Croissants','Delivery','Holiday','Thank you']) boxes[t]=await hotBox(page,t);
console.log('boxes',JSON.stringify(boxes));
check('word targets found', Object.values(boxes).every(Boolean));

// 1. edit a word (click hot target, editor opens)
await page.mouse.click(boxes['Sourdough'].x+30, boxes['Sourdough'].y+boxes['Sourdough'].h/2);
await page.waitForTimeout(400);
check('editor opens on word click', await page.locator('#editor').isVisible(),
  await page.locator('#editorinput').inputValue().catch(()=>''));
await page.fill('#editorinput','ZZEDITED loaves (case of 12)');
await page.click('#editorsave'); await page.waitForTimeout(500);
check('edit applied in overlay', (await overlayText(page)).includes('ZZEDITED'));

// 2. undo / redo
await page.click('#undo'); await page.waitForTimeout(400);
check('undo removes edit', !(await overlayText(page)).includes('ZZEDITED'));
await page.click('#redo'); await page.waitForTimeout(400);
check('redo restores edit', (await overlayText(page)).includes('ZZEDITED'));

// 3. redact by word search
await page.click('[data-tab="protect"]'); await page.waitForTimeout(300);
await page.fill('#search','Croissants');
await page.click('#searchbtn'); await page.waitForTimeout(500);
check('redact-by-word adds black box', await boxCount(page,'.box.black')>=1,
  'black='+await boxCount(page,'.box.black'));

// 4. redact drag over Delivery line
await page.click('[data-tab="edit"]'); await page.click('[data-mode="edit"]'); await page.waitForTimeout(200);
let b=await scrollToWord(page,'Delivery') || boxes['Delivery'];
await page.click('[data-tab="protect"]'); await page.click('[data-mode="redact"]'); await page.waitForTimeout(300);
await drag(page,b.x-4,b.y+2,b.x+b.w+40,b.y+b.h-2);
check('redact drag adds black box', await boxCount(page,'.box.black')>=2,
  'black='+await boxCount(page,'.box.black'));

// 5. erase drag over Holiday line
await page.click('[data-tab="edit"]'); await page.click('[data-mode="edit"]'); await page.waitForTimeout(200);
b=await scrollToWord(page,'Holiday') || boxes['Holiday'];
await page.click('[data-tab="protect"]'); await page.click('[data-mode="erase"]'); await page.waitForTimeout(300);
await drag(page,b.x-4,b.y+2,b.x+b.w+40,b.y+b.h-2);
check('erase drag adds erase box', await boxCount(page,'.box.erase')>=1,
  'erase='+await boxCount(page,'.box.erase'));

// 6. add text in empty area (below Thank-you line)
await page.click('[data-tab="edit"]'); await page.click('[data-mode="add"]'); await page.waitForTimeout(300);
await page.evaluate(()=>{document.querySelector('#stage').scrollTop=520;});
await page.waitForTimeout(400);
const wrap=await page.evaluate(()=>{const r=document.querySelector('#pagewrap').getBoundingClientRect();const st=document.querySelector('#stage').getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height,stageBottom:st.bottom};});
console.log('add click target',JSON.stringify(wrap));
await page.mouse.click(wrap.x+90, Math.min(wrap.y+wrap.h-70, wrap.stageBottom-40));
await page.waitForTimeout(400);
check('add editor opens', await page.locator('#editor').isVisible());
await page.fill('#editorinput','ZZADDED note');
await page.click('#editorsave'); await page.waitForTimeout(500);
check('added text in overlay', (await overlayText(page)).includes('ZZADDED'));

// 7. cover & retype: edit-mode drag over Thank-you line (start left of hot button)
await page.click('[data-tab="edit"]'); await page.click('[data-mode="edit"]'); await page.waitForTimeout(300);
b=await scrollToWord(page,'INVOICE') || boxes['Thank you'];
const wrapX=await page.evaluate(()=>document.querySelector('#pagewrap').getBoundingClientRect().x);
await drag(page,Math.max(wrapX+8,b.x-70),b.y+3,b.x+b.w+10,b.y+b.h-3);
check('cover drag opens retype editor', await page.locator('#editor').isVisible(),
  await page.locator('#editorlabel').innerText().catch(()=>''));
await page.fill('#editorinput','ZZCOVERED');
await page.click('#editorsave'); await page.waitForTimeout(500);
check('cover text in overlay', (await overlayText(page)).includes('ZZCOVERED'));

await page.screenshot({path:path.join(out,'desktop-edited.png')});

// 8. Details shows findings, Hide closes
await page.click('#issuesbtn'); await page.waitForTimeout(400);
check('Details shows findings', await page.locator('#findings').isVisible());
await page.screenshot({path:path.join(out,'desktop-details.png')});
await page.click('#issuesbtn'); await page.waitForTimeout(300);
check('Hide closes findings, toolbar stays',
  !(await page.locator('#findings').isVisible()) && await page.locator('#toolbar').isVisible());

// 9. download edited PDF
const dlP=page.waitForEvent('download',{timeout:20000}).catch(()=>null);
await page.click('#exportbtn');
const dl=await dlP;
check('edited download fires', !!dl, dl?await dl.suggestedFilename():'');
if(dl) await dl.saveAs(path.join(out,'edited-output.pdf'));
check('no desktop page errors', errors.length===0, errors.join(';').slice(0,200));

/* ---------- MOBILE ---------- */
const mob=await browser.newPage(isFirefox?{viewport:{width:390,height:844},acceptDownloads:true}:{viewport:{width:390,height:844},acceptDownloads:true,hasTouch:true,isMobile:true});
const merrors=[]; mob.on('pageerror',e=>merrors.push(String(e)));
await openSample(mob);
check('mobile post-scan: toolbar+Make safe visible, sheet closed',
  await mob.locator('#toolbar').isVisible() && await mob.locator('#safebtn').isVisible()
  && !(await mob.locator('#findings').isVisible()));
check('mobile no horizontal overflow',
  await mob.evaluate(()=>document.documentElement.scrollWidth<=391));
await mob.screenshot({path:path.join(out,'mobile-sample.png')});

// mobile edit: tap a word near top (INVOICE / Jordan)
await mob.click('[data-tab="edit"]'); await mob.waitForTimeout(400);
let mb=await hotBox(mob,'Jordan') || await hotBox(mob,'INVOICE');
console.log('mobile box',JSON.stringify(mb));
if(isFirefox) await mob.mouse.click(mb.x+Math.min(30,mb.w/2), mb.y+mb.h/2);
else await mob.touchscreen.tap(mb.x+Math.min(30,mb.w/2), mb.y+mb.h/2);
await mob.waitForTimeout(600);
check('mobile editor opens on tap', await mob.locator('#editor').isVisible(),
  await mob.locator('#editorinput').inputValue().catch(()=>''));
await mob.fill('#editorinput','ZZMOBILE');
await mob.click('#editorsave'); await mob.waitForTimeout(500);
check('mobile edit applied', (await overlayText(mob)).includes('ZZMOBILE'));

// mobile redact drag
await mob.click('[data-tab="protect"]'); await mob.click('[data-mode="redact"]'); await mob.waitForTimeout(300);
mb=await mob.evaluate(()=>{const r=document.querySelector('#pagewrap').getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height};});
await drag(mob, mb.x+30, mb.y+120, mb.x+mb.w-40, mb.y+150);
check('mobile redact drag adds black box', await boxCount(mob,'.box.black')>=1,
  'black='+await boxCount(mob,'.box.black'));

// mobile Details sheet only on tap
await mob.click('#issuesbtn'); await mob.waitForTimeout(400);
check('mobile Details opens sheet on tap', await mob.locator('#findings').isVisible());
await mob.click('#findclose'); await mob.waitForTimeout(300);
check('mobile Close hides sheet, toolbar stays',
  !(await mob.locator('#findings').isVisible()) && await mob.locator('#toolbar').isVisible());
await mob.screenshot({path:path.join(out,'mobile-edited.png')});
check('no mobile page errors', merrors.length===0, merrors.join(';').slice(0,200));

await browser.close(); server.close();
const failed=results.filter(r=>!r.ok);
console.log(`\n${results.length-failed.length}/${results.length} gesture checks passed`);
process.exit(failed.length?1:0);
