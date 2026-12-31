
'use strict';
/* ---------- scan ---------- */
/* Credential assignments only — not advice. The value capture takes
   up to twelve words (Capitalised passphrase words included) so
   "password: Correct Horse Battery Staple" redacts the whole value,
   stopping at punctuation, the next label, or ordinary sentence words
   ("password: hunter2 The meeting…" keeps "The meeting"). Masked
   values (********, [redacted]) and advice are not flagged. */
const CREDENTIAL_RE=/\b(?:password|passwd|pwd|passcode|pin|api[\s_-]?key|private[\s_-]?key|secret|token)\s*[:=]\s*["']?(?!(?:must|should|never|required|expires?|reset|change|changed|updated|at\s+least|minimum|do\s+not|is|was|none|hidden|redacted|n\/a)\b|\[redacted\]|[*•·xX]{3,})[^\s,;.]+(?:\.[^\s,;.]+)*(?: (?!\S+[:=])(?!(?:password|passwd|pwd|passcode|pin|secret|token)\s*[:=])(?!(?:api|private)[\s_-]?key\s*[:=])(?!(?:the|this|that|please|note|expires?|valid|until|before|after)\b)[^\s,;.]+(?:\.[^\s,;.]+)*){0,11}/gi;
function luhnOk(str){const d=str.replace(/\D/g,'');if(d.length<9)return false;let t=0;
  for(let i=0;i<d.length;i++){let x=+d[d.length-1-i];if(i%2===1){x*=2;if(x>9)x-=9;}t+=x;}
  return t%10===0;}
const SENSITIVE=[
  {label:'Password / credential',re:CREDENTIAL_RE,mask:true},
  {label:'Private key',re:/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g,mask:true},
  {label:'AWS access key',re:/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,mask:true},
  {label:'Bearer token',re:/\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/g,mask:true},
  {label:'JWT token',re:/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,mask:true},
  /* bounded quantifiers: the unbounded form is quadratic on long
     word-char runs with no @ (measured 63 s on 250k chars) */
  {label:'Email address',re:/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){0,4}\.[A-Za-z]{2,24}\b/g,needs:'@'},
  {label:'Card-like number',re:/\b\d{4}[ .-]\d{4}[ .-]\d{4}[ .-]\d{4}(?:[ .-]\d{1,3})?\b|\b\d{13,19}\b/g,check:luhnOk,maskTail:true},
  {label:'SIN-like number',re:/\b\d{3}[ .-]\d{3}[ .-]\d{3}\b/g,check:luhnOk,maskTail:true},
  /* Spaced-out digits ("4 1 1 1 …"): only flagged when the checksum /
     shape check passes (onlyIfCheck), and never as a sub-sequence of a
     longer spaced run (noDigitAdjacency guard in the scan loop), so
     counting rows and tables stay quiet. */
  {label:'Card-like number (spaced digits)',re:/(?:\d ){12,18}\d/g,check:luhnOk,onlyIfCheck:true,noDigitAdjacency:true,maskTail:true},
  {label:'Phone number (spaced digits)',re:/(?:\d ){9,10}\d/g,onlyIfCheck:true,noDigitAdjacency:true,maskTail:true,
   check:t=>{const d=t.replace(/\D/g,'');return d.length===10?/[2-9]/.test(d[0]):(d.length===11&&d[0]==='1'&&/[2-9]/.test(d[1]));}},
  {label:'SIN-like number (spaced digits)',re:/(?:\d ){8}\d/g,check:luhnOk,onlyIfCheck:true,noDigitAdjacency:true,maskTail:true},
  {label:'SSN-like number',re:/\b\d{3}-\d{2}-\d{4}\b/g,maskTail:true},
  {label:'Phone number',re:/(?:\+?1[ .-]?)?(?:\(\d{3}\)\s?|\d{3}[ .-])\d{3}[ .-]\d{4}\b/g,maskTail:true},
  {label:'Postal code',re:/\b[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTVXYZ][ -]?\d[ABCEGHJ-NPRSTVXYZ]\d\b/gi}
];
/* ---------- unified live-text model ----------
   ONE view of the document's current text, used by search-and-redact,
   erase, the sensitive-pattern scan, findings, the preview, and export:
   original items (minus any superseded by an edit, so replaced wording
   is gone), edited text, added text, and text revealed from under
   removed black bars (those are original items, labelled 'revealed').
   A match already covered by a redaction/erasure is not live, so
   searching again after redacting finds nothing, and a sensitive item
   stops being flagged once covered. */
function measureW(text,font,size,bold,italic){
  if(!text)return 0;
  try{
    const c=measureW._c||(measureW._c=document.createElement('canvas').getContext('2d'));
    c.font=fontCss(font,size,bold,italic);
    return c.measureText(text).width;
  }catch(e){return text.length*size*0.55;}
}
function editRun(e){
  return{source:'edit',page:e.page,str:e.newText,x:e.x,y:e.y,
    w:measureW(e.newText,e.font,e.size,e.bold,e.italic),h:e.h,
    baseline:e.baseline,size:e.size,font:e.font,bold:e.bold,italic:e.italic,ref:e,
    ox:e.x,oy:e.baseline,dx:1,dy:0,ux:0,uy:1,advance:measureW(e.newText,e.font,e.size,e.bold,e.italic)};
}
function addedRun(a){
  const w=measureW(a.text,a.font,a.size,a.bold,a.italic);
  return{source:'added',page:a.page,str:a.text,x:a.x,y:a.baseline-a.size*0.24,
    w,h:a.size*1.24,
    baseline:a.baseline,size:a.size,font:a.font,bold:a.bold,italic:a.italic,ref:a,
    ox:a.x,oy:a.baseline,dx:1,dy:0,ux:0,uy:1,advance:w};
}
function itemRun(it,page){
  return{source:'original',page:page||it.page,str:it.str,x:it.x,y:it.y,w:it.w,h:it.h,
    baseline:it.baseline,size:it.size,font:it.font,bold:it.bold,italic:it.italic,ref:it,
    ox:it.ox,oy:it.oy,dx:it.dx,dy:it.dy,ux:it.ux,uy:it.uy,advance:it.advance};
}
function liveTextRuns(){
  const runs=[];
  S.pages.forEach((pg,pi)=>{
    const page=pi+1;
    pg.items.forEach(it=>{
      if(!it.str.trim())return;
      /* replaced by an edit: the old wording no longer exists */
      if(S.edits.some(e=>e.page===page&&covers(e,it,0.6)))return;
      const run=itemRun(it,page);
      if(S.removedBars.some(b=>b.page===page&&overlap(b,it)>0.35*it.w*it.h))run.source='revealed';
      runs.push(run);
    });
  });
  S.edits.forEach(e=>{if(e.newText&&e.newText.trim())runs.push(editRun(e));});
  S.added.forEach(a=>{if(a.text&&a.text.trim())runs.push(addedRun(a));});
  return runs;
}
/* Box of a substring, positioned along the run's advance direction
   (horizontal, vertical, or rotated text) by measured glyph widths
   scaled to the run's real advance. Returns the axis-aligned box
   covering that segment — what a redaction must cover. */
function runSubstringBox(run,start,len){
  const total=measureW(run.str,run.font,run.size,run.bold,run.italic);
  const adv=run.advance||run.w||total;
  let a0,a1;
  if(total>0){
    a0=adv*(measureW(run.str.slice(0,start),run.font,run.size,run.bold,run.italic)/total);
    a1=adv*(measureW(run.str.slice(0,start+len),run.font,run.size,run.bold,run.italic)/total);
  }else{
    const n=run.str.length||1;a0=adv*(start/n);a1=adv*((start+len)/n);
  }
  const dx=run.dx===undefined?1:run.dx,dy=run.dy||0,ux=run.ux||0,uy=run.uy===undefined?1:run.uy;
  const ox=run.ox===undefined?run.x:run.ox,oy=run.oy===undefined?run.baseline:run.oy;
  const size=run.size||run.h||10,pts=[];
  [a0,a1].forEach(a=>[-0.24,1].forEach(t=>
    pts.push([ox+dx*a+ux*size*t,oy+dy*a+uy*size*t])));
  const xs=pts.map(q=>q[0]),ys=pts.map(q=>q[1]);
  return{page:run.page,x:Math.min.apply(null,xs),y:Math.min.apply(null,ys),
         w:Math.max(Math.max.apply(null,xs)-Math.min.apply(null,xs),4),
         h:Math.max(Math.max.apply(null,ys)-Math.min.apply(null,ys),4)};
}
function matchCovered(box,run){
  /* near-total coverage required: 56% covered still leaves glyphs
     readable in the raster, so it must keep flagging */
  return S.redactions.some(r=>r.page===box.page&&covers(r,box,0.95)
    &&!(r.coverFor&&run&&run.ref&&run.ref.coverId===r.coverFor));
}
/* Joined page text: real PDFs split values across runs/lines/cells,
   so patterns and search also run over each page's runs joined two
   ways (space-joined and directly concatenated), with an index map
   back to per-run boxes. Matches already found per-run are deduped
   by their box. */
function buildJoined(pageRuns,sep,page){
      let text='';const segs=[];let prev=null;
      pageRuns.forEach(run=>{
        if(text){
          if(sep)text+=sep;
          else{
            /* direct concatenation only where a value plausibly
               splits across runs: prev ends mid-token (@ . - digit)
               and next continues it. Otherwise keep a space so
               neighbouring words don't fuse into false matches. */
            const last=prev.str.slice(-1),first=run.str.charAt(0);
            const sameLine=prev.page===run.page&&Math.abs(prev.baseline-run.baseline)<=3;
            const gap=run.x-(prev.x+prev.w);
            const split=(/[@.\-]/.test(last)&&/[A-Za-z0-9]/.test(first))
              ||(/[0-9]/.test(last)&&/[0-9]/.test(first))
              ||(sameLine&&gap>=0&&gap<prev.size*0.6&&/[A-Za-z0-9]/.test(last)&&/[A-Za-z0-9@]/.test(first));
            if(!split)text+=' ';
          }
        }
        segs.push({run,start:text.length,end:text.length+run.str.length});
        text+=run.str;prev=run;
      });
      return{page,text,segs};
}
function sortedRuns(runs,page){
  return runs.filter(r=>r.page===page).slice().sort((a,b)=>
    (Math.abs(b.baseline-a.baseline)>3?b.baseline-a.baseline:a.x-b.x));
}
function joinedPages(runs){
  const out=[],pages=[...new Set(runs.map(r=>r.page))];
  pages.forEach(pg=>[' ',''].forEach(sep=>
    out.push(buildJoined(sortedRuns(runs,pg),sep,pg))));
  return out;
}
/* Page-boundary joins for the sensitive scan only: a value split
   across a page break (card half at the foot of p.1, rest at the top
   of p.2) is still one value. Only the last/first few runs of each
   adjacent pair are joined, both ways; matches wholly inside one
   page dedupe against the per-page findings, and each box keeps its
   own page so redaction lands on both pages. Search-and-redact stays
   per-page (a search term split across pages is not matched). */
function joinedBoundaries(runs){
  const out=[],pages=[...new Set(runs.map(r=>r.page))].sort((a,b)=>a-b);
  for(let i=0;i+1<pages.length;i++){
    if(pages[i+1]!==pages[i]+1)continue;
    const tail=sortedRuns(runs,pages[i]).slice(-4);
    const head=sortedRuns(runs,pages[i+1]).slice(0,4);
    if(!tail.length||!head.length)continue;
    [' ',''].forEach(sep=>out.push(buildJoined(tail.concat(head),sep,pages[i])));
  }
  return out;
}
function boxesForSpan(joined,start,end){
  const boxes=[];
  joined.segs.forEach(seg=>{
    const a=Math.max(start,seg.start),b=Math.min(end,seg.end);
    if(b>a)boxes.push({run:seg.run,box:runSubstringBox(seg.run,a-seg.start,b-a)});
  });
  return boxes;
}
/* Case-insensitive substring search over the live text — per run and
   across run boundaries. Partial words match. */
function findTextMatches(q){
  const needle=String(q).toLowerCase(),out=[],seen=new Set();
  if(!needle)return out;
  const runs=liveTextRuns();
  const push=(boxes)=>{
    if(!boxes.length)return;
    if(boxes.every(b=>matchCovered(b.box,b.run)))return;
    const key=boxes[0].box.page+':'+Math.round(boxes[0].box.x)+','+Math.round(boxes[0].box.y);
    if(seen.has(key))return;seen.add(key);
    out.push({run:boxes[0].run,box:boxes[0].box,boxes:boxes.map(b=>b.box)});
  };
  runs.forEach(run=>{
    const hay=run.str.toLowerCase();let idx=0;
    while((idx=hay.indexOf(needle,idx))>=0){
      push([{run,box:runSubstringBox(run,idx,q.length)}]);
      idx+=Math.max(needle.length,1);
      if(out.length>=5000)return;
    }
  });
  joinedPages(runs).forEach(joined=>{
    const hay=joined.text.toLowerCase();let idx=0;
    while((idx=hay.indexOf(needle,idx))>=0){
      push(boxesForSpan(joined,idx,idx+needle.length));
      idx+=Math.max(needle.length,1);
      if(out.length>=5000)return;
    }
  });
  return out;
}
/* The parts of a redrawn run (edited/added/revealed) that no redaction
   or erasure covers, each with its real x so following text does not
   shift. Preview and export draw only these segments, so a word
   redacted inside edited/added text is absent from both — never just
   covered by a box with the text still drawn underneath. A character
   intersecting a redaction at all is dropped, not just centre-covered. */
function uncoveredSegments(run,redactions){
  const reds=(redactions||S.redactions).filter(r=>r.page===run.page
    &&!(r.coverFor&&run.ref&&run.ref.coverId===r.coverFor));
  if(!reds.length)return[{text:run.str,x:run.x,start:0,along:0}];
  const total=measureW(run.str,run.font,run.size,run.bold,run.italic)||1;
  const scaleX=(run.w||total)/total,scaleA=((run.advance||run.w)||total)/total,segs=[];
  let cur='',curX=run.x,curStart=0,curAlong=0,pre='';
  for(let i=0;i<run.str.length;i++){
    const ch=run.str[i];
    const preM=measureW(pre,run.font,run.size,run.bold,run.italic);
    const chM=measureW(ch,run.font,run.size,run.bold,run.italic);
    const cx0=run.x+preM*scaleX,cx1=run.x+(preM+chM)*scaleX;
    const covered=reds.some(r=>cx1>r.x&&cx0<r.x+r.w&&
      Math.min(r.y+r.h,run.y+run.h)-Math.max(r.y,run.y)>0.3*run.h);
    if(covered){if(cur){segs.push({text:cur,x:curX,start:curStart,along:curAlong});cur='';}}
    else{if(!cur){curX=cx0;curStart=i;curAlong=preM*scaleA;}cur+=ch;}
    pre+=ch;
  }
  if(cur)segs.push({text:cur,x:curX,start:curStart,along:curAlong});
  return segs;
}
/* Sensitive patterns over the live text, recomputed after every change:
   typing an email into an edit gets flagged; redacting or editing one
   away clears the flag. Runs per-run and over joined page text so a
   value split across runs/lines is still caught. */
function maskSensitive(pat,text){
  if(pat.mask)return text.split(/[:=]/)[0]+(text.includes(':')||text.includes('=')?': ••••':' ••••');
  if(pat.maskTail){const d=text.replace(/\D/g,'');return '•••• '+d.slice(-4);}
  return text;
}
function liveSensitiveFindings(){
  const F=[],seen=new Set(),note={edit:' — in edited text',added:' — in added text',
    revealed:' — under a removed black bar',original:''};
  const runs=liveTextRuns();
  const consider=(pat,joined,start,text)=>{
    if(pat.onlyIfCheck&&pat.check&&!pat.check(text))return;
    if(pat.noDigitAdjacency&&(/\d ?$/.test(joined.text.slice(0,start))
        ||/^ ?\d/.test(joined.text.slice(start+text.length))))return;
    const parts=boxesForSpan(joined,start,start+text.length);
    if(!parts.length)return;
    if(parts.every(b=>matchCovered(b.box,b.run)))return;
    const boxes=parts.map(b=>b.box);
    const key=pat.label+'|'+boxes[0].page+':'+Math.round(boxes[0].x)+','+Math.round(boxes[0].y);
    if(seen.has(key))return;seen.add(key);
    const src=parts[0].run.source;
    const weak=pat.check&&!pat.check(text);
    const spanPages=[...new Set(boxes.map(b=>b.page))];
    const crossPage=spanPages.length>1;
    F.push({sev:weak?'low':'med',kind:weak?'sensitive-weak':'sensitive',page:boxes[0].page,bbox:boxes[0],boxes,
      title:pat.label+' — p.'+spanPages.join('–'),
      detail:maskSensitive(pat,text)+(pat.check&&!pat.onlyIfCheck?(pat.check(text)?' (checksum ok)':' (checksum fails — may be a false alarm)'):'')
        +(crossPage?' — split across pages':'')+(note[src]||''),
      action:{label:'Redact',fn:()=>{pushUndo();
        boxes.forEach(b=>S.redactions.push(Object.assign({page:b.page,kind:'black'},pad(b))));
        afterChange();toast('Redacted — removed from the safe copy');}}});
  };
  joinedPages(runs).concat(joinedBoundaries(runs)).forEach(joined=>{
    SENSITIVE.forEach(pat=>{
      if(pat.needs&&!joined.text.includes(pat.needs))return;
      pat.re.lastIndex=0;let mm,guard=0;
      while((mm=pat.re.exec(joined.text))!==null&&guard++<2000){
        if(mm[0].length===0){pat.re.lastIndex++;continue;}
        consider(pat,joined,mm.index,mm[0]);
      }
    });
  });
  return F;
}
function refreshFindings(){
  if(!S.doc){S.findings=[];return;}
  let all=(S.baseFindings||[]).concat(liveSensitiveFindings());
  if(S.scanIncomplete||S.scanGaps.length)
    all.push({sev:'med',kind:'gap',title:'Scan incomplete — unknown',
      detail:'Could not check: '+(S.scanGaps.length?S.scanGaps.join(', '):'the whole document')
        +'. Unknown is not clean.'});
  if(!all.length)all=[{sev:'ok',kind:'clean',title:'Nothing found',
    detail:'No hidden text, metadata, scripts, or attachments detected'}];
  const order={high:0,med:1,low:2,ok:3};
  all.sort((a,b)=>order[a.sev]-order[b.sev]||(a.page||0)-(b.page||0));
  S.findings=all;
}
function itemBox(it){
  /* Full text-matrix geometry: advance direction (a,b), up direction
     (c,d), origin (e,f). Horizontal text is the special case; vertical
     or rotated text gets a box that actually covers its glyphs. */
  const[a,b,c,d,e,f]=it.transform;
  const size=Math.hypot(c,d)||it.height||10;
  const advLen=Math.hypot(a,b)||1,upLen=Math.hypot(c,d)||1;
  const dx=a/advLen,dy=b/advLen,ux=c/upLen,uy=d/upLen;
  const advance=Math.max(it.width,1),pts=[];
  [0,advance].forEach(t=>[-0.24,1].forEach(k=>
    pts.push([e+dx*t+ux*size*k,f+dy*t+uy*size*k])));
  const xs=pts.map(q=>q[0]),ys=pts.map(q=>q[1]);
  return{x:Math.min.apply(null,xs),y:Math.min.apply(null,ys),
         w:Math.max(Math.max.apply(null,xs)-Math.min.apply(null,xs),1),
         h:Math.max(Math.max.apply(null,ys)-Math.min.apply(null,ys),1),
         baseline:f,size,font:it.fontName||'',color:null,bold:false,italic:false,
         ox:e,oy:f,dx,dy,ux,uy,advance};
}
/* Walk the pdf.js operator list tracking the fill colour, and record the
   colour (and invisible-rendering flag) of every shown text run. pdf.js
   3.11 normalises gray/CMYK/RGB fills to setFillRGBColor [r,g,b] 0..255;
   pdf.js 6.x uses a single "#rrggbb" string instead (verified in the
   upgrade spike — without this, white text reads as black and
   white-on-white is missed). Both shapes are handled. */
function opTextRuns(ops){
  const OPS=pdfjsLib.OPS,runs=[];
  let fill=[0,0,0],trMode=0;const stack=[];
  const norm=a=>{const m=Math.max.apply(null,a);return a.map(v=>clamp(m>1?v/255:v,0,1));};
  const glyphStr=g=>{
    if(!Array.isArray(g))return'';
    return g.map(o=>(o&&typeof o==='object'&&typeof o.unicode==='string')?o.unicode:'').join('');
  };
  ops.fnArray.forEach((fn,i)=>{
    const a=ops.argsArray[i];
    switch(fn){
      case OPS.save:stack.push({fill:fill&&fill.slice(),trMode});break;
      case OPS.restore:{const s=stack.pop();if(s){fill=s.fill;trMode=s.trMode;}break;}
      case OPS.setFillRGBColor:
        if(a&&typeof a[0]==='string'&&/^#[0-9a-f]{6}$/i.test(a[0]))fill=hexRgb(a[0]);
        else if(a&&a.length>=3)fill=norm([a[0],a[1],a[2]]);
        break;
      case OPS.setFillGray:if(a&&a.length>=1){const g=norm([a[0]])[0];fill=[g,g,g];}break;
      case OPS.setFillCMYKColor:if(a&&a.length>=4){const c=norm([a[0],a[1],a[2],a[3]]);
        fill=[(1-c[0])*(1-c[3]),(1-c[1])*(1-c[3]),(1-c[2])*(1-c[3])];}break;
      case OPS.setFillColor:case OPS.setFillColorN:case OPS.setFillColorSpace:
        fill=null;break; /* pattern / exotic colour space: sampled from pixels later */
      case OPS.setTextRenderingMode:if(a&&a.length)trMode=a[0];break;
      case OPS.showText:case OPS.showSpacedText:case OPS.nextLineShowText:
      case OPS.nextLineSetSpacingShowText:{
        const glyphs=Array.isArray(a)?a[a.length-1]:null;
        runs.push({str:glyphStr(glyphs),glyphs:Array.isArray(glyphs)?glyphs.filter(o=>o&&typeof o==='object').length:0,
                   color:trMode===3?null:(fill&&fill.slice()),invisible:trMode===3});
        break;}
    }
  });
  return runs;
}
/* Align shown runs to text items and stamp each item with its colour.
   Exact character-stream match first, then 1:1, then greedy overlap;
   anything unmatched keeps color:null and is sampled from the rendered
   page when the user edits it. */
function applyRunColors(items,runs){
  const real=items.filter(i=>i.str.trim());
  const shown=runs.filter(r=>r.str.trim()||r.glyphs);
  if(!real.length||!shown.length)return;
  const squash=s=>s.replace(/\s+/g,'');
  const itemChars=squash(real.map(i=>i.str).join(''));
  const runChars=squash(shown.map(r=>r.str).join(''));
  if(itemChars&&itemChars===runChars){
    const perChar=[];
    shown.forEach(r=>{const n=squash(r.str).length;for(let k=0;k<n;k++)perChar.push(r);});
    let pos=0;
    real.forEach(it=>{
      const n=squash(it.str).length,seg=perChar.slice(pos,pos+n);pos+=n;
      const counts=new Map();
      seg.forEach(r=>{if(r.color)counts.set(rgbCss(r.color),(counts.get(rgbCss(r.color))||0)+1);});
      let best=null,bn=0;
      seg.forEach(r=>{if(r.color&&counts.get(rgbCss(r.color))>bn){bn=counts.get(rgbCss(r.color));best=r;}});
      if(best)it.color=best.color.slice();
      it.invisible=seg.length>0&&seg.every(r=>r.invisible);
    });
    return;
  }
  if(shown.length===real.length){
    real.forEach((it,i)=>{if(shown[i].color)it.color=shown[i].color.slice();it.invisible=!!shown[i].invisible;});
    return;
  }
  let p=0;
  real.forEach(it=>{
    const target=squash(it.str).toLowerCase();
    for(let j=p;j<Math.min(shown.length,p+6);j++){
      const rs=squash(shown[j].str).toLowerCase();
      if(rs&&(target.includes(rs)||rs.includes(target))){
        if(shown[j].color)it.color=shown[j].color.slice();
        it.invisible=!!shown[j].invisible;p=j+1;return;
      }
    }
  });
}
async function scan(){
  $('scanline').textContent='Scanning…';
  const doc=S.doc,F=[];
  S.raw=rawScan(S.bytes);
  const gap=name=>{if(!S.scanGaps.includes(name))S.scanGaps.push(name);};
  let meta={};try{const md=await doc.getMetadata();meta=md.info||{};S.xmp=!!(md.metadata&&md.metadata.getRaw&&md.metadata.getRaw().trim());}catch(e){gap('metadata');}
  /* newer pdf.js returns Maps here; 3.11 returns plain objects */
  const asObject=v=>(v instanceof Map?Object.fromEntries(v):v);
  let attachments=null;try{attachments=asObject(await doc.getAttachments());}catch(e){gap('attachments');}
  let jsActions=null;try{jsActions=doc.getJSActions?asObject(await doc.getJSActions()):null;}catch(e){gap('JavaScript actions');}
  let outline=null;try{outline=await doc.getOutline();}catch(e){gap('bookmarks');}
  let perms=null;try{perms=await doc.getPermissions();}catch(e){gap('permissions');}
  const streams=await contentStreams();
  S.pages=[];const fonts=new Set();let totalChars=0,imgPages=0;

  for(let p=1;p<=doc.numPages;p++){
    const page=await doc.getPage(p);
    const vp=page.getViewport({scale:1});
    const tc=await page.getTextContent();
    const items=tc.items.filter(i=>typeof i.str==='string').map(i=>Object.assign(itemBox(i),{str:i.str,page:p}));
    items.forEach(i=>{totalChars+=i.str.length;});
    let annots=[];try{annots=await page.getAnnotations();}catch(e){gap('annotations');}
    let images=0;
    try{const ops=await page.getOperatorList();
      const paintOps=[pdfjsLib.OPS.paintImageXObject,pdfjsLib.OPS.paintInlineImageXObject,
        pdfjsLib.OPS.paintImageMaskXObject,pdfjsLib.OPS.paintImageXObjectRepeat,
        pdfjsLib.OPS.paintInlineImageXObjectGroup];
      ops.fnArray.forEach(fn=>{if(paintOps.includes(fn))images++;});
      /* real colour + font name/weight/style for every text item */
      try{applyRunColors(items,opTextRuns(ops));}catch(e){}
      const fontInfo={};
      items.forEach(i=>{
        if(!i.font||fontInfo[i.font]!==undefined)return;
        fontInfo[i.font]=null;
        try{
          const co=page.commonObjs;
          if(co&&(!co.has||co.has(i.font))){
            const f=co.get(i.font);
            if(f&&f.name)fontInfo[i.font]={name:f.name,bold:!!f.bold,italic:!!f.italic};
          }
        }catch(e){}
      });
      items.forEach(i=>{
        const fi=fontInfo[i.font];
        if(fi){i.font=fi.name;i.bold=fi.bold;i.italic=fi.italic;}
        else if(tc.styles&&tc.styles[i.font])i.font=tc.styles[i.font].fontFamily||i.font;
        if(i.font)fonts.add(i.font);
      });
    }catch(e){gap('page operators (colours/images)');items.forEach(i=>{if(i.font)fonts.add(i.font);});}
    const textChars=items.reduce((a,i)=>a+i.str.trim().length,0);
    /* No usable text layer: (almost) no extractable characters, and the
       page is a picture — or has literally no text at all (outlined /
       vectorised words). A short real-text page is NOT flagged. A blank
       page is blank, not "scanned". A picture page with only a caption
       is image-dominant: visible words in the picture are not checked. */
    const parsed=streams[p-1]?parseContent(streams[p-1]):{bars:[],hiddenText:[],fills:[]};
    /* blank means truly empty: outlined/vector words draw paths, so a
       page with drawing content but no text is unchecked, not blank */
    const blank=textChars===0&&images===0&&!parsed.fills.length
      &&!(streams[p-1]&&streams[p-1].length>200);
    const noText=!blank&&(textChars===0||(images>0&&textChars<20));
    const imageDominant=!noText&&!blank&&images>0&&textChars<200;
    if(noText)imgPages++;
    const bars=parsed.bars.map(b=>Object.assign({},b,{page:p,annot:false}));
    annots.forEach(a=>{
      /* Any annotation overlapping extractable text can be a cover:
         export drops annotations, so a white/red/transparent cover
         would reveal the text underneath in the output. Treat every
         such annotation as a bar: painted over in export unless the
         user explicitly removes it (revealing is then gated). */
      if(a.rect&&a.subtype!=='Link'){
        const box={x:a.rect[0],y:a.rect[1],w:a.rect[2]-a.rect[0],h:a.rect[3]-a.rect[1]};
        const opaque=['Square','Circle','Polygon','PolyLine','FreeText','Stamp','Ink','Highlight','Redact'].includes(a.subtype);
        /* any meaningful overlap with text: covering one word of a long
           line is still a cover. Widgets keep a higher threshold —
           they legitimately sit over their own field area. Opaque
           annotations over a page image can cover image text too. */
        const coversText=box.w>4&&box.h>4&&items.some(i=>i.str.trim()
          &&overlap(box,i)>(a.subtype==='Widget'?0.35:0.02)*i.w*i.h);
        const coversImage=opaque&&images>0&&box.w*box.h>400;
        if(coversText||coversImage)
          bars.push(Object.assign({},box,{page:p,annot:true,annotSubtype:a.subtype,imageCover:coversImage&&!coversText}));
      }
    });
    S.pages.push({w:vp.width,h:vp.height,view:page.view.slice(),rotation:page.rotate||0,items,annots,bars,images,textChars,noText,blank,imageDominant,hiddenText:parsed.hiddenText});

    /* fake redactions: black bar over extractable text */
    bars.forEach(bar=>{
      const under=items.filter(i=>i.str.trim()&&overlap(bar,i)>0.02*i.w*i.h);
      bar.under=under;
      if(under.length)F.push({sev:'high',kind:'fakebar',page:p,bbox:bar,
        title:(bar.annot?'Annotation covers readable text — p.':'Black bar hides readable text — p.')+p,
        detail:'Underneath: “'+under.map(i=>i.str.trim()).join(' ').slice(0,90)+'”',
        action:{label:'Redact',fn:()=>redactBox(bar,'black')}});
      else if(bar.imageCover)F.push({sev:'med',kind:'fakebar',page:p,bbox:bar,
        title:'Annotation covers part of a page image — p.'+p,
        detail:'Painted over in output unless you remove it. Words inside the image are not checked.'});
    });
    /* hidden / off-page text */
    const vb=page.view||[0,0,vp.width,vp.height];
    const off=items.filter(i=>i.str.trim()&&(i.x+i.w<vb[0]||i.y+i.h<vb[1]||i.x>vb[2]||i.y>vb[3]));
    off.forEach(i=>F.push({sev:'high',kind:'hidden',page:p,bbox:i,title:'Text hidden off-page — p.'+p,detail:'“'+i.str.trim().slice(0,90)+'”'}));
    items.filter(i=>i.str.trim()&&!off.includes(i)
      &&(i.x<vb[0]-2||i.y<vb[1]-2||i.x+i.w>vb[2]+2||i.y+i.h>vb[3]+2))
      .forEach(i=>F.push({sev:'med',kind:'hidden',page:p,bbox:i,title:'Text partly off-page — p.'+p,detail:'“'+i.str.trim().slice(0,90)+'”'}));
    items.filter(i=>i.str.trim()&&i.size<4)
      .forEach(i=>F.push({sev:'med',kind:'hidden',page:p,bbox:i,title:'Tiny text ('+i.size.toFixed(1)+'pt) — p.'+p,detail:'“'+i.str.trim().slice(0,90)+'”'}));
    /* Invisible text: rendering-mode 3, or a colour that matches the
       background actually behind it (last filled shape covering it,
       else the white page). White text on a dark page is NOT hidden. */
    const bgBehind=it=>{
      const cx=it.x+it.w/2,cy=it.baseline;let bg=[1,1,1];
      (parsed.fills||[]).forEach(f=>{
        if(cx>=f.x&&cx<=f.x+f.w&&cy>=f.y-2&&cy<=f.y+f.h+2)bg=f.color;
      });
      return bg;
    };
    let colorKnown=false;const suspects=[];
    items.forEach(it=>{
      if(!it.str.trim())return;
      if(it.color)colorKnown=true;
      const underBar=bars.some(b=>overlap(b,it)>0.35*it.w*it.h);
      if(it.invisible)
        F.push({sev:'high',kind:'hidden',page:p,bbox:it,title:'Invisible text — p.'+p,detail:'“'+it.str.trim().slice(0,90)+'”'});
      else if(it.color&&!underBar&&contrast(it.color,bgBehind(it))<1.5)suspects.push(it);
    });
    if(suspects.length){
      /* The background may be an image (or our own flattened export),
         not a filled shape — verify against the rendered pixels before
         calling light text hidden. Only suspect pages are rendered. */
      let verified=null;
      try{
        const rs=clamp(440/vp.width,0.25,0.9),rvp=page.getViewport({scale:rs});
        const rc=document.createElement('canvas');
        rc.width=Math.round(rvp.width);rc.height=Math.round(rvp.height);
        const rctx=rc.getContext('2d');
        rctx.fillStyle='#ffffff';rctx.fillRect(0,0,rc.width,rc.height);
        await page.render({canvasContext:rctx,viewport:rvp,
          annotationMode:pdfjsLib.AnnotationMode.DISABLE}).promise;
        /* sampleBg(ctx,canvas,box,viewport) — the viewport of the
           render actually sampled (rvp, at scale rs), not the scale
           itself: passing rs made canvasBox throw, the catch returned
           white, and white-on-dark-image text was falsely flagged */
        verified=suspects.filter(it=>contrast(it.color,sampleBg(rctx,rc,it,rvp))<1.5);
      }catch(e){verified=null;}
      (verified||suspects).forEach(it=>
        F.push({sev:'high',kind:'hidden',page:p,bbox:it,title:'Text matching its background — p.'+p,detail:'“'+it.str.trim().slice(0,90)+'”'}));
    }
    if(!colorKnown)parsed.hiddenText.forEach(t=>F.push({sev:'high',kind:'hidden',page:p,title:'Invisible / white-on-white text — p.'+p,detail:'“'+t.slice(0,90)+'”'}));
    /* annotations */
    annots.forEach(a=>{
      const box=a.rect?{x:a.rect[0],y:a.rect[1],w:a.rect[2]-a.rect[0],h:a.rect[3]-a.rect[1]}:null;
      if(a.subtype==='Link'&&a.url)F.push({sev:'med',kind:'link',page:p,bbox:box,title:'Link — p.'+p,detail:a.url.slice(0,110)});
      else if(a.subtype==='Widget'&&(a.fieldValue!==undefined&&String(a.fieldValue)!==''))
        F.push({sev:'med',kind:'form',page:p,bbox:box,title:'Filled form field — p.'+p,detail:(a.fieldName||'field')+': value present (hidden here) — removed in output'});
      else if(a.subtype==='FileAttachment')F.push({sev:'high',kind:'attachment',page:p,bbox:box,title:'Attached file — p.'+p,detail:a.attachment&&a.attachment.filename||''});
      else if(['Screen','Sound','Movie','RichMedia','3D'].includes(a.subtype))
        F.push({sev:'med',kind:'media',page:p,bbox:box,title:'Embedded media ('+a.subtype+') — p.'+p,detail:'Removed in output'});
      else if(a.subtype==='Widget'&&a.fieldName)F.push({sev:'low',kind:'form',page:p,bbox:box,title:'Form field — p.'+p,detail:a.fieldName});
      else{
        const txt=(a.contentsObj&&a.contentsObj.str)||a.contents||'';
        if(txt||a.title||['Text','FreeText','Highlight','Underline','StrikeOut','Squiggly','Caret','Stamp','Ink','Popup'].includes(a.subtype))
          F.push({sev:'med',kind:'comment',page:p,bbox:box,title:'Comment / markup ('+a.subtype+') — p.'+p,detail:txt?('“'+String(txt).slice(0,90)+'”'):(a.title?('by '+a.title):a.subtype)});
      }
    });
    /* sensitive patterns are scanned over the live text (original +
       edited + added + revealed) in refreshFindings(), so they stay
       correct after edits — not frozen here at open time */
    if(p%10===0)$('scanline').textContent='Scanning… page '+p+' of '+doc.numPages;
  }

  /* document-level */
  const metaFields=[['Title',meta.Title],['Author',meta.Author],['Subject',meta.Subject],['Keywords',meta.Keywords],
    ['Creator',meta.Creator],['Producer',meta.Producer],['Created',meta.CreationDate],['Modified',meta.ModDate]]
    .filter(([,v])=>v&&String(v).trim());
  const idFields=metaFields.filter(([k])=>k!=='Created'&&k!=='Modified');
  if(idFields.length)F.push({sev:'med',kind:'metadata',title:'Document metadata',
    detail:metaFields.map(([k,v])=>k+': '+String(v).slice(0,60)).join(' · ')});
  else if(metaFields.length)F.push({sev:'low',kind:'metadata',title:'Creation / modification dates',
    detail:metaFields.map(([k,v])=>k+': '+String(v).slice(0,40)).join(' · ')});
  if(S.xmp||S.raw.metadata)F.push({sev:'med',kind:'metadata',title:'XMP metadata block',detail:'Extra embedded document data'});
  if(attachments&&Object.keys(attachments).length)
    Object.keys(attachments).forEach(k=>F.push({sev:'high',kind:'attachment',title:'Embedded file',detail:(attachments[k].filename||k)}));
  else if(S.raw.embedded)F.push({sev:'high',kind:'attachment',title:'Embedded file data',detail:'Hidden inside the PDF'});
  if(S.raw.js||S.raw.openAction||S.raw.launch||(jsActions&&Object.keys(jsActions).length))
    F.push({sev:'high',kind:'js',title:'JavaScript / auto-run action',detail:'Runs when opened in some readers. Never run here.'});
  else if(S.raw.aa)F.push({sev:'med',kind:'js',title:'Auto-run action (AA)',detail:'Something triggers on open/page view. Removed in output.'});
  if(S.raw.xfa)F.push({sev:'med',kind:'form',title:'XFA form',detail:'Form data can hide inside XFA. Removed in output; not rendered here.'});
  else if(S.raw.acroForm)F.push({sev:'low',kind:'form',title:'Form (AcroForm)',detail:'Form fields are removed in output.'});
  if(S.raw.richMedia)F.push({sev:'med',kind:'js',title:'Embedded media',detail:'Rich-media content inside the file'});
  if(S.raw.layers)F.push({sev:'med',kind:'layers',title:'Layers (optional content)',detail:'Hidden layers can hold extra content'});
  if(S.raw.incremental)F.push({sev:'high',kind:'incremental',title:'Edited before — old versions inside',detail:S.raw.eofs+' saved versions; deleted content may be recoverable'});
  if(S.raw.sig)F.push({sev:'low',kind:'sig',title:'Digital signature',detail:'Editing or making safe will invalidate it'});
  if(S.raw.encrypt)F.push({sev:'med',kind:'encrypt',title:'Encrypted / restricted',detail:(perms?'Permissions are set on this file. ':'Password or permission protection present. ')+'Output copies are NOT password-protected.'});
  if(outline&&outline.length)F.push({sev:'low',kind:'outline',title:'Bookmarks',detail:outline.length+' outline entries'});
  { /* sensitive strings hiding outside page text */
    const strings=[];
    metaFields.forEach(([k,v])=>{if(k!=='Created'&&k!=='Modified')strings.push(['metadata '+k,String(v)]);});
    const walk=o=>{(o||[]).forEach(i=>{if(i.title)strings.push(['bookmark',i.title]);walk(i.items);});};
    walk(outline);
    if(attachments)Object.keys(attachments).forEach(k=>strings.push(['attachment name',attachments[k].filename||k]));
    strings.forEach(([where,text])=>{
      SENSITIVE.forEach(pat=>{
        if(pat.needs&&!text.includes(pat.needs))return;
        pat.re.lastIndex=0;const mm=pat.re.exec(text);
        if(mm&&!(pat.onlyIfCheck&&pat.check&&!pat.check(mm[0])))F.push({sev:'med',kind:'sensitive-meta',title:pat.label+' in '+where,
          detail:maskSensitive(pat,mm[0])+' — removed in output'});
      });
    });
  }
  const noTextList=S.pages.map((pg,i)=>pg.noText?i+1:null).filter(Boolean);
  if(noTextList.length){
    const all=noTextList.length===doc.numPages;
    F.push({sev:'med',kind:'scanned',page:noTextList[0],
      title:all?(totalChars>0?'Almost no editable text — scanned / image PDF':'No editable text — scanned / image PDF')
               :'No editable text on page'+(noTextList.length>1?'s ':' ')+noTextList.join(', '),
      detail:'The words are part of a picture, so Edit and Search cannot read or click them, '
        +'and visible sensitive text there is not checked. '
        +'To change a word there, use Cover & retype (drag over it, type the new word), or Erase / Redact / Add. '
        +'Making it searchable would need OCR, which is not built in.'});
  }
  const imgDomList=S.pages.map((pg,i)=>pg.imageDominant?i+1:null).filter(Boolean);
  if(imgDomList.length)F.push({sev:'med',kind:'scanned',page:imgDomList[0],
    title:'Mostly image — page'+(imgDomList.length>1?'s ':' ')+imgDomList.join(', '),
    detail:'Little readable text; words inside the picture are not checked. Eyeball before sending.'});
  if(S.pages.every(pg=>pg.blank))F.push({sev:'low',kind:'blank',title:'Blank PDF',detail:'No text and no images on any page.'});
  if(S.pages.some(pg=>pg.rotation))F.push({sev:'low',kind:'rotated',title:'Rotated page',detail:'Output keeps the rotated view; check edited/added text position before sending'});
  if(S.pages.reduce((a,pg)=>a+pg.items.length,0)>25000)gap('full pattern scan (very large text layer)');
  S.baseFindings=F;S.fonts=[...fonts];
  refreshFindings();
  renderFindings();updateVerdict();
  const info=[];
  info.push('PDF Security v'+VERSION+' · '+doc.numPages+' page'+(doc.numPages>1?'s':'')+' · '+fmtBytes(S.bytes.length));
  metaFields.forEach(([k,v])=>info.push(k+': '+String(v).slice(0,70)));
  if(S.fonts.length)info.push('Fonts: '+S.fonts.slice(0,6).join(', ').slice(0,120));
  {const nt=S.pages.filter(pg=>pg.noText).length;
   if(nt)info.push('Text layer: '+(nt===doc.numPages?'none — scanned/image PDF, words cannot be clicked or searched'
     :'missing on '+nt+' of '+doc.numPages+' pages'));}
  info.push('Output is rebuilt from scratch and flattened — removed content cannot be recovered; original text becomes an image, your edits stay selectable.');
  const di=$('docinfo');di.textContent='';
  info.forEach((line,i)=>{if(i)di.appendChild(document.createElement('br'));
    di.appendChild(document.createTextNode(line));});
}

function issueCount(){return S.findings.filter(f=>f.sev==='high'||f.sev==='med').length;}
function uncheckedPages(){
  return S.pages.map((pg,i)=>(pg.noText||pg.imageDominant)?i+1:null).filter(Boolean);
}
function updateVerdict(){
  const v=$('verdict');if(!S.doc)return;
  if(S.safeVerdict){v.textContent=S.safeVerdict;
    v.className='chip '+(S.safeVerdict==='Safe to send'?'good':'warn');}
  else if(S.scanIncomplete){v.textContent='Scan incomplete — unknown';v.className='chip warn';}
  else if(noTextPages().length===S.numPages&&S.numPages){v.textContent='Scanned image — not checked';v.className='chip warn';}
  else{const n=issueCount();
    const notes=S.findings.filter(f=>f.sev==='low').length;
    v.textContent=n?n+' issue'+(n>1?'s':'')+' found'
      :'No issues found'+(notes?' · '+notes+' note'+(notes>1?'s':''):'');
    v.className='chip '+(n?'warn':'good');}
  const open=document.body.classList.contains('details');
  $('issuesbtn').textContent=open?'Hide':'Details';
  $('issuesbtn').setAttribute('aria-expanded',open?'true':'false');
  v.setAttribute('aria-expanded',open?'true':'false');
}
function isCovered(f){
  if(!f.bbox||!f.page)return false;
  const boxes=(f.boxes&&f.boxes.length?f.boxes:[f.bbox])
    .map(b=>Object.assign({page:f.page},b));
  if(boxes.every(box=>S.redactions.some(r=>r.page===box.page&&covers(r,box,0.95))))return true;
  const box=boxes[0];
  /* An edit covering the spot means the original wording is gone — but
     a sensitive item inside the edited text itself is NOT covered by
     its own edit; only a redaction over it counts. */
  if(f.kind==='sensitive')return false;
  return S.edits.some(e=>e.page===f.page&&covers(e,box,0.95));
}
function renderFindings(){
  const list=$('flist');list.textContent='';
  const n=issueCount();
  $('scanline').textContent=S.doc?(n?n+' thing'+(n>1?'s':'')+' to check before sending':'Scan complete — nothing flagged'):'—';
  const sens=S.findings.filter(f=>f.kind==='sensitive'&&!isCovered(f));
  if(sens.length>1){
    const b=document.createElement('button');b.type='button';b.className='primary';
    b.className='primary redactall';
    b.textContent='Redact all '+sens.length+' sensitive items';
    b.onclick=()=>{pushUndo();sens.forEach(f=>(f.boxes||[f.bbox]).forEach(bx=>S.redactions.push(Object.assign({page:bx.page||f.page,kind:'black'},pad(bx)))));afterChange();toast(sens.length+' items redacted');};
    list.appendChild(b);
  }
  S.findings.slice(0,500).forEach(f=>{
    const row=document.createElement('div');row.className='finding'+(isCovered(f)?' covered':'');
    const dot=document.createElement('span');dot.className='dot '+f.sev;row.appendChild(dot);
    const mid=document.createElement('button');mid.type='button';mid.className='fl go';
    const t=document.createElement('div');t.className='ft';t.textContent=f.title+(isCovered(f)?'  ✓ covered':'');
    mid.appendChild(t);
    if(f.detail){const d=document.createElement('div');d.className='fd';d.textContent=f.detail;mid.appendChild(d);}
    row.appendChild(mid);
    if(f.action&&!isCovered(f)){
      const a=document.createElement('button');a.type='button';a.className='act';a.textContent=f.action.label;
      a.onclick=e=>{e.stopPropagation();f.action.fn();};row.appendChild(a);
    }
    const go=()=>{if(f.page){S.highlight=f.bbox?Object.assign({page:f.page},f.bbox):null;showPage(f.page);if(window.innerWidth<=820){document.body.classList.remove('details');updateVerdict();}}};
    mid.onclick=go;
    list.appendChild(row);
  });
  if(S.findings.length>500){
    const d=document.createElement('div');d.className='finding';
    d.textContent='…and '+(S.findings.length-500)+' more findings (list capped)';
    list.appendChild(d);
  }
}
function pad(b){return{x:b.x-2,y:b.y-1.5,w:b.w+4,h:b.h+3};}
function redactBox(box,kind){
  pushUndo();
  S.redactions.push(Object.assign({page:box.page||S.page,kind:kind||'black'},pad(box)));
  afterChange();toast(kind==='erase'?'Erased — removed from the safe copy':'Redacted — removed from the safe copy');
}
function toggleDetails(){document.body.classList.toggle('details');updateVerdict();if(S.doc)showPage(S.page,true);}
$('issuesbtn').onclick=toggleDetails;
$('findclose').onclick=()=>{document.body.classList.remove('details');updateVerdict();};
$('verdict').onclick=toggleDetails;
