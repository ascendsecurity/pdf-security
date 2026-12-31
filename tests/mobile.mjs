// Mobile layout regression: menu/items must not eat the screen.
// Stage must be >=60% of viewport height in every tab on phones and
// short landscape; header/tool row stay single slim rows; primary
// actions (Make safe, pager, verdict/Details) visible without scrolling.
// Run: CHROME=/path/to/chrome npm run test:mobile
import { chromium } from 'playwright-core';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = process.env.ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css',
  '.pdf':'application/pdf', '.svg':'image/svg+xml' };
const server = http.createServer((req,res)=>{
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]==='/'?'/index.html':req.url.split('?')[0]));
  if(!p.startsWith(root)||!fs.existsSync(p)){res.writeHead(404);return res.end();}
  res.writeHead(200,{'Content-Type':types[path.extname(p)]||'application/octet-stream'});
  fs.createReadStream(p).pipe(res);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ executablePath:process.env.CHROME, args:['--no-sandbox'] });
const results=[]; const check=(n,ok,d='')=>{results.push({n,ok});console.log(ok?'PASS':'FAIL',n,d);};

for(const vp of [{width:390,height:844},{width:360,height:640},{width:844,height:390}]){
  const tag=`${vp.width}x${vp.height}`;
  const ctx=await browser.newContext({viewport:vp,hasTouch:true,isMobile:vp.width<600});
  const page=await ctx.newPage();
  const errors=[]; page.on('pageerror',e=>errors.push(String(e)));
  await page.goto(base,{waitUntil:'load'}); await page.waitForTimeout(500);
  check(`${tag} empty: Open PDF visible, no h-overflow`,
    await page.locator('#dropopen').isVisible() &&
    await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.setInputFiles('#file', path.join(root,'samples/sample-invoice.pdf'));
  await page.waitForTimeout(2500);
  check(`${tag} first-time: Make safe + verdict + pager visible, Scroll mode`,
    await page.locator('#safebtn').isVisible() && await page.locator('#verdict').isVisible() &&
    await page.locator('#pager').isVisible() &&
    await page.evaluate(()=>document.querySelector('[data-mode].on')?.dataset.mode)==='scroll');
  for(const tab of ['protect','home','edit','pages']){
    await page.click(`[data-tab="${tab}"]`); await page.waitForTimeout(300);
    const m=await page.evaluate(()=>{
      const h=s=>{const e=document.querySelector(s);if(!e)return 0;
        return getComputedStyle(e).display==='none'?0:e.getBoundingClientRect().height;};
      const panel=document.querySelector('.ribbonpanel:not([hidden])');
      return {stagePct:h('#stage')/innerHeight*100, header:h('header'),
        panel:panel?panel.getBoundingClientRect().height:0,
        thumbs:h('#thumbs'), hOverflow:document.documentElement.scrollWidth>innerWidth+1};
    });
    check(`${tag} ${tab}: stage >=60% (${m.stagePct.toFixed(0)}%), slim header/tool row, no thumbs/overflow`,
      m.stagePct>=60 && m.header<=60 && m.panel<=62 && m.thumbs===0 && !m.hOverflow,
      JSON.stringify(m));
  }
  /* header primary actions fully inside viewport, even with long verdict */
  await page.evaluate(()=>{document.querySelector('#verdict').textContent='Scanned image — not checked';});
  await page.waitForTimeout(200);
  const hdr=await page.evaluate(()=>{const o={};
    for(const id of ['verdict','undo','redo','exportbtn','safebtn']){
      const r=document.getElementById(id).getBoundingClientRect();
      o[id]={left:r.left,right:r.right,w:r.width};}
    o.vw=innerWidth;return o;});
  check(`${tag} header actions unclipped with long verdict`,
    ['verdict','exportbtn','safebtn'].every(id=>hdr[id].left>=0&&hdr[id].right<=hdr.vw+1&&hdr[id].w>30),
    JSON.stringify(hdr));
  /* verdict chip opens Details sheet, close returns to PDF */
  await page.click('#verdict'); await page.waitForTimeout(400);
  check(`${tag} verdict tap opens Details sheet`, await page.locator('#findings').isVisible());
  await page.click('#findclose'); await page.waitForTimeout(300);
  check(`${tag} Details close hides sheet`, !(await page.locator('#findings').isVisible()));
  check(`${tag} no page errors`, errors.length===0, errors.join(';'));
  await ctx.close();
}
await browser.close(); server.close();
const failed=results.filter(r=>!r.ok);
console.log(`\n${results.length-failed.length}/${results.length} passed`);
process.exit(failed.length?1:0);
