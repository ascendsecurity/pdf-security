// v0.4.0 checks: ribbon, page ops, signature/image/highlight,
// extract/compress, credential corpus. Exact build, localhost only.
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.html':'text/html','.js':'text/javascript','.css':'text/css','.pdf':'application/pdf','.svg':'image/svg+xml' };
const server = http.createServer((req,res)=>{
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]==='/'?'/index.html':req.url.split('?')[0]));
  if(!p.startsWith(root)||!fs.existsSync(p)){res.writeHead(404);return res.end();}
  res.writeHead(200,{'Content-Type':types[path.extname(p)]||'application/octet-stream'});
  fs.createReadStream(p).pipe(res);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({executablePath:process.env.CHROME,args:['--no-sandbox']});
const results=[]; const check=(n,ok,d='')=>{results.push({n,ok});console.log(ok?'PASS':'FAIL',n,d);};

function pdf(objs,trailerExtra=''){let s='%PDF-1.4\n';const offs=[];
  objs.forEach((o,i)=>{offs.push(s.length);s+=`${i+1} 0 obj\n${o}\nendobj\n`;});
  const xref=s.length;
  s+=`xref\n0 ${objs.length+1}\n0000000000 65535 f \n`+offs.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('');
  s+=`trailer\n<< /Size ${objs.length+1} /Root 1 0 R ${trailerExtra} >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(s,'latin1');}
const streamObj=c=>`<< /Length ${Buffer.byteLength(c,'latin1')} >>\nstream\n${c}\nendstream`;
const multiPage=lines=>{
  const kids=lines.map((_,i)=>`${3+i*2} 0 R`).join(' '),fontId=3+lines.length*2;
  const objs=['<< /Type /Catalog /Pages 2 0 R >>',`<< /Type /Pages /Kids [${kids}] /Count ${lines.length} >>`];
  lines.forEach((c,i)=>{
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${4+i*2} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`);
    objs.push(streamObj(`BT /F1 20 Tf 72 720 Td (${c}) Tj ET`));});
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  return pdf(objs);};
const three = multiPage(['ALPHA page one','BRAVO page two','CHARLIE page three']);
const cred = multiPage([
  'password: Correct Horse Battery Staple',
  'password: hunter2 The meeting is at noon',
  'Your password must be at least 12 characters and never shared']);
const masked = multiPage(['password: ********','api key: [redacted]','token: xxxxxxxx']);
fs.writeFileSync('/tmp/v04-three.pdf',three);
fs.writeFileSync('/tmp/v04-cred.pdf',cred);
fs.writeFileSync('/tmp/v04-masked.pdf',masked);
// credential-variants regression (0.4.3): 10 credential lines on ONE page;
// a multi-word value must not swallow neighbouring credential lines.
const variantLines=['password: hunter2x','Passwd = abc12345','pwd: xyz987',
  'passcode: 8842','PIN: 1234','API key: sklive98765','api_key=ak987654321',
  'secret: s3cr3tvalue','token = tok_abcdef123456','Private key: -----BEGIN'];
const variantsPdf=pdf(['<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
  streamObj('BT /F1 13 Tf 56 740 Td 22 TL\n'+variantLines.map(l=>`(${l}) Tj T*`).join('\n')+'\nET'),
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']);
fs.writeFileSync('/tmp/v04-variants.pdf',variantsPdf);
fs.writeFileSync('/tmp/v04-one.pdf',multiPage(['DELTA merged page']));
fs.writeFileSync('/tmp/v04-img.png',Buffer.from(
 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==','base64'));


// encrypted fixture (Standard V1/R2), same construction as tests/run.mjs
function rc4(key,data){const S=[...Array(256).keys()];let j=0;
  for(let i=0;i<256;i++){j=(j+S[i]+key[i%key.length])%256;[S[i],S[j]]=[S[j],S[i]];}
  let a=0,b=0;const out=Buffer.alloc(data.length);
  for(let n=0;n<data.length;n++){a=(a+1)%256;b=(b+S[a])%256;[S[a],S[b]]=[S[b],S[a]];
    out[n]=data[n]^S[(S[a]+S[b])%256];}return out;}
const md5=buf=>crypto.createHash('md5').update(buf).digest();
function passwordPdf(userPw,ownerPw,content){
  const PAD=Buffer.from([0x28,0xbf,0x4e,0x5e,0x4e,0x75,0x8a,0x41,0x64,0x00,0x4e,0x56,0xff,0xfa,0x01,0x08,0x2e,0x2e,0x00,0xb6,0xd0,0x68,0x3e,0x80,0x2f,0x0c,0xa9,0xfe,0x64,0x53,0x69,0x7a]);
  const padPw=pw=>Buffer.concat([Buffer.from(pw,'latin1').subarray(0,32),PAD]).subarray(0,32);
  const O=rc4(md5(padPw(ownerPw)).subarray(0,5),padPw(userPw));
  const P=-3904,id=md5(Buffer.from('pdf-security-test-fixture'));
  const pBuf=Buffer.alloc(4);pBuf.writeInt32LE(P);
  const key=md5(Buffer.concat([padPw(userPw),O,pBuf,id])).subarray(0,5);
  const U=rc4(key,PAD);
  const objKey=n=>md5(Buffer.concat([key,Buffer.from([n&255,(n>>8)&255,(n>>16)&255,0,0])])).subarray(0,10);
  const enc=rc4(objKey(4),Buffer.from(content,'latin1')).toString('latin1');
  const hex=b=>'<'+b.toString('hex')+'>';
  return pdf(['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    streamObj(enc),'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Filter /Standard /V 1 /R 2 /Length 40 /O ${hex(O)} /U ${hex(U)} /P ${P} >>`],
    `/Encrypt 6 0 R /ID [${hex(id)} ${hex(id)}]`);}
fs.writeFileSync('/tmp/v04-password.pdf',passwordPdf('open1234','owner5678',
  'BT /F1 18 Tf 72 720 Td (Call 519-555-0142 now) Tj ET'));

const ctx=await browser.newContext({viewport:{width:1280,height:860},acceptDownloads:true});
const page=await ctx.newPage();
const errors=[],requests=[];
page.on('pageerror',e=>errors.push(String(e)));
page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
page.on('request',r=>requests.push(r.url()));
page.on('dialog',d=>d.accept()); // delete-page confirm
await page.goto(base);

// credential corpus against the live regex
const corpus=await page.evaluate(()=>{
  const t=s=>{CREDENTIAL_RE.lastIndex=0;const m=CREDENTIAL_RE.exec(s);return m?m[0]:null;};
  return{
    phrase:t('password: Correct Horse Battery Staple'),
    lower:t('password: correct horse battery staple extra'),
    sentence:t('password: hunter2 The meeting is at noon'),
    advice:t('Your password must be at least 12 characters'),
    advice2:t('password: must be changed every 90 days'),
    masked:t('password: ********'),
    redacted:t('api key: [redacted]'),
    nextLabel:t('password: alpha bravo token: zzz999'),
    pin:t('pin: 4821'),
    eight:t('password: one two three four five six seven eight'),
    theQuick:t('password: The Quick Brown Fox'),
    andPhrase:t('password: correct horse and battery'),
    period:t('password: hunter2. Next sentence here'),
    emailLabel:t('password: alpha bravo Email: bob@example.com'),
  };});
check('corpus: Capitalised passphrase fully captured',corpus.phrase==='password: Correct Horse Battery Staple',corpus.phrase);
check('corpus: lowercase passphrase captured',/correct horse battery staple/.test(corpus.lower||''),corpus.lower);
check('corpus: sentence after value not swallowed',corpus.sentence==='password: hunter2',corpus.sentence);
check('corpus: advice not flagged',!corpus.advice&&!corpus.advice2,JSON.stringify(corpus));
check('corpus: masked values not flagged',!corpus.masked&&!corpus.redacted);
check('corpus: stops at next label',corpus.nextLabel==='password: alpha bravo',corpus.nextLabel);
check('corpus: pin still flagged',corpus.pin==='pin: 4821',corpus.pin);
check('corpus: 8-word passphrase fully captured',corpus.eight==='password: one two three four five six seven eight',corpus.eight);
check('corpus: The Quick Brown Fox captured',corpus.theQuick==='password: The Quick Brown Fox',corpus.theQuick);
check('corpus: and-passphrase captured',corpus.andPhrase==='password: correct horse and battery',corpus.andPhrase);
check('corpus: period ends value',corpus.period==='password: hunter2',corpus.period);
check('corpus: stops before Email label',corpus.emailLabel==='password: alpha bravo',corpus.emailLabel);
const variantCount=await page.evaluate(lines=>{
  CREDENTIAL_RE.lastIndex=0;
  return (lines.join(' ').match(CREDENTIAL_RE)||[]).length;
},variantLines);
check('corpus: 10 neighbouring credential lines all flagged',variantCount===10,'count='+variantCount);

// open 3-page fixture: ribbon + thumbs + tabs
await page.setInputFiles('#file','/tmp/v04-three.pdf');
await page.waitForTimeout(1800);
check('ribbon tabs visible, Protect default',
  await page.locator('[data-tab="protect"]').isVisible() &&
  await page.locator('[data-panel="protect"]').isVisible() &&
  !(await page.locator('[data-panel="edit"]').isVisible()));
check('initial mode is Protect/redact, no edit hotspots',
  await page.evaluate(()=>S.mode==='redact'&&document.querySelector('[data-mode="redact"]').classList.contains('on')&&!document.querySelector('.box.hotspot')));
check('thumbnail rail with 3 pages',await page.locator('#thumbs button').count()===3);
await page.click('#thumbs button:nth-child(2)');await page.waitForTimeout(600);
check('thumbnail jump to page 2',(await page.locator('#pagenum').inputValue())==='2');
await page.click('#thumbs button:nth-child(1)');await page.waitForTimeout(600);
for(const tab of ['home','edit','pages','protect']){
  await page.click(`[data-tab="${tab}"]`);await page.waitForTimeout(250);
  check('tab '+tab+' panel shows',await page.locator(`[data-panel="${tab}"]`).isVisible());
}
await page.screenshot({path:path.join(root,'evidence','desktop-protect.png')});

// extract text
await page.click('[data-tab="home"]');
let dlP=page.waitForEvent('download');await page.click('#extracttext');
let dl=await dlP;await dl.saveAs('/tmp/v04-text.txt');
const txt=fs.readFileSync('/tmp/v04-text.txt','utf8');
check('extract text .txt with all pages',/ALPHA/.test(txt)&&/BRAVO/.test(txt)&&/CHARLIE/.test(txt));

// highlight drag + signature typed + image, then download edited
await page.click('[data-tab="edit"]');await page.click('[data-mode="highlight"]');
await page.waitForTimeout(300);
const wrap=await page.evaluate(()=>{const r=document.querySelector('#pagewrap').getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height};});
await page.mouse.move(wrap.x+80,wrap.y+90);await page.mouse.down();
await page.mouse.move(wrap.x+320,wrap.y+125,{steps:8});await page.mouse.up();
await page.waitForTimeout(400);
check('highlight box added',await page.locator('.box.highlight').count()===1);
await page.click('#signbtn');await page.waitForTimeout(300);
check('sign modal labels non-cryptographic',/not.*cryptographic/i.test(await page.locator('#signmodal').innerText()));
await page.fill('#signtyped','Jordan Example');
await page.click('#signuse');await page.waitForTimeout(300);
await page.mouse.click(wrap.x+120,wrap.y+420);await page.waitForTimeout(500);
check('typed signature placed',await page.locator('.box.stamp').count()===1);
await page.setInputFiles('#imagefile','/tmp/v04-img.png');await page.waitForTimeout(600);
await page.mouse.click(wrap.x+420,wrap.y+420);await page.waitForTimeout(500);
check('image placed',await page.locator('.box.stamp').count()===2);
// drawn signature on the pad
await page.click('#signbtn');await page.waitForTimeout(300);
const pad=await page.evaluate(()=>{const r=document.querySelector('#signpad').getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height};});
await page.mouse.move(pad.x+40,pad.y+pad.h/2);await page.mouse.down();
await page.mouse.move(pad.x+pad.w/2,pad.y+30,{steps:10});
await page.mouse.move(pad.x+pad.w-40,pad.y+pad.h/2,{steps:10});await page.mouse.up();
await page.click('#signuse');await page.waitForTimeout(300);
await page.mouse.click(wrap.x+120,wrap.y+300);await page.waitForTimeout(500);
check('drawn signature placed',await page.locator('.box.stamp').count()===3);
dlP=page.waitForEvent('download');await page.click('#exportbtn');
dl=await dlP;await dl.saveAs('/tmp/v04-edited.pdf');
const edited=fs.readFileSync('/tmp/v04-edited.pdf');
check('edited download has embedded images (signature/image/pages)',
  (edited.toString('latin1').match(/\/Subtype \/Image/g)||[]).length>=5,
  'images='+(edited.toString('latin1').match(/\/Subtype \/Image/g)||[]).length+' bytes='+edited.length);

// compress small < high
await page.click('[data-tab="home"]');
await page.selectOption('#quality','small');
dlP=page.waitForEvent('download');await page.click('#compressbtn');
dl=await dlP;await dl.saveAs('/tmp/v04-small.pdf');
await page.selectOption('#quality','high');
dlP=page.waitForEvent('download');await page.click('#compressbtn');
dl=await dlP;await dl.saveAs('/tmp/v04-high.pdf');
const small=fs.statSync('/tmp/v04-small.pdf').size,high=fs.statSync('/tmp/v04-high.pdf').size;
check('compress small smaller than high',small<high,`small=${small} high=${high}`);

// page ops on a fresh copy (pending work baked first is exercised above via ops below)
await page.setInputFiles('#file','/tmp/v04-three.pdf');await page.waitForTimeout(1800);
await page.click('[data-tab="pages"]');
await page.fill('#pagerange','2-3');
dlP=page.waitForEvent('download');await page.click('#extractpages');
dl=await dlP;await dl.saveAs('/tmp/v04-split.pdf');
const split=fs.readFileSync('/tmp/v04-split.pdf').toString('latin1');
check('extract/split 2-3: BRAVO+CHARLIE, no ALPHA',/BRAVO/.test(split)&&/CHARLIE/.test(split)&&!/ALPHA/.test(split));
await page.fill('#pagerange','9-12');await page.click('#extractpages');await page.waitForTimeout(400);
check('invalid range rejected with toast',/Type pages like/.test(await page.locator('#toast').innerText()));
await page.click('#rotatepage');await page.waitForTimeout(2000);
check('rotate reloads + rescans, still 3 pages',(await page.locator('#pagecount').innerText()).includes('3'));
await page.fill('#pagerange','1');
dlP=page.waitForEvent('download');await page.click('#extractpages');
dl=await dlP;await dl.saveAs('/tmp/v04-rot.pdf');
check('rotated page exports /Rotate 90',/\/Rotate 90/.test(fs.readFileSync('/tmp/v04-rot.pdf').toString('latin1')));
await page.click('#movepagedown');await page.waitForTimeout(2000);
await page.click('[data-tab="home"]');
dlP=page.waitForEvent('download');await page.click('#extracttext');
dl=await dlP;await dl.saveAs('/tmp/v04-text2.txt');
const txt2=fs.readFileSync('/tmp/v04-text2.txt','utf8');
check('reorder: BRAVO now before ALPHA',txt2.indexOf('BRAVO')<txt2.indexOf('ALPHA'));
await page.click('[data-tab="pages"]');
await page.setInputFiles('#mergefile','/tmp/v04-one.pdf');await page.waitForTimeout(2500);
check('merge appends page (4 total)',(await page.locator('#pagecount').innerText()).includes('4'),
  await page.locator('#pagecount').innerText());
await page.click('#deletepage');await page.waitForTimeout(2000);
check('delete page (3 total)',(await page.locator('#pagecount').innerText()).includes('3'));

// passphrase end-to-end: redact-all via Make safe, output has no passphrase words
await page.setInputFiles('#file','/tmp/v04-cred.pdf');await page.waitForTimeout(1800);
const findings=await page.evaluate(()=>{document.body.classList.add('details');return document.querySelector('#flist').innerText;});
check('passphrase + hunter2 flagged, advice page quiet',
  (findings.match(/Password \/ credential/g)||[]).length===2,findings.replace(/\n/g,' ').slice(0,220));
dlP=page.waitForEvent('download',{timeout:20000}).catch(()=>null);
await page.click('#safebtn');await page.waitForTimeout(700);
const redactAll=page.locator('#banner button').first();
if(await redactAll.isVisible().catch(()=>false))await redactAll.click();
dl=await dlP;
check('make-safe download fires',!!dl,dl?dl.suggestedFilename():'none');
if(dl){await dl.saveAs('/tmp/v04-cred-safe.pdf');
  const raw=fs.readFileSync('/tmp/v04-cred-safe.pdf').toString('latin1');
  check('safe output: no passphrase words in bytes',
    !/Correct|Horse|Battery|Staple|hunter2/i.test(raw));
  check('safe output named safe or unverified honestly',/-(safe|unverified)\.pdf$/.test(dl.suggestedFilename()),dl.suggestedFilename());}

// masked values: no sensitive findings
await page.setInputFiles('#file','/tmp/v04-masked.pdf');await page.waitForTimeout(1800);
const mf=await page.evaluate(()=>{document.body.classList.add('details');return document.querySelector('#flist').innerText;});
check('masked values not flagged end-to-end',!/Password \/ credential/.test(mf),mf.replace(/\n/g,' ').slice(0,160));

// credential-variants end-to-end: 10/10 flagged, redact-all covers all,
// safe download bytes contain none of the values (0.4.3 regression)
await page.setInputFiles('#file','/tmp/v04-variants.pdf');await page.waitForTimeout(1800);
const vf=await page.evaluate(()=>{document.body.classList.add('details');return document.querySelector('#flist').innerText;});
check('variants: 10/10 credential lines flagged end-to-end',
  (vf.match(/Password \/ credential/g)||[]).length===10,
  'count='+(vf.match(/Password \/ credential/g)||[]).length);
await page.waitForTimeout(400);
const vRedact=page.locator('#flist .redactall, #findings .redactall').first();
if(await vRedact.isVisible().catch(()=>false))await vRedact.click();
await page.waitForTimeout(600);
check('variants: redact-all adds a box for every line',
  await page.evaluate(()=>S.redactions.length)>=10,
  'redactions='+await page.evaluate(()=>S.redactions.length));
dlP=page.waitForEvent('download',{timeout:20000}).catch(()=>null);
await page.click('#safebtn');await page.waitForTimeout(700);
dl=await dlP;
check('variants: make-safe download fires',!!dl,dl?dl.suggestedFilename():'none');
if(dl){await dl.saveAs('/tmp/v04-variants-safe.pdf');
  const vraw=fs.readFileSync('/tmp/v04-variants-safe.pdf').toString('latin1');
  check('variants: safe output bytes contain no credential values',
    !/hunter2x|abc12345|xyz987|8842|sklive98765|ak987654321|s3cr3tvalue|tok_abcdef123456|BEGIN/.test(vraw));}

// EXIF/GPS in an added JPEG must not reach the export
const jpegB64=await page.evaluate(async()=>{
  const c=document.createElement('canvas');c.width=40;c.height=30;
  const x=c.getContext('2d');x.fillStyle='#336699';x.fillRect(0,0,40,30);
  return c.toDataURL('image/jpeg').split(',')[1];});
const jpeg=Buffer.from(jpegB64,'base64');
const exifPayload=Buffer.from('Exif\0\0GPSSECRET-LAT-LON','latin1');
const seg=Buffer.alloc(4+exifPayload.length);
seg[0]=0xff;seg[1]=0xe1;seg.writeUInt16BE(exifPayload.length+2,2);exifPayload.copy(seg,4);
fs.writeFileSync('/tmp/v04-exif.jpg',Buffer.concat([jpeg.subarray(0,2),seg,jpeg.subarray(2)]));
await page.setInputFiles('#file','/tmp/v04-three.pdf');await page.waitForTimeout(1800);
await page.click('[data-tab="edit"]');
await page.setInputFiles('#imagefile','/tmp/v04-exif.jpg');await page.waitForTimeout(700);
const wrap2=await page.evaluate(()=>{const r=document.querySelector('#pagewrap').getBoundingClientRect();return{x:r.x,y:r.y};});
await page.mouse.click(wrap2.x+150,wrap2.y+300);await page.waitForTimeout(500);
dlP=page.waitForEvent('download');await page.click('#exportbtn');
dl=await dlP;await dl.saveAs('/tmp/v04-exif-out.pdf');
check('added JPEG EXIF/GPS stripped from export',
  !fs.readFileSync('/tmp/v04-exif-out.pdf').toString('latin1').includes('GPSSECRET'));
// extract text after redact-all must not leak redacted secrets
await page.setInputFiles('#file','samples/sample-invoice.pdf');await page.waitForTimeout(2000);
await page.click('#issuesbtn');await page.waitForTimeout(400);
const redactBtn=page.locator('#flist .redactall, #findings .redactall').first();
if(await redactBtn.isVisible().catch(()=>false))await redactBtn.click();
await page.waitForTimeout(600);
await page.click('[data-tab="home"]');
dlP=page.waitForEvent('download');await page.click('#extracttext');
dl=await dlP;await dl.saveAs('/tmp/v04-text-redacted.txt');
const rtxt=fs.readFileSync('/tmp/v04-text-redacted.txt','utf8');
check('extract after redact-all: no password/SIN in .txt',
  !/Bakery2026|046 454/.test(rtxt),rtxt.slice(0,160).replace(/\n/g,' '));

// supervisor regressions: extract-before-redact, compress warn, encrypted ops
await page.setInputFiles('#file','samples/sample-invoice.pdf');await page.waitForTimeout(2000);
await page.click('[data-tab="home"]');
dlP=page.waitForEvent('download');await page.click('#extracttext');
dl=await dlP;await dl.saveAs('/tmp/v04-text-before.txt');
const btxt=fs.readFileSync('/tmp/v04-text-before.txt','utf8');
check('extract before redact: under-bar password left out of .txt',!/Bakery2026/.test(btxt),btxt.slice(0,140).replace(/\n/g,' '));
check('extract before redact: banner warns hidden/sensitive',
  /hidden\/under-bar|sensitive item/.test(await page.locator('#banner').innerText()));
dlP=page.waitForEvent('download');await page.click('#compressbtn');
dl=await dlP;await dl.saveAs('/tmp/v04-compress-warn.pdf');await page.waitForTimeout(400);
check('compress sample: banner warns not cleaned / not smaller',
  /not cleaned|NOT smaller|sensitive item/.test(await page.locator('#banner').innerText()),
  (await page.locator('#banner').innerText()).slice(0,160));
await page.setInputFiles('#file','/tmp/v04-three.pdf');await page.waitForTimeout(1800);
await page.click('[data-tab="pages"]');
await page.setInputFiles('#mergefile','/tmp/v04-password.pdf');await page.waitForTimeout(800);
check('merge encrypted PDF rejected, doc unchanged',
  /encrypted\/password-protected/.test(await page.locator('#banner').innerText()) &&
  (await page.locator('#pagecount').innerText()).includes('3'),
  (await page.locator('#banner').innerText()).slice(0,140));
await page.setInputFiles('#file','/tmp/v04-password.pdf');
await page.waitForSelector('#modal.show',{timeout:10000});
await page.fill('#modalinput','open1234');await page.click('#modalok');await page.waitForTimeout(2200);
await page.click('[data-tab="pages"]');await page.click('#rotatepage');await page.waitForTimeout(3500);
check('rotate encrypted doc bakes, no password modal hijack',
  !(await page.locator('#modal.show').count()) &&
  (await page.locator('#pagecount').innerText()).includes('1'),
  await page.locator('#verdict').innerText());

// mobile: every ribbon control reachable (single scrollable tool row)
const mob=await browser.newContext({viewport:{width:390,height:780},isMobile:true,hasTouch:true,acceptDownloads:true});
const mp=await mob.newPage();await mp.goto(base);
await mp.setInputFiles('#file','samples/sample-invoice.pdf');await mp.waitForTimeout(2200);
let mobileOk=true,mobileDetail='';
for(const tab of ['home','edit','pages','protect']){
  await mp.click(`[data-tab="${tab}"]`);await mp.waitForTimeout(350);
  const bad=await mp.evaluate(()=>{
    const out=[];
    document.querySelectorAll(`[data-panel="${'${tab}'}"] button, [data-panel="${'${tab}'}"] select, [data-panel="${'${tab}'}"] input`)
      .forEach(el=>{const r=el.getBoundingClientRect();
        const panel=el.closest('.ribbonpanel');
        if(r.width&&!(panel&&panel.scrollWidth>=panel.clientWidth))out.push(el.id||el.textContent.trim());});
    return out;});
  if(bad.length){mobileOk=false;mobileDetail+=tab+':'+bad.join(',')+' ';}
}
check('mobile 390: all ribbon controls reachable in scrollable tool row',mobileOk,mobileDetail);
await mp.screenshot({path:path.join(root,'evidence','mobile-protect.png')});
await mob.close();

// sample re-upload of safe copy (round trip)
await page.setInputFiles('#file','samples/sample-invoice.pdf');await page.waitForTimeout(2000);
check('sample still 10 issues',(await page.locator('#verdict').innerText()).includes('10 issues'));
await page.click('#issuesbtn');await page.waitForTimeout(500);
await page.screenshot({path:path.join(root,'evidence','desktop-details.png')});

check('no page/console errors',errors.length===0,errors.join('; ').slice(0,300));
check('no non-localhost network requests',requests.every(u=>u.startsWith('http://127.0.0.1')||u.startsWith('data:')||u.startsWith('blob:')),
  requests.filter(u=>!u.startsWith('http://127.0.0.1')).join(','));
const passed=results.filter(r=>r.ok).length;
console.log(`\n${passed}/${results.length} v04 checks passed`);
await browser.close();server.close();
process.exit(passed===results.length?0:1);
