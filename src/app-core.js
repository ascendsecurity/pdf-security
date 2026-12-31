
'use strict';
/* Ascend PDF Security — local-only. PDF content is untrusted: never injected
   as HTML, JavaScript/actions in the file are never executed. */
const $=id=>document.getElementById(id);
const MAX_BYTES=60*1024*1024, MAX_PAGES=400;
if(window.pdfjsLib){
  /* Run pdf.js on the main thread using the preloaded worker code.
     A real Web Worker (and pdf.js's script-tag fallback) hangs silently
     in the sandboxed published page, so never rely on either. */
  if(window.pdfjsWorker&&pdfjsLib.PDFWorkerUtil){
    pdfjsLib.PDFWorkerUtil.isWorkerDisabled=true;
  }else{
    /* Resolve against this script's URL (src/), not the page URL, so the
       fallback works both opened from disk and hosted under a sub-path
       (e.g. ascendsecurity.co/pdf-tool loading /pdf-security/src/). */
    try{
      pdfjsLib.GlobalWorkerOptions.workerSrc=
        new URL('../vendor/pdf.worker.min.js',document.currentScript.src).href;
    }catch(e){
      pdfjsLib.GlobalWorkerOptions.workerSrc='vendor/pdf.worker.min.js';
    }
  }
}
const S={
  bytes:null,fileName:'',doc:null,numPages:0,page:1,zoom:1,fitScale:1,mode:'redact',
  pages:[],            // {w,h,view,rotation,items:[],annots:[],bars:[],images:n}
  findings:[],baseFindings:[],xmp:false,raw:{},scanGaps:[],scanIncomplete:false,task:null,
  redactions:[],       // {page,x,y,w,h,kind:'black'|'erase'}
  edits:[],            // {page,x,y,w,h,baseline,size,font,bold,italic,color,bg,oldText,newText}
  added:[],            // {page,x,baseline,size,text,color,bg,font,bold,italic}
  removedBars:[],      // {page,x,y,w,h,under:[items],annot:bool}
  annotBarsRemoved:false,
  undoStack:[],redoStack:[],highlight:null,coverArm:false,
  highlights:[],stamps:[],pendingStamp:null,quality:'high',
  safeVerdict:null,busy:false
};
let viewport=null,renderTask=null,editorCtx=null,pendingBytes=null;

function toast(msg){const t=$('toast');t.textContent=msg;t.style.display='block';clearTimeout(t._h);t._h=setTimeout(()=>t.style.display='none',3400);}
function banner(msg,kind,actions){
  const b=$('banner');b.className='show '+(kind||'');b.textContent='';
  const m=document.createElement('div');m.className='msg';m.textContent=msg;b.appendChild(m);
  (actions||[]).forEach(a=>{const btn=document.createElement('button');btn.type='button';btn.textContent=a.label;if(a.primary)btn.className='primary';btn.onclick=a.fn;b.appendChild(btn);});
  const x=document.createElement('button');x.type='button';x.textContent='✕';x.setAttribute('aria-label','Dismiss');x.onclick=()=>{b.className='';};b.appendChild(x);
  try{b.scrollIntoView({block:'nearest'});}catch(e){}
}
function setStatus(msg){const el=$('openstatus');if(el)el.textContent=msg||'';}
function fmtBytes(n){if(n<1024)return n+' B';if(n<1048576)return (n/1024).toFixed(1)+' KB';return (n/1048576).toFixed(1)+' MB';}
function clamp(v,a,b){return Math.max(a,Math.min(b,v));}
function overlap(a,b){const x=Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x));const y=Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));return x*y;}
function covers(outer,inner,frac){const a=inner.w*inner.h;return a>0&&overlap(outer,inner)/a>=(frac||0.6);}
function fontFamily(name){const n=(name||'').toLowerCase();
  return (n.includes('courier')||n.includes('mono'))?'mono'
    :(n.includes('times')||n.includes('serif')||n.includes('georgia')||n.includes('roman'))?'serif':'sans';}

/* ---------- text colour: match the document, stay visible ----------
   Colours are [r,g,b] floats 0..1 everywhere (items, edits, added,
   preview, export) so preview colour == exported colour exactly. */
function rgbCss(c){return 'rgb('+c.map(v=>Math.round(clamp(v,0,1)*255)).join(',')+')';}
function rgbHex(c){return '#'+c.map(v=>Math.round(clamp(v,0,1)*255).toString(16).padStart(2,'0')).join('');}
function hexRgb(h){const n=parseInt(String(h).replace('#',''),16);return[((n>>16)&255)/255,((n>>8)&255)/255,(n&255)/255];}
function relLum(c){const f=v=>{v=clamp(v,0,1);return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);};
  return 0.2126*f(c[0])+0.7152*f(c[1])+0.0722*f(c[2]);}
function contrast(a,b){const x=relLum(a),y=relLum(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);}
function bestTextOn(bg){return contrast([0,0,0],bg)>=contrast([1,1,1],bg)?[0,0,0]:[1,1,1];}
/* Keep the document's colour unless it would be (near-)invisible on its
   background — white-on-white hidden text, black on a dark page, etc.
   Then move it away from the background, keeping the hue, until readable. */
function ensureVisible(color,bg){
  if(!color)return bestTextOn(bg);
  const c0=contrast(color,bg);
  if(c0>=2.4)return color.slice();
  const target=bestTextOn(bg);
  if(c0<1.5)return target; /* essentially invisible: snap to readable */
  for(let t=0.15;t<=1.001;t+=0.05){
    const c=color.map((v,i)=>v+(target[i]-v)*Math.min(t,1));
    if(contrast(c,bg)>=3||t>=1)return c;
  }
  return target;
}
function medianColor(px){ /* px: [[r,g,b] 0..255] -> [r,g,b] 0..1 */
  if(!px.length)return null;
  const ch=i=>{const a=px.map(p=>p[i]).sort((x,y)=>x-y);return a[Math.floor(a.length/2)]/255;};
  return[ch(0),ch(1),ch(2)];
}

/* ---------- undo ---------- */
function snapshot(){return JSON.stringify({r:S.redactions,e:S.edits,a:S.added,b:S.removedBars,abr:S.annotBarsRemoved,h:S.highlights,st:S.stamps});}
function restore(s){const o=JSON.parse(s);S.redactions=o.r;S.edits=o.e;S.added=o.a;S.removedBars=o.b;S.annotBarsRemoved=o.abr;S.highlights=o.h||[];S.stamps=o.st||[];afterChange();}
function pushUndo(){S.undoStack.push(snapshot());if(S.undoStack.length>80)S.undoStack.shift();S.redoStack=[];syncUndo();}
function syncUndo(){$('undo').disabled=!S.undoStack.length;$('redo').disabled=!S.redoStack.length;}
$('undo').onclick=()=>{if(!S.undoStack.length)return;S.redoStack.push(snapshot());restore(S.undoStack.pop());syncUndo();};
$('redo').onclick=()=>{if(!S.redoStack.length)return;S.undoStack.push(snapshot());restore(S.redoStack.pop());syncUndo();};
function afterChange(){S.safeVerdict=null;refreshFindings();renderOverlay();renderFindings();updateVerdict();syncBarsBtn();}
function syncBarsBtn(){
  const all=[];S.pages.forEach(pg=>pg.bars.forEach(b=>all.push(b)));
  const fresh=all.filter(b=>!S.removedBars.some(r=>r.page===b.page&&Math.abs(r.x-b.x)<1&&Math.abs(r.y-b.y)<1));
  const btn=$('removebars');
  btn.disabled=!fresh.length;
  btn.textContent=fresh.length?'Remove bars ('+fresh.length+')':'No black bars';
}

/* ---------- no-text-layer (scanned / image) pages ---------- */
function noTextPages(){return S.pages.map((pg,i)=>pg.noText?i+1:null).filter(Boolean);}
function pageNoText(n){const pg=S.pages[(n||S.page)-1];return !!(pg&&pg.noText);}
function updatePageNotice(){
  const bar=$('pagenotice');if(!bar)return;
  if(!S.doc||!pageNoText()){bar.classList.remove('show');return;}
  const nt=noTextPages(),all=nt.length===S.numPages;
  $('pagenoticetext').textContent='';
  const b=document.createElement('b');
  const sparse=(S.pages[S.page-1]||{}).textChars>0;
  b.textContent=(all?'This PDF is a scanned image':'Page '+S.page+' is a scanned image')
    +(sparse?' — almost no editable text. ':' — no editable text. ');
  $('pagenoticetext').appendChild(b);
  bar.classList.add('show');
}
function flashNotice(){
  updatePageNotice();
  const bar=$('pagenotice');
  if(bar.classList.contains('show')){
    bar.classList.add('flash');setTimeout(()=>bar.classList.remove('flash'),1400);
    try{bar.scrollIntoView({block:'nearest'});}catch(e){}
  }
}
function setMode(mode,silent){
  const btn=document.querySelector('[data-mode="'+mode+'"]');
  if(btn){if(silent)window.__suppressModeToast=true;btn.click();window.__suppressModeToast=false;}
  else{ /* placement modes (sign/image) have no ribbon button */
    S.mode=mode;S.coverArm=false;
    document.querySelectorAll('[data-mode]').forEach(o=>{
      o.classList.remove('on');o.setAttribute('aria-pressed','false');});
    renderOverlay();
  }
}
$('noticecover').onclick=()=>{
  setMode('edit');S.coverArm=true;renderOverlay();
  toast('Now drag over the word you want to change');
};
$('noticeerase').onclick=()=>setMode('erase');
$('noticeredact').onclick=()=>setMode('redact');
$('noticeadd').onclick=()=>setMode('add');

/* ---------- loading ---------- */
$('openbtn').onclick=()=>{if(!S.busy)$('file').click();};
$('dropopen').onclick=e=>{e.stopPropagation();if(!S.busy)$('file').click();};
$('drop').onclick=()=>{if(!S.busy)$('file').click();};
$('drop').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();if(!S.busy)$('file').click();}});
$('file').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)openFile(f);};
const drop=$('drop');
['dragenter','dragover'].forEach(ev=>document.addEventListener(ev,e=>{e.preventDefault();drop.classList.add('over');}));
['dragleave','drop'].forEach(ev=>document.addEventListener(ev,e=>{e.preventDefault();drop.classList.remove('over');}));
document.addEventListener('drop',e=>{const f=e.dataTransfer&&e.dataTransfer.files[0];if(f)openFile(f);});

async function openFile(f){
  if(S.busy){toast('Still working on the last file…');return;}
  if(f.size===0){banner('That file is empty. Pick a real PDF.','bad');return;}
  if(f.size>MAX_BYTES){banner('That file is '+fmtBytes(f.size)+' — too large (limit '+fmtBytes(MAX_BYTES)+').','bad');return;}
  S.busy=true; /* set synchronously: a second drop during the read must not race */
  setStatus('Reading '+f.name+'…');
  let buf;
  try{buf=await f.arrayBuffer();}catch(e){S.busy=false;setStatus('');banner('Could not read that file. Try picking it again.','bad');return;}
  const bytes=new Uint8Array(buf);
  /* Android pickers often report no type/extension — check the real header */
  let isPdf=false;
  for(let i=0;i<Math.min(bytes.length-4,1024);i++){
    if(bytes[i]===0x25&&bytes[i+1]===0x50&&bytes[i+2]===0x44&&bytes[i+3]===0x46&&bytes[i+4]===0x2d){isPdf=true;break;}
  }
  if(!isPdf){S.busy=false;setStatus('');banner('That is not a PDF file, whatever its name says. Pick a real PDF.','bad');return;}
  loadBytes(bytes,f.name,'',{fresh:true});
}
async function loadBytes(bytes,name,password,opts){
  if(!window.pdfjsLib||!window.PDFLib){S.busy=false;banner('Tools failed to load. Reload the page.','bad');return;}
  bytes=new Uint8Array(bytes);
  S.busy=true;$('scanline').textContent='Opening…';
  setStatus('Opening '+name+'…');
  $('openbtn').disabled=true;$('dropopen').disabled=true;
  try{
    const task=pdfjsLib.getDocument({data:bytes.slice(),password:password||undefined,
      isEvalSupported:false,enableXfa:false,disableAutoFetch:true,
      maxImageSize:16777216,canvasMaxAreaInBytes:67108864});
    let doc;
    try{
      doc=await Promise.race([task.promise,new Promise((_,rej)=>
        setTimeout(()=>rej(new Error('timeout')),45000))]);
    }catch(e){try{task.destroy();}catch(_){}throw e;}
    if(!doc.numPages||doc.numPages>MAX_PAGES){
      try{task.destroy();}catch(e){}
      setStatus('');
      banner(doc.numPages?('Too many pages: '+doc.numPages+' (limit '+MAX_PAGES+').'):'That PDF has no pages.','bad');
      return;
    }
    if(S.task){try{S.task.destroy();}catch(e){}} /* free the previous document */
    S.task=task;S.scanGaps=[];S.scanIncomplete=false;
    S.bytes=bytes;S.fileName=name;S.doc=doc;S.numPages=doc.numPages;S.page=1;
    S.redactions=[];S.edits=[];S.added=[];S.removedBars=[];S.annotBarsRemoved=false;S.coverArm=false;S.highlights=[];S.stamps=[];S.pendingStamp=null;
    S.findings=[];S.baseFindings=[];
    S.undoStack=[];S.redoStack=[];S.safeVerdict=null;syncUndo();
    $('banner').className='';
    $('empty').style.display='none';$('work').classList.add('show');document.body.classList.add('loaded');
    S.quality='high';const qsel=$('quality');if(qsel)qsel.value='high';
    if(opts&&opts.fresh){ /* a new document never inherits a drawing tool:
       phones land in Scroll (swipe moves the page), desktop in Redact */
      setMode(matchMedia('(pointer:coarse)').matches?'scroll':'redact',true);
      const pt=document.querySelector('[data-tab="protect"]');if(pt)pt.click();
    }
    /* thumbnail rail first, so page fit accounts for its width */
    thumbsBuilt=false;$('thumbs').textContent='';
    if(window.innerWidth>820&&window.innerHeight>520)$('thumbs').classList.add('show');else $('thumbs').classList.remove('show');
    $('safebtn').hidden=false;$('exportbtn').hidden=false;$('verdict').hidden=false;$('ribbon').hidden=false;$('statusbar').hidden=false;
    $('filemeta').textContent=name+' · '+fmtBytes(bytes.length);
    $('pagecount').textContent='/ '+doc.numPages;
    setStatus('Scanning…');
    let scanFailed=false;
    try{await scan();}catch(e){scanFailed=true;S.scanIncomplete=true;
      if(window.console)console.error('Scan failed:',e&&e.message);
      refreshFindings();renderFindings();}
    await showPage(1,true);
    setStatus('');
    if(window.innerWidth>820&&window.innerHeight>520)buildThumbs().then(()=>{thumbsBuilt=true;}).catch(()=>{});
    syncBarsBtn();
    document.body.classList.remove('details');
    if(scanFailed)banner('Scan did not finish — results are unknown, not clean.','warn');
    updateVerdict();
    return !scanFailed;
  }catch(err){
    if(err&&err.name==='PasswordException'){
      pendingBytes={bytes,name};
      $('modaltitle').textContent='Password needed';
      $('modalmsg').textContent=password?'That password did not work. Try again.':'This PDF is password-protected.';
      $('modalinput').value='';$('modal').classList.add('show');$('modalinput').focus();
    }else if(err&&err.message==='timeout'){
      banner('Opening timed out. The file may be damaged or too complex for this device. Try again, or try a smaller PDF.','bad');
    }else{
      if(window.console)console.error('PDF open failed:',err&&err.name,err&&err.message);
      banner('Could not open this PDF. It may be damaged or not a real PDF.','bad');
    }
    setStatus('');
    return false;
  }finally{S.busy=false;$('openbtn').disabled=false;$('dropopen').disabled=false;}
}
$('modalcancel').onclick=()=>{$('modal').classList.remove('show');$('modalinput').value='';pendingBytes=null;setStatus('');banner('Open cancelled.','warn');};
$('modalok').onclick=()=>{const p=$('modalinput').value;$('modalinput').value='';$('modal').classList.remove('show');const pb=pendingBytes;pendingBytes=null;if(pb)loadBytes(pb.bytes,pb.name,p,{fresh:true});};
$('modalinput').addEventListener('keydown',e=>{if(e.key==='Enter')$('modalok').click();if(e.key==='Escape')$('modalcancel').click();});

/* ---------- raw + content-stream inspection ---------- */
function latin1(bytes){let s='';const CH=32768;for(let i=0;i<bytes.length;i+=CH)s+=String.fromCharCode.apply(null,bytes.subarray(i,i+CH));return s;}
function rawScan(bytes){
  const s=latin1(bytes);
  const count=re=>(s.match(re)||[]).length;
  return{
    js:/\/JavaScript|\/JS[\s/>]|\/S\s*\/(?:JavaScript|Launch|SubmitForm|ImportData|GoToR|URI)[\s/>]/.test(s),
    /* a plain /OpenAction destination array is benign; an action dict is not */
    openAction:/\/OpenAction\s*<</.test(s),
    aa:/\/AA\s*<</.test(s),
    embedded:/\/EmbeddedFile/.test(s), annots:/\/Annots\s*\[\s*\d/.test(s),
    acroForm:/\/AcroForm/.test(s), xfa:/\/XFA[\s/>\[]/.test(s),
    sig:/\/ByteRange|\/Sig[\s/>]/.test(s), layers:/\/OCProperties/.test(s),
    metadata:/\/Metadata/.test(s), encrypt:/\/Encrypt/.test(s),
    eofs:count(/%%EOF/g), incremental:count(/%%EOF/g)>1,
    launch:/\/S\s*\/Launch[\s/>]/.test(s), richMedia:/\/RichMedia/.test(s)
  };
}
function decodeLiteral(str){
  return str.replace(/\\([nrtbf()\\])/g,(m,c)=>({n:'\n',r:'\r',t:'\t',b:'\b',f:'\f','(':'(',')':')','\\':'\\'}[c]))
            .replace(/\\([0-7]{1,3})/g,(m,o)=>String.fromCharCode(parseInt(o,8)));
}
/* Parse a page content stream: filled rectangles + fill colour + text mode.
   Returns black bars, white/invisible text strings. CTM tracked for rects. */
function parseContent(text){
  if(text.length>8388608)text=text.slice(0,8388608); /* decoded-stream budget */
  const bars=[],hiddenText=[],fills=[];
  let fill=[0,0,0],tr=0,path=[],rects=[],stack=[],ctm=[1,0,0,1,0,0],operands=[];
  const mul=(m,n)=>[m[0]*n[0]+m[1]*n[2],m[0]*n[1]+m[1]*n[3],m[2]*n[0]+m[3]*n[2],m[2]*n[1]+m[3]*n[3],m[4]*n[0]+m[5]*n[2]+n[4],m[4]*n[1]+m[5]*n[3]+n[5]];
  const pt=(x,y)=>[ctm[0]*x+ctm[2]*y+ctm[4],ctm[1]*x+ctm[3]*y+ctm[5]];
  const lum=()=>0.299*fill[0]+0.587*fill[1]+0.114*fill[2];
  const tokenRe=/\((?:\\.|[^()\\])*\)|<([0-9A-Fa-f\s]*)>|\/[^\s<>\[\](){}%]+|-?\d*\.?\d+|\[[^\]\[]{0,8192}\]|[A-Za-z'"*]{1,3}/g;
  let m,tokens=0;
  const nums=()=>operands.filter(o=>typeof o==='number');
  while((m=tokenRe.exec(text))!==null){
    if(++tokens>2000000)break; /* hostile-stream budget */
    if(operands.length>4096)operands=operands.slice(-64);
    const tok=m[0];
    if(tok[0]==='('){operands.push({str:decodeLiteral(tok.slice(1,-1))});continue;}
    if(tok[0]==='<'){let hex=m[1].replace(/\s/g,'');if(hex.length%2)hex+='0';let str='';for(let i=0;i<hex.length;i+=2)str+=String.fromCharCode(parseInt(hex.substr(i,2),16));operands.push({str});continue;}
    if(tok[0]==='/'){operands.push({name:tok});continue;}
    if(tok[0]==='['){const strs=[];const re=/\((?:\\.|[^()\\])*\)/g;let sm;while((sm=re.exec(tok))!==null)strs.push(decodeLiteral(sm[0].slice(1,-1)));operands.push({str:strs.join('')});continue;}
    if(/^-?[\d.]/.test(tok)){operands.push(parseFloat(tok));continue;}
    const op=tok,n=nums();
    switch(op){
      case 'q':stack.push({fill:fill.slice(),tr,ctm:ctm.slice()});break;
      case 'Q':{const s=stack.pop();if(s){fill=s.fill;tr=s.tr;ctm=s.ctm;}break;}
      case 'cm':if(n.length>=6)ctm=mul(n.slice(-6),ctm);break;
      case 'g':if(n.length)fill=[n[n.length-1],n[n.length-1],n[n.length-1]];break;
      case 'rg':if(n.length>=3)fill=n.slice(-3);break;
      case 'k':if(n.length>=4){const c=n.slice(-4);fill=[(1-c[0])*(1-c[3]),(1-c[1])*(1-c[3]),(1-c[2])*(1-c[3])];}break;
      case 'sc':case 'scn':if(n.length===1)fill=[n[0],n[0],n[0]];else if(n.length>=3)fill=n.slice(-3);break;
      case 'Tr':if(n.length)tr=n[n.length-1];break;
      case 're':if(n.length>=4){const[x,y,w,h]=n.slice(-4);const p1=pt(x,y),p2=pt(x+w,y+h);
        rects.push({x:Math.min(p1[0],p2[0]),y:Math.min(p1[1],p2[1]),w:Math.abs(p2[0]-p1[0]),h:Math.abs(p2[1]-p1[1])});}break;
      case 'm':case 'l':if(n.length>=2&&path.length<8192)path.push(pt(n[n.length-2],n[n.length-1]));break;
      case 'f':case 'f*':case 'B':case 'B*':case 'b':case 'b*':{
        const cand=rects.slice();
        if(path.length>=3){let x0=1e18,x1=-1e18,y0=1e18,y1=-1e18;
          path.forEach(q=>{x0=Math.min(x0,q[0]);x1=Math.max(x1,q[0]);y0=Math.min(y0,q[1]);y1=Math.max(y1,q[1]);});
          cand.push({x:x0,y:y0,w:x1-x0,h:y1-y0});}
        /* h cap excludes full-page dark backgrounds, keeps paragraph bars */
        if(lum()<0.06)cand.forEach(r=>{if(r.w>14&&r.h>3.5&&r.h<420)bars.push(r);});
        cand.forEach(r=>{if(r.w>2&&r.h>2&&fills.length<4096)fills.push(Object.assign({},r,{color:fill.slice()}));});
        rects=[];path=[];break;}
      case 'S':case 's':case 'n':rects=[];path=[];break;
      case 'Tj':case 'TJ':case "'":case '"':{
        const strs=operands.filter(o=>o&&typeof o==='object'&&o.str).map(o=>o.str).join('');
        if(strs.trim()&&(tr===3||lum()>0.94)&&hiddenText.length<200)hiddenText.push(strs.trim().slice(0,120));
        break;}
      case 'BT':tr=0;break;
    }
    operands=[];
  }
  return{bars,hiddenText,fills};
}
/* Decode one raw stream with a hard output cap. FlateDecode goes
   through DecompressionStream so a decompression bomb is aborted at
   the cap instead of allocating gigabytes first. Returns null when
   the stream cannot be decoded within budget (caller records a
   scan gap — unknown, never clean). */
async function decodeCapped(st,cap){
  const dict=st.dict;
  let filters=[];
  try{
    const f=dict.get(PDFLib.PDFName.of('Filter'));
    const looked=f&&S._lib.context.lookup(f);
    if(looked instanceof PDFLib.PDFName)filters=[looked.decodeText()];
    else if(looked instanceof PDFLib.PDFArray)
      for(let i=0;i<looked.size();i++){const n=S._lib.context.lookup(looked.get(i));
        if(n instanceof PDFLib.PDFName)filters.push(n.decodeText());}
  }catch(e){}
  const hasParms=!!dict.get(PDFLib.PDFName.of('DecodeParms'));
  if(filters.length===1&&(filters[0]==='FlateDecode'||filters[0]==='Fl')&&!hasParms
     &&typeof DecompressionStream!=='undefined'){
    try{
      const ds=new DecompressionStream('deflate');
      const reader=new Blob([st.contents]).stream().pipeThrough(ds).getReader();
      const chunks=[];let total=0;
      for(;;){
        const{done,value}=await reader.read();
        if(done)break;
        total+=value.length;
        if(total>cap){try{await reader.cancel();}catch(e){}return null;}
        chunks.push(value);
      }
      const out=new Uint8Array(total);let off=0;
      chunks.forEach(c=>{out.set(c,off);off+=c.length;});
      return out;
    }catch(e){return null;}
  }
  /* other filters: only decode small encoded streams via pdf-lib */
  if(st.contents.length>4194304)return null;
  try{
    const decoded=PDFLib.decodePDFRawStream(st).decode();
    return decoded.length>cap?null:decoded;
  }catch(e){return null;}
}
async function contentStreams(){
  /* decoded content per page via pdf-lib (read-only copy) */
  const out=[];let budget=33554432,gap=false;
  try{
    const lib=await PDFLib.PDFDocument.load(S.bytes.slice(),{ignoreEncryption:true,updateMetadata:false});
    S._lib=lib;
    const pages=lib.getPages();
    for(const page of pages){
      let text='';
      try{
        let contents=page.node.Contents();
        const streams=[];
        if(contents){
          const looked=lib.context.lookup(contents);
          if(looked instanceof PDFLib.PDFArray){for(let i=0;i<looked.size();i++)streams.push(lib.context.lookup(looked.get(i)));}
          else streams.push(looked);
        }
        for(const st of streams){
          if(st instanceof PDFLib.PDFRawStream){
            const cap=Math.min(8388608,budget);
            const decoded=cap>0?await decodeCapped(st,cap):null;
            if(decoded===null){gap=true;continue;}
            budget-=decoded.length;
            text+=latin1(decoded)+'\n';
          }
        }
      }catch(e){gap=true;}
      out.push(text);
    }
  }catch(e){gap=true;}
  S._lib=null;
  if(gap&&!S.scanGaps.includes('page content streams'))S.scanGaps.push('page content streams');
  return out;
}
