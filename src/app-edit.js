
'use strict';
/* ---------- page rendering + overlay ---------- */
async function showPage(n,fit){
  if(!S.doc)return;
  S.page=clamp(n,1,S.numPages);
  $('pagenum').value=S.page;
  const page=await S.doc.getPage(S.page);
  const base=page.getViewport({scale:1});
  if(fit){
    const stageW=$('stage').clientWidth-28;
    S.fitScale=clamp(stageW/base.width,0.25,2.2);S.zoom=1;
  }
  let scale=S.fitScale*S.zoom;
  const dpr=Math.min(window.devicePixelRatio||1,2);
  /* canvas pixel budget incl. DPR: huge pages / deep zoom must not OOM */
  scale=Math.min(scale,Math.sqrt(12000000/Math.max(base.width*base.height*dpr*dpr,1)));
  viewport=page.getViewport({scale});
  const canvas=$('pagecanvas');
  canvas.width=Math.round(viewport.width*dpr);canvas.height=Math.round(viewport.height*dpr);
  canvas.style.width=viewport.width+'px';canvas.style.height=viewport.height+'px';
  $('pagewrap').style.width=viewport.width+'px';$('pagewrap').style.height=viewport.height+'px';
  const ctx=canvas.getContext('2d');
  ctx.setTransform(dpr,0,0,dpr,0,0);
  if(renderTask){try{renderTask.cancel();}catch(e){}}
  renderTask=page.render({canvasContext:ctx,viewport,
    annotationMode:S.annotBarsRemoved?pdfjsLib.AnnotationMode.DISABLE:pdfjsLib.AnnotationMode.ENABLE});
  try{await renderTask.promise;}catch(e){
    if(e&&e.name==='RenderingCancelledException')return;
    banner('That page could not be displayed. Try another page, or reopen the file.','bad');return;
  }
  renderOverlay();
  $('prev').disabled=S.page<=1;$('next').disabled=S.page>=S.numPages;
  document.querySelectorAll('#thumbs button').forEach((b,i)=>b.classList.toggle('on',i===S.page-1));
}
function toView(box){ /* pdf box -> css px rect */
  const p1=viewport.convertToViewportPoint(box.x,box.y);
  const p2=viewport.convertToViewportPoint(box.x+box.w,box.y+box.h);
  return{left:Math.min(p1[0],p2[0]),top:Math.min(p1[1],p2[1]),
         width:Math.abs(p2[0]-p1[0]),height:Math.abs(p2[1]-p1[1])};
}
function place(el,box){const v=toView(box);el.style.left=v.left+'px';el.style.top=v.top+'px';el.style.width=v.width+'px';el.style.height=v.height+'px';return v;}
function fontCss(name,sizePx,bold,italic){
  const n=(name||'').toLowerCase();
  const fam={mono:'ui-monospace,monospace',serif:'Georgia,serif',
             sans:'Helvetica,Arial,sans-serif'}[fontFamily(name)];
  const b=bold||n.includes('bold'),it=italic||n.includes('italic')||n.includes('oblique');
  return (it?'italic ':'')+(b?'700 ':'400 ')+sizePx+'px '+fam;
}
/* Sample the rendered page canvas (current page only).
   Background = median of the ring just outside a box, so the text inside
   the box never pollutes it. Text colour = median of the core pixels
   farthest from that background (fallback when the operator list had no
   usable fill colour, e.g. patterns). */
function canvasPixels(){
  const canvas=$('pagecanvas');
  if(!canvas.width||!viewport)return null;
  try{return{canvas,ctx:canvas.getContext('2d'),k:canvas.width/viewport.width};}catch(e){return null;}
}
function sampleRingBg(box){
  const s=canvasPixels();if(!s)return null;
  const v=toView(box),px=[],off=4;
  const grab=(vx,vy)=>{
    const x=clamp(Math.round(vx*s.k),0,s.canvas.width-1),y=clamp(Math.round(vy*s.k),0,s.canvas.height-1);
    try{const d=s.ctx.getImageData(x,y,1,1).data;px.push([d[0],d[1],d[2]]);}catch(e){}
  };
  const stepX=Math.max(6,v.width/14),stepY=Math.max(6,v.height/8);
  for(let x=v.left-off;x<=v.left+v.width+off;x+=stepX){grab(x,v.top-off);grab(x,v.top+v.height+off);}
  for(let y=v.top;y<=v.top+v.height;y+=stepY){grab(v.left-off,y);grab(v.left+v.width+off,y);}
  return medianColor(px);
}
function sampleBoxTextColor(box,bg){
  const s=canvasPixels();if(!s||!bg)return null;
  const v=toView(box),bg255=bg.map(c=>c*255),px=[];
  const stepX=Math.max(1.5,v.width/90),stepY=Math.max(1.5,v.height/26);
  let data;
  try{
    const x0=clamp(Math.floor(v.left*s.k),0,s.canvas.width-1),y0=clamp(Math.floor(v.top*s.k),0,s.canvas.height-1);
    const w=clamp(Math.ceil(v.width*s.k),1,s.canvas.width-x0),h=clamp(Math.ceil(v.height*s.k),1,s.canvas.height-y0);
    data=s.ctx.getImageData(x0,y0,w,h);
    for(let yy=0;yy<h;yy+=Math.max(1,Math.round(stepY*s.k)))
      for(let xx=0;xx<w;xx+=Math.max(1,Math.round(stepX*s.k))){
        const o=(yy*w+xx)*4,pxl=[data.data[o],data.data[o+1],data.data[o+2]];
        const dist=Math.hypot(pxl[0]-bg255[0],pxl[1]-bg255[1],pxl[2]-bg255[2]);
        px.push({pxl,dist});
      }
  }catch(e){return null;}
  if(!px.length)return null;
  const max=Math.max.apply(null,px.map(p=>p.dist));
  if(max<45)return null; /* nothing stands out from the background */
  return medianColor(px.filter(p=>p.dist>=max*0.72).map(p=>p.pxl));
}
function samplePointBg(x,baseline,size){
  /* patch where the new text will sit, plus its ring */
  const box={x:x-3,y:baseline-size*0.28,w:Math.max(size*2.2,26),h:size*1.3};
  const ring=sampleRingBg(box);
  const s=canvasPixels();if(!s)return ring;
  const v=toView(box),px=[];
  try{
    const x0=clamp(Math.floor(v.left*s.k),0,s.canvas.width-1),y0=clamp(Math.floor(v.top*s.k),0,s.canvas.height-1);
    const w=clamp(Math.ceil(v.width*s.k),1,s.canvas.width-x0),h=clamp(Math.ceil(v.height*s.k),1,s.canvas.height-y0);
    const data=s.ctx.getImageData(x0,y0,w,h);
    for(let yy=0;yy<h;yy+=3)for(let xx=0;xx<w;xx+=3){
      const o=(yy*w+xx)*4;px.push([data.data[o],data.data[o+1],data.data[o+2]]);
    }
  }catch(e){}
  return medianColor(px)||ring;
}
function renderOverlay(){
  const ov=$('overlay');if(!viewport||!S.doc)return;
  ov.querySelectorAll(':scope > *:not(#dragrect)').forEach(e=>e.remove());
  ov.className=(S.mode==='redact'||S.mode==='erase'||S.mode==='highlight')?'drawing':(S.mode==='scroll'?'scrolling':(S.coverArm?'coverarm':''));
  updatePageNotice();
  const pg=S.pages[S.page-1];if(!pg)return;
  const scale=S.fitScale*S.zoom;
  /* removed black bars: show revealed text */
  S.removedBars.filter(b=>b.page===S.page&&!b.annot).forEach(b=>{
    if(!b.bg)b.bg=sampleRingBg(b)||[1,1,1];
    /* clear the whole bar, exactly as export does */
    const cover=document.createElement('div');cover.className='box';place(cover,pad(b));
    cover.style.background=rgbCss(b.bg);ov.appendChild(cover);
    (b.under||[]).forEach(it=>{
      /* only the segments no redaction covers — a word redacted out of
         revealed text is not drawn at all */
      uncoveredSegments(itemRun(it,b.page)).forEach(seg=>{
        const d=document.createElement('div');d.className='box reveal';
        place(d,runSubstringBox(itemRun(it,b.page),seg.start,seg.text.length));
        d.style.font=fontCss(it.font,it.size*scale,it.bold,it.italic);d.style.lineHeight=(it.h*scale)+'px';
        d.style.color=rgbCss(ensureVisible(it.color,b.bg));
        d.textContent=seg.text;ov.appendChild(d);
      });
    });
    if(!(b.under||[]).length){const d=document.createElement('div');d.className='box erase';place(d,b);ov.appendChild(d);}
  });
  /* text edits: cover patch + only the segments no redaction covers */
  S.edits.filter(e=>e.page===S.page).forEach(e=>{
    if(!e.bg)e.bg=sampleRingBg(e)||[1,1,1];
    if(!e.color)e.color=ensureVisible(null,e.bg);
    const open=ev=>{if(S.mode!=='edit'&&S.mode!=='add')return;
      ev.stopPropagation();openEditor({type:'edit',ref:e},e.newText,ev.clientX,ev.clientY);};
    const cover=document.createElement('div');cover.className='box editcover';place(cover,pad(e));
    cover.style.background=rgbCss(e.bg);cover.title='Tap to edit again';cover.onclick=open;
    ov.appendChild(cover);
    uncoveredSegments(editRun(e)).forEach(seg=>{
      const d=document.createElement('div');d.className='box editcover';
      place(d,{x:seg.x,y:e.y,w:Math.max(measureW(seg.text,e.font,e.size,e.bold,e.italic),2),h:e.h});
      d.style.font=fontCss(e.font,e.size*scale,e.bold,e.italic);d.style.lineHeight=(e.h*scale)+'px';
      d.style.color=rgbCss(e.color);
      if(e.dx!==undefined&&(e.dx!==1||e.dy)){
        const p1=viewport.convertToViewportPoint(e.ox,e.oy);
        const p2=viewport.convertToViewportPoint(e.ox+e.dx*10,e.oy+e.dy*10);
        d.style.transform='rotate('+(Math.atan2(p2[1]-p1[1],p2[0]-p1[0])*180/Math.PI)+'deg)';
        d.style.transformOrigin='0 50%';
      }
      d.textContent=seg.text;d.title='Tap to edit again';d.onclick=open;
      ov.appendChild(d);
    });
  });
  /* added text: only the segments no redaction covers */
  S.added.filter(a=>a.page===S.page).forEach(a=>{
    uncoveredSegments(addedRun(a)).forEach(seg=>{
      const d=document.createElement('div');d.className='box added';
      const p=viewport.convertToViewportPoint(seg.x,a.baseline);
      d.style.left=p[0]+'px';d.style.top=(p[1]-a.size*scale)+'px';
      d.style.font=fontCss(a.font,a.size*scale,a.bold,a.italic);
      d.style.color=rgbCss(a.color||[0,0,0]);d.textContent=seg.text;
      d.title='Click to edit';
      d.onclick=ev=>{if(S.mode!=='edit'&&S.mode!=='add')return;
        ev.stopPropagation();openEditor({type:'added',ref:a},a.text,ev.clientX,ev.clientY);};
      ov.appendChild(d);
    });
  });
  /* highlights (baked into export pixels, under any redaction) */
  S.highlights.filter(r=>r.page===S.page).forEach(r=>{
    const d=document.createElement('div');d.className='box highlight';place(d,r);
    const x=document.createElement('button');x.type='button';x.className='x';x.title='Remove this highlight';
    const sp=document.createElement('span');sp.textContent='×';x.appendChild(sp);
    x.onclick=ev=>{ev.stopPropagation();pushUndo();S.highlights=S.highlights.filter(o=>o!==r);afterChange();};
    d.appendChild(x);ov.appendChild(d);
  });
  /* placed signatures / images */
  S.stamps.filter(r=>r.page===S.page).forEach(r=>{
    const d=document.createElement('div');d.className='box stamp';place(d,r);
    const im=document.createElement('img');im.src=r.png;im.alt=r.kind==='signature'?'Placed signature':'Placed image';
    d.appendChild(im);
    const x=document.createElement('button');x.type='button';x.className='x';x.title='Remove this '+(r.kind==='signature'?'signature':'image');
    const sp=document.createElement('span');sp.textContent='×';x.appendChild(sp);
    x.onclick=ev=>{ev.stopPropagation();pushUndo();S.stamps=S.stamps.filter(o=>o!==r);afterChange();};
    d.appendChild(x);ov.appendChild(d);
  });
  /* redactions / erasures */
  S.redactions.filter(r=>r.page===S.page).forEach(r=>{
    const d=document.createElement('div');d.className='box '+(r.kind==='erase'?'erase':'black');place(d,r);
    /* an erasure blends with the page behind it (dark pages included),
       matching what export bakes in */
    if(r.kind==='erase'){if(!r.bg)r.bg=sampleRingBg(r)||[1,1,1];d.style.background=rgbCss(r.bg);}
    const x=document.createElement('button');x.type='button';x.className='x';x.title='Remove this '+(r.kind==='erase'?'erasure':'redaction');
    const sp=document.createElement('span');sp.textContent='×';x.appendChild(sp);
    x.onclick=ev=>{ev.stopPropagation();pushUndo();S.redactions=S.redactions.filter(o=>o!==r);afterChange();};
    d.appendChild(x);ov.appendChild(d);
  });
  /* highlight from finding */
  if(S.highlight&&S.highlight.page===S.page){
    const d=document.createElement('div');d.className='hl';place(d,pad(S.highlight));ov.appendChild(d);
    setTimeout(()=>{if(S.highlight){S.highlight=null;renderOverlay();}},2600);
  }
  /* clickable text in edit mode */
  if(S.mode==='edit'){
    pg.items.filter(i=>i.str.trim()).slice(0,3000).forEach(it=>{
      if(S.edits.some(e=>e.page===S.page&&covers(e,it,0.6)))return;
      if(S.redactions.some(r=>r.page===S.page&&covers(r,it,0.6)))return;
      const b=document.createElement('button');b.type='button';b.className='hot';
      const v=place(b,it);
      /* phone-sized tap target even when the text itself is tiny */
      if(v.height<30){b.style.top=(v.top-(30-v.height)/2)+'px';b.style.height='30px';}
      if(v.width<26){b.style.left=(v.left-(26-v.width)/2)+'px';b.style.width='26px';}
      b.title='Edit: '+it.str.slice(0,60);b.setAttribute('aria-label','Edit text: '+it.str.slice(0,60));
      b.onclick=ev=>{ev.stopPropagation();
        const hit=nearestEditableItem(ev.clientX,ev.clientY)||it;
        openEditor({type:'item',item:hit},hit.str,ev.clientX,ev.clientY);};
      ov.appendChild(b);
    });
  }
}
/* pager / zoom / thumbs */
$('prev').onclick=()=>{if(S.page>1)showPage(S.page-1);};
$('next').onclick=()=>{if(S.page<S.numPages)showPage(S.page+1);};
$('pagenum').onchange=e=>showPage(parseInt(e.target.value,10)||1);
$('zoomin').onclick=()=>{S.zoom=clamp(S.zoom*1.3,0.3,6);showPage(S.page);};
$('zoomout').onclick=()=>{S.zoom=clamp(S.zoom/1.3,0.3,6);showPage(S.page);};
$('fitbtn').onclick=()=>{showPage(S.page,true);toast('Page fitted to width');};
document.addEventListener('keydown',e=>{
  if(!S.doc||/INPUT|TEXTAREA|BUTTON|SELECT|A/.test(document.activeElement.tagName))return;
  if(e.key==='ArrowRight')showPage(S.page+1);
  if(e.key==='ArrowLeft')showPage(S.page-1);
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();e.shiftKey?$('redo').click():$('undo').click();}
});
let thumbsToken=0;
async function buildThumbs(){
  const token=++thumbsToken,doc=S.doc;
  const t=$('thumbs');t.textContent='';
  const n=Math.min(S.numPages,60);
  for(let p=1;p<=n;p++){
    if(token!==thumbsToken||S.doc!==doc)return; /* newer document took over */
    const b=document.createElement('button');b.type='button';b.title='Page '+p;
    b.setAttribute('aria-label','Go to page '+p);
    const c=document.createElement('canvas');b.appendChild(c);
    const pn=document.createElement('span');pn.className='pnum';pn.textContent=p;b.appendChild(pn);t.appendChild(b);
    b.onclick=()=>showPage(p);
    try{
      const page=await S.doc.getPage(p);const b1=page.getViewport({scale:1});
      const vp=page.getViewport({scale:Math.min(84/b1.width,120/b1.height)});
      c.width=vp.width;c.height=vp.height;c.style.width=vp.width+'px';c.style.height=vp.height+'px';
      await page.render({canvasContext:c.getContext('2d'),viewport:vp,annotationMode:pdfjsLib.AnnotationMode.DISABLE}).promise;
    }catch(e){}
  }
}
let thumbsBuilt=false;
$('thumbbtn').onclick=async()=>{
  const t=$('thumbs');const showing=t.classList.toggle('show');
  if(showing&&!thumbsBuilt){thumbsBuilt=true;
    toast(S.numPages>60?'Loading previews — first 60 pages':'Loading page previews…');
    await buildThumbs();}
  if(showing)document.querySelectorAll('#thumbs button').forEach((b,i)=>b.classList.toggle('on',i===S.page-1));
  showPage(S.page,true); /* refit for rail width change */
};

/* ---------- tools ---------- */
document.querySelectorAll('[data-mode]').forEach(b=>{
  b.setAttribute('aria-pressed',b.classList.contains('on')?'true':'false');
  b.onclick=()=>{
  S.mode=b.dataset.mode;S.coverArm=false;
  document.querySelectorAll('[data-mode]').forEach(o=>{
    o.classList.toggle('on',o===b);
    o.setAttribute('aria-pressed',o===b?'true':'false');});
  if(S.mode==='erase'||S.mode==='redact'||S.mode==='scroll')$('searchbtn').textContent=S.mode==='erase'?'Erase all':'Redact all';
  renderOverlay();
  if(window.__suppressModeToast)return;
  toast(S.mode==='edit'&&pageNoText()
    ?'No editable text on this page — drag over a word to cover & retype it'
    :{edit:'Click any text to edit it',redact:'Drag over an area to redact it',erase:'Drag over an area to erase it',add:'Click on the page to add text',highlight:'Drag over an area to highlight it',scroll:'Swipe on the page to scroll — tap Redact or Erase to draw',sign:'Tap the page to place your signature',image:'Tap the page to place the image'}[S.mode]);
  };
});
/* Touch devices land in Scroll: the drawing overlay covers the whole
   page with touch-action:none, so landing in Redact made the PDF
   impossible to scroll on a phone. Desktop keeps Redact. */
if(matchMedia('(pointer:coarse)').matches)setMode('scroll',true);
/* The editable text run nearest a screen point (distance to its box,
   in CSS px). Expanded tap targets can overlap neighbouring lines, so
   clicks resolve to the closest run instead of whichever target is on
   top; a click just beside a word still opens it. */
function nearestEditableItem(clientX,clientY){
  const pg=S.pages[S.page-1];if(!pg||!viewport)return null;
  const r=$('overlay').getBoundingClientRect();
  const vx=clientX-r.left,vy=clientY-r.top;
  let best=null,bd=1e9;
  pg.items.forEach(it=>{
    if(!it.str.trim())return;
    if(S.edits.some(e=>e.page===S.page&&covers(e,it,0.6)))return;
    if(S.redactions.some(x=>x.page===S.page&&covers(x,it,0.6)))return;
    const v=toView(it);
    const dx=Math.max(v.left-vx,0,vx-(v.left+v.width));
    const dy=Math.max(v.top-vy,0,vy-(v.top+v.height));
    const d=Math.hypot(dx,dy);
    if(d<bd){bd=d;best=it;}
  });
  return bd<=24?best:null;
}
/* Cover & retype: erase the dragged area (baked into the output, the
   original pixels/wording gone) and open the editor to type the
   replacement over it, sized and coloured from the covered word.
   This is how a word on a scanned/image page gets changed. */
function coverRetype(box,clientX,clientY){
  pushUndo();
  const coverId='c'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
  /* pad a touch so letter edges/descenders are fully covered */
  S.redactions.push({page:S.page,kind:'erase',coverFor:coverId,
    x:box.x-1.5,y:box.y-1.5,w:box.w+3,h:box.h+3});
  afterChange();
  openEditor({type:'add',x:box.x,baseline:box.y+box.h*0.22,coverId,
    sizeHint:clamp(box.h*0.78,8,72),coverBox:box},'',clientX,clientY);
  toast('Covered — type the new word, then Save');
}
function overlayPoint(e){
  if(!viewport)return{vx:0,vy:0,x:0,y:0};
  const r=$('overlay').getBoundingClientRect();
  const vx=clamp(e.clientX-r.left,0,r.width),vy=clamp(e.clientY-r.top,0,r.height);
  const pdf=viewport.convertToPdfPoint(vx,vy);
  return{vx,vy,x:pdf[0],y:pdf[1]};
}
let dragStart=null,editStart=null,activePointer=null;
$('overlay').addEventListener('pointerdown',e=>{
  if(S.mode==='scroll')return; /* native touch pan scrolls the stage */
  if(activePointer!==null)return; /* second finger / pinch must not hijack a drag */
  if(!S.doc||e.target.closest('button'))return;
  activePointer=e.pointerId;
  if(S.mode==='edit'){
    if(e.target.closest('.added,.editcover'))return; /* tap edited/added text to edit it */
    editStart=Object.assign(overlayPoint(e),{clientX:e.clientX,clientY:e.clientY,
      onBox:!!e.target.closest('.box.black,.box.erase')});
    try{$('overlay').setPointerCapture(e.pointerId);}catch(err){}
    return;
  }
  const pt=overlayPoint(e);
  if(S.mode==='add'){
    if(e.target.closest('.added,.editcover'))return; /* tap existing text to edit it */
    openEditor({type:'add',x:pt.x,baseline:pt.y},'',e.clientX,e.clientY);return;
  }
  if(S.mode==='sign'||S.mode==='image'){
    if(!S.pendingStamp){toast(S.mode==='sign'?'Draw or type a signature first (Sign button)':'Pick an image first (Add image)');return;}
    const p=overlayPoint(e),st=S.pendingStamp;
    const w=st.kind==='signature'?190:Math.min(240,st.w||240),h=w*(st.h/st.w||0.35);
    pushUndo();
    const pg=S.pages[S.page-1]||{w:612,h:792};
    S.stamps.push({page:S.page,kind:st.kind,png:st.png,
      x:clamp(p.x,0,Math.max(0,pg.w-w)),y:clamp(p.y-h,0,Math.max(0,pg.h-h)),w,h});
    S.pendingStamp=null;afterChange();
    toast(st.kind==='signature'?'Signature placed — visual only, not a cryptographic digital signature':'Image placed');
    setMode('edit');return;
  }
  /* redact/erase/highlight: drags may start over edited/added text too */
  if(S.mode==='redact'||S.mode==='erase'||S.mode==='highlight'){
    dragStart=pt;$('overlay').setPointerCapture(e.pointerId);
    const d=$('dragrect');d.style.display='block';
    d.style.left=pt.vx+'px';d.style.top=pt.vy+'px';d.style.width='0';d.style.height='0';
  }
});
$('overlay').addEventListener('pointermove',e=>{
  if(e.pointerId!==activePointer)return;
  if(editStart){
    const pt=overlayPoint(e),d=$('dragrect');
    if(Math.abs(pt.vx-editStart.vx)>6||Math.abs(pt.vy-editStart.vy)>6){
      d.style.display='block';
      d.style.left=Math.min(pt.vx,editStart.vx)+'px';d.style.top=Math.min(pt.vy,editStart.vy)+'px';
      d.style.width=Math.abs(pt.vx-editStart.vx)+'px';d.style.height=Math.abs(pt.vy-editStart.vy)+'px';
    }
    return;
  }
  if(!dragStart)return;const pt=overlayPoint(e),d=$('dragrect');
  d.style.left=Math.min(pt.vx,dragStart.vx)+'px';d.style.top=Math.min(pt.vy,dragStart.vy)+'px';
  d.style.width=Math.abs(pt.vx-dragStart.vx)+'px';d.style.height=Math.abs(pt.vy-dragStart.vy)+'px';
});
$('overlay').addEventListener('pointerup',e=>{
  if(e.pointerId!==activePointer)return;activePointer=null;
  if(editStart){
    const start=editStart;editStart=null;$('dragrect').style.display='none';
    const pt=overlayPoint(e);
    const box={page:S.page,x:Math.min(pt.x,start.x),y:Math.min(pt.y,start.y),
               w:Math.abs(pt.x-start.x),h:Math.abs(pt.y-start.y)};
    const draggedPx=Math.hypot(pt.vx-start.vx,pt.vy-start.vy);
    if(draggedPx>=14&&box.w>=6&&box.h>=4){
      S.coverArm=false;coverRetype(box,e.clientX,e.clientY);return;
    }
    /* a plain click that hit no word: never stay silent */
    if(start.onBox){toast('That area is covered — tap × on it to uncover');return;}
    const hit=nearestEditableItem(e.clientX,e.clientY);
    if(hit){openEditor({type:'item',item:hit},hit.str,e.clientX,e.clientY);return;}
    if(pageNoText()){
      flashNotice();
      toast('No editable text on this page — drag over a word to cover & retype it');
    }else{
      toast('No text there — click directly on a word, drag over it to cover & retype, or use Add');
    }
    return;
  }
  if(!dragStart)return;const pt=overlayPoint(e);$('dragrect').style.display='none';
  const box={page:S.page,x:Math.min(pt.x,dragStart.x),y:Math.min(pt.y,dragStart.y),
             w:Math.abs(pt.x-dragStart.x),h:Math.abs(pt.y-dragStart.y)};
  dragStart=null;
  if(box.w<4||box.h<4){toast('Drag across the area you want to '+(S.mode==='erase'?'erase':S.mode==='highlight'?'highlight':'redact'));return;}
  if(S.mode==='highlight'){pushUndo();S.highlights.push(box);afterChange();toast('Highlighted');return;}
  redactBox(box,S.mode==='erase'?'erase':'black');
});
$('overlay').addEventListener('pointercancel',()=>{dragStart=null;editStart=null;activePointer=null;$('dragrect').style.display='none';});
/* if the editor opens over the click, pointerup never reaches the
   overlay — never let a stuck pointer block the next drag */
window.addEventListener('pointerup',e=>{if(e.pointerId===activePointer)activePointer=null;});
window.addEventListener('pointercancel',e=>{if(e.pointerId===activePointer)activePointer=null;});
/* search + redact/erase every match in the live text: original,
   edited, added, and revealed-from-under-a-bar text alike */
function searchRedact(){
  const q=$('search').value.trim();
  if(!S.doc)return;
  if(!q){toast('Type a word or phrase first, then tap '+(S.mode==='erase'?'Erase all':'Redact all'));$('search').focus();return;}
  const kind=S.mode==='erase'?'erase':'black';
  const matches=findTextMatches(q);
  const nt=noTextPages();
  if(!matches.length){
    if(nt.length===S.numPages&&!liveTextRuns().length){
      banner('Cannot search for “'+q+'” — this PDF has no text layer (scanned image), so there is nothing for search to read. '
        +'That would need OCR, which is not built in. Drag with Redact or Erase over the area instead.','warn',
        [{label:'Redact by dragging',primary:true,fn:()=>setMode('redact')},
         {label:'Cover & retype',fn:()=>$('noticecover').click()}]);
    }else if(nt.length){
      toast('“'+q+'” not found in the readable text — page'+(nt.length>1?'s ':' ')+nt.join(', ')
        +' ha'+(nt.length>1?'ve':'s')+' no text layer, so search cannot check '+(nt.length>1?'them':'it'));
      flashNotice();
    }else toast('“'+q+'” not found — searched the whole document, including your edits');
    return;
  }
  const boxes=[];
  matches.forEach(m=>(m.boxes||[m.box]).forEach(bx=>boxes.push({page:bx.page,kind,
    x:bx.x-1.5,y:bx.y-1,w:Math.max(bx.w,6)+3,h:bx.h+2})));
  pushUndo();S.redactions.push.apply(S.redactions,boxes);afterChange();
  const label={original:'original',edit:'edited',added:'added',revealed:'revealed'};
  const counts={};matches.forEach(m=>{counts[m.run.source]=(counts[m.run.source]||0)+1;});
  const breakdown=Object.keys(counts).map(k=>counts[k]+' '+label[k]).join(', ');
  toast((matches.length>=5000?'5000+ matches (capped) ':matches.length+' match'+(matches.length>1?'es':'')+' ')+
    (kind==='erase'?'erased':'redacted')+' ('+breakdown+')'
    +(nt.length?'. Page'+(nt.length>1?'s ':' ')+nt.join(', ')+' could not be searched (no text layer)':''));
  if(matches[0].box.page!==S.page)showPage(matches[0].box.page);
}
$('searchbtn').onclick=searchRedact;
$('search').addEventListener('keydown',e=>{if(e.key==='Enter')searchRedact();});
/* remove black bars */
$('removebars').onclick=()=>{
  if(!S.doc)return;
  const all=[];S.pages.forEach(pg=>pg.bars.forEach(b=>all.push(b)));
  if(!all.length){toast('No black bars found');return;}
  const fresh=all.filter(b=>!S.removedBars.some(r=>r.page===b.page&&Math.abs(r.x-b.x)<1&&Math.abs(r.y-b.y)<1));
  if(!fresh.length){toast('Black bars already removed');return;}
  pushUndo();
  fresh.forEach(b=>S.removedBars.push({page:b.page,x:b.x,y:b.y,w:b.w,h:b.h,annot:!!b.annot,under:b.under||[]}));
  if(fresh.some(b=>b.annot))S.annotBarsRemoved=true;
  afterChange();showPage(S.page);
  const revealed=fresh.reduce((a,b)=>a+(b.under?b.under.length:0),0);
  toast(fresh.length+' black bar'+(fresh.length>1?'s':'')+' removed'+(revealed?' — text underneath revealed':''));
};
