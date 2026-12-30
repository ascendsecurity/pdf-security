'use strict';
/* ---------- ribbon tabs ---------- */
document.querySelectorAll('[data-tab]').forEach(b=>{
  b.onclick=()=>{
    document.querySelectorAll('[data-tab]').forEach(o=>{
      o.classList.toggle('on',o===b);
      o.setAttribute('aria-selected',o===b?'true':'false');});
    document.querySelectorAll('[data-panel]').forEach(p=>{p.hidden=p.dataset.panel!==b.dataset.tab;});
    /* sensible default tool per tab; Protect keeps redact/erase/scroll choice.
       Home/Pages never trap touch scrolling in a drawing tool. On touch
       devices Protect lands in Scroll so a swipe on the PDF moves the page;
       Redact/Erase arm drawing only when tapped. Desktop keeps Redact. */
    if(b.dataset.tab==='edit'&&!['edit','add','highlight','sign','image'].includes(S.mode))setMode('edit');
    if(b.dataset.tab==='home'||b.dataset.tab==='pages')setMode('scroll',true);
    if(b.dataset.tab==='protect'&&!['redact','erase','scroll'].includes(S.mode))
      setMode(matchMedia('(pointer:coarse)').matches?'scroll':'redact',true);
  };
});
$('homeopen').onclick=()=>{if(!S.busy)$('file').click();};
$('homedownload').onclick=()=>$('exportbtn').click();
$('protectsafe').onclick=()=>makeSafe(false);
$('quality').onchange=e=>{S.quality=e.target.value;
  toast({high:'High quality output',balanced:'Balanced — smaller file, slightly softer pages',
         small:'Small file — pages will look soft; check text is still readable'}[S.quality]);};

/* ---------- page operations ----------
   Page ops rebuild the working document with pdf-lib (copyPages keeps
   the real page content), then reload + re-scan it, so findings always
   describe the document on screen. Pending edits/redactions/etc. are
   baked in first via the normal export build — never silently dropped.
   Any failure leaves the current document untouched and says so. */
function hasPendingWork(){
  return S.redactions.length||S.edits.length||S.added.length||
         S.removedBars.length||S.highlights.length||S.stamps.length;
}
async function workingBytes(){
  /* Encrypted source: pdf-lib cannot decrypt, so page ops on the raw
     bytes would silently produce blank/garbled pages. Bake the
     decrypted rendering first (text layer lost, caller says so). */
  if(hasPendingWork()||S.raw.encrypt){
    const{bytes}=await buildOutput(null,'high'); /* baking never uses compress quality */
    return{bytes,baked:true,encrypted:!!S.raw.encrypt};
  }
  return{bytes:S.bytes,baked:false,encrypted:false};
}
function bytesLookEncrypted(buf){
  const s=new TextDecoder('latin1').decode(buf);
  return /\/Encrypt\b/.test(s);
}
async function pageOp(label,fn,opts){
  if(!S.doc||S.busy)return;
  opts=opts||{};
  S.busy=true;setBusyUI(true);
  try{
    const{bytes,baked,encrypted}=await workingBytes();
    const src=await PDFLib.PDFDocument.load(bytes.slice(),{ignoreEncryption:true,updateMetadata:false});
    const result=await fn(src);
    if(result&&result.download){ /* extract/split: download only, keep working doc */
      download(result.download.bytes,result.download.name);
      banner(label+' downloaded — these pages are NOT cleaned: '+(encrypted?'the source was encrypted, so pages are rebuilt images (text layer lost) and visible sensitive items remain. ':'they keep their original text, hidden content, and sensitive items. ')+'Use Make safe to send for a cleaned copy.','warn');
      return;
    }
    const out=await src.save({useObjectStreams:false});
    S.busy=false;setBusyUI(false);
    const ok=await loadBytes(out,S.fileName,'');
    if(!ok){banner(label+' produced a file that did not reopen cleanly — check the document before sending anything.','bad');return;}
    if(opts.page)await showPage(clamp(opts.page,1,S.numPages),true);
    toast(label+(encrypted?' — source was encrypted, so the working copy is now rebuilt page images (text layer lost; undo cleared)':baked?' — edits baked in (working copy is now page images; undo cleared)':'')+'. Re-scanned.');
  }catch(e){
    if(window.console)console.error('Page op failed:',e&&e.message);
    banner(label+' failed — document unchanged. '+
      'Password-protected or damaged files may not allow page changes.','bad');
  }finally{S.busy=false;setBusyUI(false);}
}
function parseRange(str,n){
  const pages=new Set();
  const parts=String(str||'').split(',').map(s=>s.trim()).filter(Boolean);
  if(!parts.length)return null;
  for(const part of parts){
    const m=part.match(/^(\d+)\s*-\s*(\d+)$/)||part.match(/^(\d+)$/);
    if(!m)return null;
    let a=+m[1],b=m[2]?+m[2]:a;
    if(a<1||b<1||a>n||b>n)return null;
    if(a>b)[a,b]=[b,a];
    for(let i=a;i<=b;i++)pages.add(i);
  }
  return[...pages].sort((x,y)=>x-y);
}
$('rotatepage').onclick=()=>pageOp('Page rotated',async src=>{
  const page=src.getPage(S.page-1);
  const cur=((page.getRotation().angle%360)+360)%360;
  page.setRotation(PDFLib.degrees((cur+90)%360));
},{page:S.page});
$('deletepage').onclick=()=>{
  if(S.numPages<=1){toast('This PDF has one page — nothing to delete');return;}
  if(!window.confirm('Delete page '+S.page+'? This cannot be undone after the document reloads.'))return;
  pageOp('Page deleted',async src=>{src.removePage(S.page-1);},{page:S.page});
};
function movePage(dir){
  const from=S.page-1,to=from+dir;
  if(to<0||to>=S.numPages){toast(dir<0?'Already the first page':'Already the last page');return;}
  pageOp('Page moved',async src=>{
    const[copied]=await src.copyPages(src,[from]);
    src.removePage(from);
    src.insertPage(to,copied);
  },{page:to+1});
}
$('movepageup').onclick=()=>movePage(-1);
$('movepagedown').onclick=()=>movePage(1);
$('extractpages').onclick=()=>{
  const pages=parseRange($('pagerange').value,S.numPages);
  if(!pages){toast('Type pages like 1-3,5 (this PDF has '+S.numPages+' page'+(S.numPages>1?'s':'')+')');
    $('pagerange').focus();return;}
  pageOp('Extract / split',async src=>{
    const out=await PDFLib.PDFDocument.create();
    const copied=await out.copyPages(src,pages.map(p=>p-1));
    copied.forEach(p=>out.addPage(p));
    out.setTitle('');out.setAuthor('');out.setCreator('');out.setProducer('');
    out.setCreationDate(new Date(0));out.setModificationDate(new Date(0));
    return{download:{bytes:await out.save({useObjectStreams:false}),
      name:baseName()+'-pages-'+pages.join('-')+'.pdf',pages:pages.length}};
  });
};
$('mergebtn').onclick=()=>{if(S.doc&&!S.busy)$('mergefile').click();};
$('mergefile').onchange=async e=>{
  const f=e.target.files[0];e.target.value='';
  if(!f||!S.doc)return;
  if(f.size===0||f.size>MAX_BYTES){banner('That file is '+(f.size?'too large':'empty')+' — merge cancelled, document unchanged.','bad');return;}
  let buf;
  try{buf=new Uint8Array(await f.arrayBuffer());}
  catch(err){banner('Could not read that file — merge cancelled.','bad');return;}
  let isPdf=false;
  for(let i=0;i<Math.min(buf.length-4,1024);i++){
    if(buf[i]===0x25&&buf[i+1]===0x50&&buf[i+2]===0x44&&buf[i+3]===0x46&&buf[i+4]===0x2d){isPdf=true;break;}
  }
  if(!isPdf){banner('That is not a PDF file — merge cancelled, document unchanged.','bad');return;}
  if(bytesLookEncrypted(buf)){banner('That PDF is encrypted/password-protected — merging it would produce blank pages, so it was not merged. Open it on its own, make a safe copy, then merge that. Document unchanged.','bad');return;}
  if(S.bytes.length+buf.length>MAX_BYTES){banner('Merged file would exceed the size limit — merge cancelled, document unchanged.','bad');return;}
  pageOp('Merged '+f.name,async src=>{
    const other=await PDFLib.PDFDocument.load(buf.slice(),{ignoreEncryption:true,updateMetadata:false});
    if(src.getPageCount()+other.getPageCount()>MAX_PAGES)
      throw new Error('too many pages after merge');
    const copied=await src.copyPages(other,other.getPageIndices());
    copied.forEach(p=>src.addPage(p));
  },{page:S.page});
};

/* ---------- extract text / compress ---------- */
$('extracttext').onclick=()=>{
  if(!S.doc)return;
  /* Live-text model: redactions/erases removed, edits/added included —
     the .txt matches the document on screen, never the pre-redaction
     original. Revealed-under-bar text IS included (it is visible). */
  const allRuns=liveTextRuns();
  /* Hidden text must not ride into the .txt silently: drop invisible,
     off-page, and under-an-unremoved-bar runs, and say how many. */
  let hiddenDropped=0;
  const runs=allRuns.filter(r=>{
    if(r.source==='revealed'||!r.ref||r.source!=='original')return true;
    const pg=S.pages[r.page-1];if(!pg)return true;
    const vb=pg.view||[0,0,pg.w,pg.h];
    const off=r.x+r.w<vb[0]||r.y+r.h<vb[1]||r.x>vb[2]||r.y>vb[3];
    const underBar=(pg.bars||[]).some(b=>overlap(b,r.ref)>4); /* any bar overlap: drop whole run, partial cover still leaks */
    if(r.ref.invisible||off||underBar){hiddenDropped++;return false;}
    return true;
  });
  const lines=[];
  S.pages.forEach((pg,i)=>{
    lines.push('--- Page '+(i+1)+' ---');
    if(pg.noText&&!runs.some(r=>r.page===i+1))
      lines.push('[scanned/image page — no text layer; not OCR-checked]');
    else{
      const pageRuns=runs.filter(r=>r.page===i+1)
        .sort((a,b)=>(b.baseline-a.baseline)||(a.x-b.x));
      const parts=[];
      pageRuns.forEach(r=>uncoveredSegments(r).forEach(seg=>{
        if(seg.text.trim())parts.push(seg.text);}));
      lines.push(parts.join(' '));
    }
    lines.push('');
  });
  const url=URL.createObjectURL(new Blob([lines.join('\n')],{type:'text/plain'}));
  const a=document.createElement('a');a.href=url;a.download=baseName()+'-text.txt';
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),4000);
  const sensLeft=S.findings.filter(f=>f.kind==='sensitive'&&!isCovered(f)).length;
  if(hiddenDropped||sensLeft)
    banner('Text extracted — '+(hiddenDropped?hiddenDropped+' hidden/under-bar text run'+(hiddenDropped>1?'s were':' was')+' left out. ':'')+
      (sensLeft?sensLeft+' sensitive item'+(sensLeft>1?'s are':' is')+' still in the .txt. ':'')+
      'Check it before sharing.','warn');
  else toast('Text extracted from the current document (redactions removed) — still check it before sharing');
};
$('compressbtn').onclick=async()=>{
  if(!S.doc||S.busy)return;
  S.busy=true;setBusyUI(true);
  const btn=$('compressbtn');btn.textContent='Building…';
  try{
    const{bytes}=await buildOutput((p,n)=>{btn.textContent='Building page '+p+' of '+n+'…';});
    download(bytes,baseName()+'-compressed.pdf');
    const sens=S.findings.filter(f=>f.kind==='sensitive'&&!isCovered(f)).length;
    const bigger=bytes.length>=S.bytes.length;
    if(sens||bigger)
      banner('Compressed copy downloaded ('+fmtBytes(bytes.length)+' vs original '+fmtBytes(S.bytes.length)+'). '+
        (bigger?'It is NOT smaller than the original — rebuilt page images can grow a small file. ':'')+
        (sens?sens+' sensitive item'+(sens>1?'s are':' is')+' still visible — this copy is not cleaned; use Make safe to send. ':'')+
        'Original text is not selectable; eyeball readability.','warn');
    else toast('Compressed copy downloaded ('+fmtBytes(bytes.length)+' vs original '+fmtBytes(S.bytes.length)+
      '). Rebuilt page images — original text is not selectable; eyeball readability.');
  }catch(e){banner('Could not build the compressed copy.','bad');}
  finally{S.busy=false;setBusyUI(false);btn.textContent='Download compressed';}
};

/* ---------- signature + image placement ---------- */
const signPad=$('signpad'),signCtx=signPad.getContext('2d');
let signDrawing=false,signHasInk=false,signLast=null;
function signReset(){
  signCtx.clearRect(0,0,signPad.width,signPad.height);
  signCtx.strokeStyle='#111';signCtx.lineWidth=4;signCtx.lineCap='round';signCtx.lineJoin='round';
  signHasInk=false;
}
function signPoint(e){
  const r=signPad.getBoundingClientRect();
  return{x:(e.clientX-r.left)*signPad.width/r.width,
         y:(e.clientY-r.top)*signPad.height/r.height};
}
signPad.addEventListener('pointerdown',e=>{
  signDrawing=true;signLast=signPoint(e);signHasInk=true;
  signCtx.beginPath();signCtx.arc(signLast.x,signLast.y,2,0,7);signCtx.fillStyle='#111';signCtx.fill();
  try{signPad.setPointerCapture(e.pointerId);}catch(err){}
  e.preventDefault();
});
signPad.addEventListener('pointermove',e=>{
  if(!signDrawing)return;
  const p=signPoint(e);
  signCtx.beginPath();signCtx.moveTo(signLast.x,signLast.y);signCtx.lineTo(p.x,p.y);signCtx.stroke();
  signLast=p;signHasInk=true;
});
['pointerup','pointercancel'].forEach(ev=>signPad.addEventListener(ev,()=>{signDrawing=false;}));
$('signbtn').onclick=()=>{
  if(!S.doc)return;
  signReset();$('signtyped').value='';
  $('signmodal').classList.add('show');
};
$('signclear').onclick=()=>{signReset();$('signtyped').value='';};
$('signcancel').onclick=()=>$('signmodal').classList.remove('show');
$('signuse').onclick=()=>{
  const typed=$('signtyped').value.trim();
  let png,w,h;
  if(signHasInk){
    png=signPad.toDataURL('image/png');w=signPad.width;h=signPad.height;
  }else if(typed){
    const c=document.createElement('canvas');c.width=640;c.height=200;
    const x=c.getContext('2d');
    x.fillStyle='#111';x.textAlign='center';x.textBaseline='middle';
    x.font='italic 72px "Segoe Script","Brush Script MT",cursive';
    x.fillText(typed.slice(0,60),320,100,600);
    png=c.toDataURL('image/png');w=c.width;h=c.height;
  }else{toast('Draw your signature or type your name first');return;}
  S.pendingStamp={kind:'signature',png,w,h};
  $('signmodal').classList.remove('show');
  /* switch to Edit tab so the placement state is visible, then arm tap */
  document.querySelector('[data-tab="edit"]').click();
  setMode('sign');
  toast('Tap the page where your signature goes');
};
$('addimage').onclick=()=>{if(S.doc&&!S.busy)$('imagefile').click();};
$('imagefile').onchange=e=>{
  const f=e.target.files[0];e.target.value='';
  if(!f||!S.doc)return;
  if(!/^image\/(png|jpeg)$/.test(f.type)){banner('Pick a PNG or JPEG image.','bad');return;}
  if(f.size>15*1024*1024){banner('That image is too large (limit 15 MB).','bad');return;}
  const reader=new FileReader();
  reader.onload=()=>{
    const im=new Image();
    im.onload=()=>{
      /* Re-encode through canvas: original JPEG EXIF/GPS metadata must
         never ride into an export (including a "safe" copy). */
      const maxSide=1600,scale=Math.min(1,maxSide/Math.max(im.naturalWidth||1,im.naturalHeight||1));
      const c=document.createElement('canvas');
      c.width=Math.max(1,Math.round((im.naturalWidth||240)*scale));
      c.height=Math.max(1,Math.round((im.naturalHeight||160)*scale));
      c.getContext('2d').drawImage(im,0,0,c.width,c.height);
      S.pendingStamp={kind:'image',png:c.toDataURL('image/png'),w:c.width,h:c.height};
      document.querySelector('[data-tab="edit"]').click();
      setMode('image');
      toast('Tap the page where the image goes');
    };
    im.onerror=()=>banner('That image could not be read.','bad');
    im.src=String(reader.result);
  };
  reader.onerror=()=>banner('That image could not be read.','bad');
  reader.readAsDataURL(f);
};
