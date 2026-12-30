
'use strict';
/* ---------- inline text editor ---------- */
let editorSize=12,editorColor=[0,0,0],editorBg=[1,1,1],editorFont='',editorBold=false,editorItalic=false;
document.querySelectorAll('#editorsizes button').forEach(b=>b.onclick=()=>{
  editorSize=parseInt(b.dataset.size,10);
  document.querySelectorAll('#editorsizes button').forEach(o=>o.classList.toggle('on',o===b));
  syncEditorPreview();
});
const SWATCHES=['#000000','#ffffff','#595959','#c81e1e','#1d4ed8','#15803d','#b45309','#7c3aed'];
SWATCHES.forEach(hex=>{
  const b=document.createElement('button');b.type='button';b.dataset.hex=hex;
  b.style.background=hex;b.title='Text colour '+hex;b.setAttribute('aria-label','Text colour '+hex);
  b.onclick=()=>{editorColor=hexRgb(hex);syncEditorPreview();};
  $('swatches').appendChild(b);
});
$('editorcustom').addEventListener('input',e=>{editorColor=hexRgb(e.target.value);syncEditorPreview();});
$('editorinput').addEventListener('input',syncEditorPreview);
function syncEditorPreview(){
  const pv=$('editorpreview');
  pv.style.background=rgbCss(editorBg);pv.style.color=rgbCss(editorColor);
  pv.style.font=fontCss(editorFont,Math.min(editorSize,22),editorBold,editorItalic);
  pv.textContent=$('editorinput').value||'Aa';
  document.querySelectorAll('#swatches button').forEach(o=>
    o.classList.toggle('on',o.dataset.hex===rgbHex(editorColor)));
  try{$('editorcustom').value=rgbHex(editorColor);}catch(e){}
}
function nearestItem(x,y){
  const pg=S.pages[S.page-1];if(!pg)return null;
  let best=null,bd=1e9;
  pg.items.forEach(it=>{
    if(!it.str.trim())return;
    const d=Math.hypot(it.x+it.w/2-x,it.baseline-y);
    if(d<bd){bd=d;best=it;}
  });
  return bd<=280?best:null;
}
function openEditor(ctx,value,cx,cy){
  editorCtx=ctx;
  $('editorlabel').textContent=ctx.coverBox?'Type the new word':ctx.type==='add'?'Add text':(ctx.type==='added'?'Edit added text':'Edit text — original is removed');
  $('editorinput').value=value;
  $('editordelete').style.display=ctx.type==='add'?'none':'';
  const showSizes=ctx.type==='add'||ctx.type==='added';
  $('editorsizes').classList.toggle('show',showSizes);
  /* Default colour/font/size match the document at this spot:
     editing inherits the original run; adding samples the background
     and borrows the nearest text's colour (contrast-checked). */
  if(ctx.type==='item'){
    const it=ctx.item;
    editorBg=sampleRingBg(it)||[1,1,1];
    editorColor=ensureVisible(it.color||sampleBoxTextColor(it,editorBg),editorBg);
    editorFont=it.font||'';editorBold=!!it.bold;editorItalic=!!it.italic;editorSize=it.size;
  }else if(ctx.type==='edit'){
    editorBg=ctx.ref.bg||sampleRingBg(ctx.ref)||[1,1,1];
    editorColor=ctx.ref.color?ctx.ref.color.slice():ensureVisible(null,editorBg);
    editorFont=ctx.ref.font||'';editorBold=!!ctx.ref.bold;editorItalic=!!ctx.ref.italic;editorSize=ctx.ref.size;
  }else if(ctx.type==='added'){
    editorBg=ctx.ref.bg||samplePointBg(ctx.ref.x,ctx.ref.baseline,ctx.ref.size)||[1,1,1];
    editorColor=ctx.ref.color?ctx.ref.color.slice():ensureVisible(null,editorBg);
    editorFont=ctx.ref.font||'';editorBold=!!ctx.ref.bold;editorItalic=!!ctx.ref.italic;editorSize=ctx.ref.size;
  }else{ /* add */
    const near=nearestItem(ctx.x,ctx.baseline);
    editorSize=ctx.sizeHint?clamp(Math.round(ctx.sizeHint),8,72)
      :(near?clamp(Math.round(near.size),9,36):12);
    editorBg=ctx.coverBox?(sampleRingBg(ctx.coverBox)||samplePointBg(ctx.x,ctx.baseline,editorSize)||[1,1,1])
      :(samplePointBg(ctx.x,ctx.baseline,editorSize)||[1,1,1]);
    /* covering a word: match its actual ink colour sampled from the page */
    const sampled=ctx.coverBox?sampleBoxTextColor(ctx.coverBox,editorBg):null;
    editorColor=ensureVisible(sampled||(near?near.color:null),editorBg);
    editorFont=near?(near.font||''):'';editorBold=near?!!near.bold:false;editorItalic=near?!!near.italic:false;
  }
  if(showSizes){
    document.querySelectorAll('#editorsizes button').forEach(o=>
      o.classList.toggle('on',parseInt(o.dataset.size,10)===editorSize));
  }
  ctx.initialColor=editorColor.slice();
  syncEditorPreview();
  const ed=$('editor');ed.classList.add('show');
  ed.style.left=clamp(cx-20,8,Math.max(8,window.innerWidth-ed.offsetWidth-8))+'px';
  ed.style.top=clamp(cy+14,8,Math.max(8,window.innerHeight-ed.offsetHeight-8))+'px';
  $('editorinput').focus();$('editorinput').select();
}
function closeEditor(){$('editor').classList.remove('show');editorCtx=null;}
$('editorcancel').onclick=()=>{
  const wasCover=editorCtx&&editorCtx.coverBox;closeEditor();
  if(wasCover)toast('Word covered — tap × on the box to uncover it, or drag over it again to retype');
};
$('editorinput').addEventListener('keydown',e=>{if(e.key==='Enter')$('editorsave').click();if(e.key==='Escape')closeEditor();});
$('editorsave').onclick=()=>{
  if(!editorCtx)return;const val=$('editorinput').value;const ctx=editorCtx;
  /* Never save invisible text: a hand-picked colour that matches the
     page is adjusted to a readable one (hue kept where possible). */
  let color=editorColor.slice();
  if(val.trim()&&contrast(color,editorBg)<1.6){
    color=ensureVisible(color,editorBg);
    toast('That colour was invisible on this page — adjusted so it can be read');
  }
  const bg=editorBg.slice(),font=editorFont,bold=editorBold,italic=editorItalic,size=editorSize;
  closeEditor();
  if(ctx.type==='item'){
    if(val===ctx.item.str&&ctx.initialColor&&rgbHex(color)===rgbHex(ctx.initialColor))return;
    pushUndo();
    S.edits=S.edits.filter(e=>!(e.page===S.page&&covers(e,ctx.item,0.6)));
    if(val.trim()===''){S.redactions.push(Object.assign({page:S.page,kind:'erase'},pad(ctx.item)));toast('Text deleted');}
    else{S.edits.push({page:S.page,x:ctx.item.x,y:ctx.item.y,w:ctx.item.w,h:ctx.item.h,
      baseline:ctx.item.baseline,size:ctx.item.size,font,bold,italic,color,bg,
      dx:ctx.item.dx,dy:ctx.item.dy,ox:ctx.item.ox,oy:ctx.item.oy,
      oldText:ctx.item.str,newText:val});
      toast('Text replaced — original removed from output');}
  }else if(ctx.type==='edit'){
    pushUndo();
    if(val.trim()===''){S.edits=S.edits.filter(e=>e!==ctx.ref);
      S.redactions.push(Object.assign({page:S.page,kind:'erase'},pad(ctx.ref)));toast('Text deleted');}
    else{ctx.ref.newText=val;ctx.ref.color=color;ctx.ref.bg=bg;toast('Text updated');}
  }else if(ctx.type==='add'){
    if(!val.trim()){toast('Nothing added — type some text first');return;}pushUndo();
    S.added.push({page:S.page,x:ctx.x,baseline:ctx.baseline,size,text:val,color,bg,font,bold,italic,coverId:ctx.coverId||null});
    toast(ctx.coverBox?'Word replaced — old word covered and removed from output':'Text added');
  }else if(ctx.type==='added'){
    pushUndo();
    if(val.trim()==='')S.added=S.added.filter(a=>a!==ctx.ref);
    else{ctx.ref.text=val;ctx.ref.size=size;ctx.ref.color=color;ctx.ref.bg=bg;
      ctx.ref.font=font;ctx.ref.bold=bold;ctx.ref.italic=italic;}
  }
  afterChange();
};
$('editordelete').onclick=()=>{
  if(!editorCtx)return;const ctx=editorCtx;closeEditor();pushUndo();
  if(ctx.type==='item')S.redactions.push(Object.assign({page:S.page,kind:'erase'},pad(ctx.item)));
  if(ctx.type==='edit'){S.edits=S.edits.filter(e=>e!==ctx.ref);
    S.redactions.push(Object.assign({page:S.page,kind:'erase'},pad(ctx.ref)));}
  if(ctx.type==='added')S.added=S.added.filter(a=>a!==ctx.ref);
  afterChange();toast('Deleted');
};

/* ---------- export: rebuild from scratch ----------
   Each page is re-rendered to an image with redactions/erasures/edits
   baked into the pixels, then assembled into a brand-new PDF.
   Original text objects, metadata, comments, attachments, scripts,
   form data and prior versions do not exist in the output at all.
   Edited/added/revealed text is drawn as real page content (selectable,
   present exactly once); the original wording is nowhere in the file. */
/* Canvas-space box for a PDF-space box, through the page viewport.
   This is the geometry fix: rotation, CropBox/MediaBox origin, and
   UserUnit are all in the viewport transform, so a redaction lands
   where the preview showed it on every page shape. */
function canvasBox(vp,box){
  const pts=[[box.x,box.y],[box.x+box.w,box.y],[box.x,box.y+box.h],[box.x+box.w,box.y+box.h]]
    .map(q=>vp.convertToViewportPoint(q[0],q[1]));
  const xs=pts.map(q=>q[0]),ys=pts.map(q=>q[1]);
  return{x:Math.min.apply(null,xs),y:Math.min.apply(null,ys),
         w:Math.max.apply(null,xs)-Math.min.apply(null,xs),
         h:Math.max.apply(null,ys)-Math.min.apply(null,ys)};
}
function sampleBg(ctx,canvas,box,vp){
  /* Median colour of the ring just outside the box (canvas coords),
     so a cover patch blends with the page. Returns [r,g,b] 0..1. */
  try{
    const cb=canvasBox(vp,box),off=4,px=[];
    const grab=(x,y)=>{
      const d=ctx.getImageData(clamp(Math.round(x),0,canvas.width-1),
                               clamp(Math.round(y),0,canvas.height-1),1,1).data;
      px.push([d[0],d[1],d[2]]);
    };
    const stepX=Math.max(6,cb.w/14),stepY=Math.max(6,cb.h/8);
    for(let x=cb.x-off;x<=cb.x+cb.w+off;x+=stepX){grab(x,cb.y-off);grab(x,cb.y+cb.h+off);}
    for(let y=cb.y;y<=cb.y+cb.h;y+=stepY){grab(cb.x-off,y);grab(cb.x+cb.w+off,y);}
    return medianColor(px)||[1,1,1];
  }catch(e){return[1,1,1];}
}
async function buildOutput(onProgress,qualityOverride){
  /* snapshot: keyboard paths can still mutate state during the build;
     output must match the state the gating decision was made on */
  const snap={redactions:S.redactions.slice(),edits:S.edits.slice(),
              added:S.added.slice(),removedBars:S.removedBars.slice(),
              highlights:S.highlights.slice(),stamps:S.stamps.slice()};
  const {PDFDocument,StandardFonts,rgb,degrees}=PDFLib;
  const out=await PDFDocument.create();
  const fonts={
    sans:[await out.embedFont(StandardFonts.Helvetica),await out.embedFont(StandardFonts.HelveticaBold),
          await out.embedFont(StandardFonts.HelveticaOblique),await out.embedFont(StandardFonts.HelveticaBoldOblique)],
    serif:[await out.embedFont(StandardFonts.TimesRoman),await out.embedFont(StandardFonts.TimesRomanBold),
           await out.embedFont(StandardFonts.TimesRomanItalic),await out.embedFont(StandardFonts.TimesRomanBoldItalic)],
    mono:[await out.embedFont(StandardFonts.Courier),await out.embedFont(StandardFonts.CourierBold),
          await out.embedFont(StandardFonts.CourierOblique),await out.embedFont(StandardFonts.CourierBoldOblique)]
  };
  const pickFont=(name,bold,italic)=>{
    const fam=fonts[fontFamily(name)];
    const n=(name||'').toLowerCase();
    const b=bold||n.includes('bold'),it=italic||n.includes('italic')||n.includes('oblique');
    return fam[(b?1:0)+(it?2:0)];};
  let stripped=0;
  const q={high:{s:1,j:0.92},balanced:{s:0.65,j:0.8},small:{s:0.42,j:0.62}}[qualityOverride||S.quality||'high'];
  const baseScale=(S.numPages>60?1.8:(S.numPages>25?2.2:3))*q.s;
  for(let p=1;p<=S.numPages;p++){
    if(onProgress)onProgress(p,S.numPages);
    const page=await S.doc.getPage(p);
    const pg=S.pages[p-1];
    /* pixel budget: a legal 14400pt page must not allocate gigapixels */
    const scale=Math.min(baseScale,Math.sqrt(16000000/Math.max(pg.w*pg.h,1)));
    const vp=page.getViewport({scale});
    const vp1=page.getViewport({scale:1});
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(vp.width));canvas.height=Math.max(1,Math.round(vp.height));
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);
    await page.render({canvasContext:ctx,viewport:vp,annotationMode:pdfjsLib.AnnotationMode.DISABLE}).promise;
    const rect=(box,fill)=>{const cb=canvasBox(vp,box);
      ctx.fillStyle=Array.isArray(fill)?rgbCss(fill):fill;
      ctx.fillRect(cb.x,cb.y,cb.w,cb.h);};
    /* annotation covers stay covered unless explicitly removed
       (content bars are already in the pixels; annotations are not,
       because export renders with annotations disabled) */
    pg.bars.filter(b=>b.annot&&!snap.removedBars.some(r=>r.page===p&&Math.abs(r.x-b.x)<1&&Math.abs(r.y-b.y)<1))
      .forEach(b=>rect(b,'#000000'));
    /* removed content bars: clear the bar area (revealed text drawn as real text below) */
    snap.removedBars.filter(b=>b.page===p&&!b.annot).forEach(b=>{
      if(!b.bg)b.bg=sampleBg(ctx,canvas,b,vp);
      rect(pad(b),b.bg);
    });
    /* edits: clear original wording from the pixels */
    snap.edits.filter(e=>e.page===p).forEach(e=>{
      if(!e.bg)e.bg=sampleBg(ctx,canvas,e,vp);
      rect(pad(e),e.bg);
    });
    /* highlights baked in, under redactions */
    snap.highlights.filter(r=>r.page===p).forEach(r=>{const cb=canvasBox(vp,r);
      ctx.fillStyle='rgba(250,204,21,0.45)';ctx.fillRect(cb.x,cb.y,cb.w,cb.h);});
    /* redactions / erasures baked in */
    snap.redactions.filter(r=>r.page===p).forEach(r=>rect(r,r.kind==='erase'?sampleBg(ctx,canvas,r,vp):'#000000'));
    const jpg=await new Promise(res=>canvas.toBlob(res,'image/jpeg',q.j));
    if(!jpg)throw new Error('page render failed');
    const img=await out.embedJpg(await jpg.arrayBuffer());
    const newPage=out.addPage([pg.w,pg.h]);
    try{newPage.node.delete(PDFLib.PDFName.of('Annots'));}catch(e){}
    newPage.drawImage(img,{x:0,y:0,width:pg.w,height:pg.h});
    /* Map a PDF-space point + text direction into output page space
       (viewport at scale 1, y flipped). Rotation/crop handled here. */
    const mapPoint=(x,y,dx,dy)=>{
      const a=vp1.convertToViewportPoint(x,y);
      const b=vp1.convertToViewportPoint(x+(dx||1)*10,y+(dy||0)*10);
      return{x:a[0],y:pg.h-a[1],
             angle:Math.atan2(-(b[1]-a[1]),b[0]-a[0])*180/Math.PI};
    };
    const draw=(text,x,baseline,size,fontName,color,bold,italic,dx,dy)=>{
      if(!text)return;
      const font=pickFont(fontName,bold,italic);
      let t=text;
      try{font.encodeText(t);}catch(e){
        const kept=t.replace(/[^\x20-\x7E\xA0-\xFF]/g,'');
        stripped+=t.length-kept.length;t=kept;
      }
      if(!t)return;
      const c=color||[0,0,0],m=mapPoint(x,baseline,dx,dy);
      try{newPage.drawText(t,{x:m.x,y:m.y,size:Math.max(size,4),font,
        rotate:degrees(m.angle),
        color:rgb(clamp(c[0],0,1),clamp(c[1],0,1),clamp(c[2],0,1))});}catch(e){stripped+=t.length;}
    };
    /* only segments no redaction/erasure covers are drawn */
    snap.edits.filter(e=>e.page===p).forEach(e=>
      uncoveredSegments(editRun(e),snap.redactions).forEach(seg=>{
        const along=seg.along||0;
        draw(seg.text,(e.ox===undefined?seg.x:e.ox+(e.dx||1)*along),
             (e.oy===undefined?e.baseline:e.oy+(e.dy||0)*along),
             e.size,e.font,e.color||ensureVisible(null,e.bg||[1,1,1]),e.bold,e.italic,e.dx||1,e.dy||0);
      }));
    /* placed signatures / images: real embedded PNGs in the output.
       A redaction over one is baked into the page image beneath, so
       skip any stamp a redaction/erasure mostly covers. */
    for(const st of snap.stamps.filter(r=>r.page===p)){
      if(snap.redactions.some(r=>r.page===p&&overlap(r,st)>0))continue; /* any touch: stamp stays out, matching preview */
      try{
        const b64=st.png.split(',')[1];const bin=atob(b64);
        const bytes=new Uint8Array(bin.length);
        for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
        const im=st.png.startsWith('data:image/jpeg')
          ?await out.embedJpg(bytes):await out.embedPng(bytes);
        const a=vp1.convertToViewportPoint(st.x,st.y);
        const b=vp1.convertToViewportPoint(st.x+st.w,st.y+st.h);
        newPage.drawImage(im,{x:Math.min(a[0],b[0]),y:pg.h-Math.max(a[1],b[1]),
          width:Math.abs(b[0]-a[0]),height:Math.abs(b[1]-a[1])});
      }catch(e){stripped++;}
    }
    snap.added.filter(a=>a.page===p).forEach(a=>
      uncoveredSegments(addedRun(a),snap.redactions).forEach(seg=>
        draw(seg.text,seg.x,a.baseline,a.size,a.font,a.color||[0,0,0],a.bold,a.italic,1,0)));
    /* annotation bars: original text is already in the pixels once the
       annotation is dropped, so only content bars need text redrawn */
    snap.removedBars.filter(b=>b.page===p&&!b.annot).forEach(b=>(b.under||[]).forEach(it=>{
      uncoveredSegments(itemRun(it,p),snap.redactions).forEach(seg=>{
        draw(seg.text,it.ox+it.dx*seg.along,it.oy+it.dy*seg.along,it.size,it.font,
             ensureVisible(it.color,b.bg||[1,1,1]),it.bold,it.italic,it.dx,it.dy);
      });
    }));
  }
  out.setTitle('');out.setAuthor('');out.setSubject('');out.setKeywords([]);
  out.setCreator('');out.setProducer('');
  /* no export-time leak in metadata */
  out.setCreationDate(new Date(0));out.setModificationDate(new Date(0));
  return{bytes:await out.save({useObjectStreams:false}),stripped};
}
function download(bytes,name){
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
  const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),4000);
}
function baseName(){return S.fileName.replace(/\.pdf$/i,'')||'document';}

/* Re-scan the actual output bytes before claiming anything. Same
   sensitive-pattern set as the pre-scan; raw markers; metadata;
   page count. It cannot see pixels — visible content on scanned /
   image pages is gated separately in makeSafe, never called safe. */
async function rescan(bytes){
  const issues=[];
  const raw=rawScan(bytes);
  if(raw.js||raw.openAction||raw.aa||raw.launch)issues.push('script/action');
  if(raw.embedded)issues.push('embedded file');
  if(raw.annots)issues.push('annotations');
  if(raw.acroForm||raw.xfa)issues.push('form data');
  if(raw.layers)issues.push('layers');
  if(raw.incremental)issues.push('old versions');
  if(raw.metadata)issues.push('XMP metadata');
  if(raw.encrypt)issues.push('encryption');
  if(raw.sig)issues.push('signature');
  if(raw.richMedia)issues.push('embedded media');
  let text='',joinedText='';
  try{
    const task=pdfjsLib.getDocument({data:bytes.slice(),isEvalSupported:false,
      enableXfa:false,maxImageSize:16777216,canvasMaxAreaInBytes:67108864});
    const doc=await task.promise;
    if(doc.numPages!==S.numPages)issues.push('page count changed');
    const md=await doc.getMetadata();const info=md.info||{};
    ['Title','Author','Subject','Keywords','Creator','Producer'].forEach(k=>{
      if(info[k]&&String(info[k]).trim())issues.push('metadata: '+k);});
    const pageTexts=[];
    for(let p=1;p<=doc.numPages;p++){
      const tc=await (await doc.getPage(p)).getTextContent();
      pageTexts.push(tc.items.map(i=>i.str||'').join(' '));
    }
    text=pageTexts.join(' ');
    /* also directly concatenated, so a value split across the page
       break in edited/added text is caught here as in the pre-scan */
    joinedText=pageTexts.join('');
    try{task.destroy();}catch(e){}
  }catch(e){issues.push('output unreadable');}
  SENSITIVE.forEach(pat=>{
    [text,joinedText].forEach(t=>{
      if(!t||(pat.needs&&!t.includes(pat.needs)))return;
      pat.re.lastIndex=0;let mm,guard=0;
      while((mm=pat.re.exec(t))!==null&&guard++<2000){
        if(mm[0].length===0){pat.re.lastIndex++;continue;}
        if(pat.onlyIfCheck&&pat.check&&!pat.check(mm[0]))continue;
        if(pat.noDigitAdjacency&&(/\d ?$/.test(t.slice(0,mm.index))
            ||/^ ?\d/.test(t.slice(mm.index+mm[0].length))))continue;
        const msg='sensitive-looking text still readable: '+pat.label;
        if(!issues.includes(msg))issues.push(msg);
        break;
      }
    });
  });
  return{issues,text};
}
function setBusyUI(busy){
  document.body.classList.toggle('busy',busy);
  $('safebtn').disabled=busy;$('exportbtn').disabled=busy;
}
async function makeSafe(force){
  if(!S.doc||S.busy)return;
  refreshFindings();renderFindings();updateVerdict();
  const sens=S.findings.filter(f=>f.kind==='sensitive'&&!isCovered(f));
  const revealed=S.removedBars.reduce((a,b)=>a+(b.under||[]).filter(it=>
    !S.redactions.some(r=>r.page===b.page&&covers(r,it,0.95))).length,0);
  if(!force&&(sens.length||revealed)){
    const parts=[];
    if(sens.length)parts.push(sens.length+' sensitive item'+(sens.length>1?'s':'')+' still visible');
    if(revealed)parts.push('text under removed covers will be readable');
    banner('Not safe yet — '+parts.join('; ')+'.','warn',[
      {label:'Redact all, then download',primary:true,fn:()=>{pushUndo();
        sens.forEach(f=>(f.boxes||[f.bbox]).forEach(bx=>
          S.redactions.push(Object.assign({page:bx.page||f.page,kind:'black'},pad(bx)))));
        S.removedBars.forEach(b=>(b.under||[]).forEach(it=>{
          if(!S.redactions.some(r=>r.page===b.page&&covers(r,it,0.95)))
            S.redactions.push(Object.assign({page:b.page,kind:'black'},pad(it)));
        }));
        afterChange();makeSafe(false);}},
      {label:'Download anyway',fn:()=>makeSafe(true)}
    ]);
    return;
  }
  S.busy=true;setBusyUI(true);
  $('safebtn').textContent='Building safe copy…';
  try{
    const{bytes,stripped}=await buildOutput((p,n)=>{$('safebtn').textContent='Building page '+p+' of '+n+'…';},'high'); /* safe copy always high quality */
    $('safebtn').textContent='Re-scanning output…';
    const check=await rescan(bytes);
    const forcedRisk=force&&(sens.length||revealed);
    const unchecked=uncheckedPages();
    const incomplete=S.scanIncomplete||S.scanGaps.length>0;
    const stripNote=stripped?' ('+stripped+' character'+(stripped>1?'s':'')
      +' could not be drawn in the output font and were dropped)':'';
    if(check.issues.length&&!force){
      /* do not auto-download a failed re-scan under a safe name */
      S.safeVerdict='Check output';
      banner('Re-scan found problems ('+check.issues.join('; ')+') — not downloaded.'+stripNote,'bad',[
        {label:'Download anyway (unverified)',fn:()=>download(bytes,baseName()+'-unverified.pdf')}]);
    }else if(forcedRisk||check.issues.length){
      download(bytes,baseName()+'-unverified.pdf');
      S.safeVerdict='Check output';
      banner('Downloaded unverified — not verified safe.'+stripNote,'warn');
    }else if(unchecked.length||incomplete){
      download(bytes,baseName()+'-unverified.pdf');
      S.safeVerdict='Not fully checked';
      banner('Downloaded — not fully checked. '
        +(unchecked.length?'Page'+(unchecked.length>1?'s ':' ')+unchecked.join(', ')
          +(unchecked.length>1?' contain':' contains')+' visible content that was not text-checked. ':'')
        +(incomplete?'Some scan checks could not run. ':'')
        +'Eyeball every page before sending.'+stripNote,'warn');
    }else{
      download(bytes,baseName()+'-safe.pdf');
      S.safeVerdict='Safe to send';
      banner('Safe to send — rebuilt, re-scanned, nothing found by the checks in Details.'+stripNote,'good');
    }
    updateVerdict();
  }catch(e){banner('Could not build the safe copy. Try fewer pages or a smaller file.','bad');}
  finally{S.busy=false;setBusyUI(false);$('safebtn').textContent='Make safe to send';}
}
$('safebtn').onclick=()=>makeSafe(false);
$('exportbtn').onclick=async()=>{
  if(!S.doc||S.busy)return;S.busy=true;setBusyUI(true);
  $('exportbtn').textContent='Building…';
  try{
    const{bytes,stripped}=await buildOutput((p,n)=>{$('exportbtn').textContent='Building page '+p+' of '+n+'…';});
    download(bytes,baseName()+'-edited.pdf');
    const sens=S.findings.filter(f=>f.kind==='sensitive'&&!isCovered(f)).length;
    toast('Edited PDF downloaded — edits baked in'
      +(sens?'. '+sens+' sensitive item'+(sens>1?'s':'')+' still visible — use Make safe to send':'')
      +(stripped?'. '+stripped+' character'+(stripped>1?'s':'')+' dropped (output font)':''));
  }catch(e){banner('Could not build the edited PDF.','bad');}
  finally{S.busy=false;setBusyUI(false);$('exportbtn').textContent='Download';}
};
let lastW=window.innerWidth,resizeT=null;
window.addEventListener('resize',()=>{
  if(!S.doc||window.innerWidth===lastW)return; /* ignore mobile URL-bar height changes */
  lastW=window.innerWidth;
  clearTimeout(resizeT);resizeT=setTimeout(()=>showPage(S.page,true),180);
});
