// Mobile touch-scroll regression: swipe directly on the rendered PDF page
// must scroll the stage both ways and reach the bottom of the page, while
// Redact/Erase drags still draw. Chromium only (CDP touch events).
// Run: CHROME=/path/to/chrome npm run test:scroll
import { chromium } from 'playwright-core';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = process.env.ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css',
  '.pdf':'application/pdf', '.svg':'image/svg+xml', '.wasm':'application/wasm' };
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

async function swipe(ctx,page,x,y1,y2){
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y:y1,id:1}]});
  for(let i=1;i<=12;i++){
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y1+(y2-y1)*i/12,id:1}]});
    await page.waitForTimeout(25);
  }
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await page.waitForTimeout(700); /* momentum settle */
}
const stageInfo = page => page.evaluate(()=>{
  const s=document.querySelector('#stage'), pw=document.querySelector('#pagewrap');
  const sr=s.getBoundingClientRect(), pr=pw.getBoundingClientRect();
  return { top:s.scrollTop, max:s.scrollHeight-s.clientHeight,
    pageBottomVisible: pr.bottom<=sr.bottom+2, pageTop:pr.top, stageBottom:sr.bottom,
    mode:document.querySelector('[data-mode].on')?.dataset.mode,
    touchAction:getComputedStyle(document.querySelector('#overlay')).touchAction };
});
async function touchDrag(ctx,page,x1,y1,x2,y2){
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x1,y:y1,id:1}]});
  for(let i=1;i<=10;i++){
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',
      touchPoints:[{x:x1+(x2-x1)*i/10,y:y1+(y2-y1)*i/10,id:1}]});
    await page.waitForTimeout(25);
  }
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await page.waitForTimeout(500);
}

for(const vp of [{width:390,height:844},{width:360,height:640}]){
  const tag = `${vp.width}x${vp.height}`;
  const ctx = await browser.newContext({viewport:vp,hasTouch:true,isMobile:true});
  const page = await ctx.newPage();
  const errors=[]; page.on('pageerror',e=>errors.push(String(e)));
  await page.goto(base,{waitUntil:'load'});
  await page.setInputFiles('#file', path.join(root,'samples/sample-invoice.pdf'));
  await page.waitForTimeout(2500);
  /* 0.4.2: whole page can fit the taller stage at fit-width, so zoom in
     to get a page taller than the stage — that is the scroll case. */
  await page.click('#zoomin'); await page.click('#zoomin'); await page.waitForTimeout(800);
  let info = await stageInfo(page);
  check(`${tag} phone lands in Scroll mode, page taller than stage`,
    info.mode==='scroll' && info.max>40, JSON.stringify(info));
  /* swipe up directly on the PDF page (coords inside the stage) */
  const stageBox = () => page.evaluate(()=>{const r=document.querySelector('#stage').getBoundingClientRect();
    const pw=document.querySelector('#pagewrap').getBoundingClientRect();
    return {x:pw.x+pw.width/2, top:r.top, bottom:r.bottom};});
  let box = await stageBox();
  await swipe(ctx,page,box.x,box.bottom-80,box.top+15);
  info = await stageInfo(page);
  check(`${tag} swipe up on PDF scrolls down the page`, info.top>40, 'scrollTop='+info.top);
  /* keep swiping until bottom of page is reachable/visible */
  for(let i=0;i<4 && !info.pageBottomVisible;i++){
    box = await stageBox();
    await swipe(ctx,page,box.x,box.bottom-80,box.top+15);
    info = await stageInfo(page);
  }
  check(`${tag} bottom of PDF page reachable by swipe`, info.pageBottomVisible,
    `scrollTop=${info.top}/${info.max}`);
  check(`${tag} pager reachable below stage`,
    await page.locator('#pager').isVisible() && await page.locator('#next').isVisible());
  box = await stageBox();
  await swipe(ctx,page,box.x,box.top+15,box.bottom-80);
  const after = await stageInfo(page);
  check(`${tag} swipe down on PDF scrolls back up`, after.top<info.top,
    `${info.top} -> ${after.top}`);
  /* Home / Pages tabs must not trap scrolling either */
  for(const tab of ['home','pages','protect']){
    await page.evaluate(()=>{document.querySelector('#stage').scrollTop=0;});
    await page.click(`[data-tab="${tab}"]`); await page.waitForTimeout(300);
    box = await stageBox();
    await swipe(ctx,page,box.x,box.bottom-80,box.top+15);
    info = await stageInfo(page);
    check(`${tag} ${tab} tab swipe on PDF scrolls`, info.top>30,
      `mode=${info.mode} scrollTop=${info.top}`);
  }
  /* Redact drag still draws (touch), Erase too */
  await page.evaluate(()=>{document.querySelector('#stage').scrollTop=0;});
  await page.click('[data-mode="redact"]'); await page.waitForTimeout(300);
  let pw = await page.evaluate(()=>{const r=document.querySelector('#pagewrap').getBoundingClientRect();
    const s=document.querySelector('#stage').getBoundingClientRect();
    return {x:r.x,y:Math.max(r.y,s.top)+30,w:r.width};});
  await touchDrag(ctx,page,pw.x+30,pw.y,pw.x+pw.w-40,pw.y+35);
  check(`${tag} redact touch drag adds black box`,
    await page.evaluate(()=>document.querySelectorAll('.box.black').length)>=1);
  await page.click('[data-mode="erase"]'); await page.waitForTimeout(300);
  await touchDrag(ctx,page,pw.x+30,pw.y+60,pw.x+pw.w-40,pw.y+95);
  check(`${tag} erase touch drag adds erase box`,
    await page.evaluate(()=>document.querySelectorAll('.box.erase').length)>=1);
  /* back to Scroll: swipe works again */
  await page.click('[data-mode="scroll"]'); await page.waitForTimeout(300);
  box = await stageBox();
  await swipe(ctx,page,box.x,box.bottom-80,box.top+15);
  info = await stageInfo(page);
  check(`${tag} Scroll tool swipe scrolls again`, info.top>30,'scrollTop='+info.top);
  /* Erase -> Scroll: search label must match what search actually does */
  await page.click('[data-mode="erase"]'); await page.waitForTimeout(200);
  await page.click('[data-mode="scroll"]'); await page.waitForTimeout(200);
  check(`${tag} Erase->Scroll resets search label to Redact all`,
    await page.evaluate(()=>document.querySelector('#searchbtn').textContent)==='Redact all');
  /* opening a second PDF lands back in Scroll, not the last drawing tool */
  await page.click('[data-mode="redact"]'); await page.waitForTimeout(200);
  await page.setInputFiles('#file', path.join(root,'samples/sample-invoice.pdf'));
  await page.waitForTimeout(2500);
  /* 0.4.2: whole page can fit the taller stage at fit-width, so zoom in
     to get a page taller than the stage — that is the scroll case. */
  await page.click('#zoomin'); await page.click('#zoomin'); await page.waitForTimeout(800);
  info = await stageInfo(page);
  check(`${tag} second PDF lands in Scroll again`, info.mode==='scroll',
    'mode='+info.mode);
  check(`${tag} no page errors`, errors.length===0, errors.join(';').slice(0,160));
  await ctx.close();
}

/* desktop unchanged: Redact is still the landing tool */
const dctx = await browser.newContext({viewport:{width:1280,height:900}});
const dpage = await dctx.newPage();
await dpage.goto(base,{waitUntil:'load'});
await dpage.setInputFiles('#file', path.join(root,'samples/sample-invoice.pdf'));
await dpage.waitForTimeout(2500);
check('desktop still lands in Redact',
  await dpage.evaluate(()=>document.querySelector('[data-mode].on')?.dataset.mode)==='redact');
await dctx.close();

await browser.close(); server.close();
const failed=results.filter(r=>!r.ok);
console.log(`\n${results.length-failed.length}/${results.length} scroll checks passed`);
process.exit(failed.length?1:0);
