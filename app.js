// 画面の動き。PDFの組み立ては worker.js、ページの表示と画像への変換は PDF.js が、どちらもこの端末の中で行う。ファイルを外部へ送る処理はない
import {zip,crc32} from './zip.js?v=30805f7bcb';
// ツールの一覧： [URLの名前, 種類, ファイル名の末尾]。番号は i18n/ の「1t」「1d」…の番号。build.mjs も同じ表を使う
const TOOLS=[['','edit','edited'],['merge-pdf','merge','merged'],['split-pdf','split','split'],['rotate-pdf','rotate','rotated'],['rearrange-pdf-pages','order','reordered'],['remove-pdf-pages','remove','removed'],['extract-pdf-pages','extract','extracted'],['jpg-to-pdf','topdf',''],['png-to-pdf','topdf',''],['pdf-to-jpg','img',''],['pdf-to-png','img','']];
const LANGS={en:'English',ja:'日本語',es:'Español',fr:'Français',de:'Deutsch',pt:'Português',it:'Italiano',nl:'Nederlands',sv:'Svenska',pl:'Polski',ru:'Русский',uk:'Українська',tr:'Türkçe',ar:'العربية',fa:'فارسی',hi:'हिन्दी',bn:'বাংলা',id:'Bahasa Indonesia',ms:'Bahasa Melayu',vi:'Tiếng Việt',th:'ไทย',ko:'한국어','zh-CN':'简体中文','zh-TW':'繁體中文'};
const ACTS={edit:'all none rl rr del rev',merge:'all none rl rr del rev mix',split:'all none rl rr del',rotate:'rl rr all none odd even land',order:'all none rev mix del',remove:'none odd even blank',extract:'all none odd even',topdf:'all none rl rr del rev sort',img:'all none odd even'};
const FILE_ACTS='sort mix rl rr';
const HINTS={edit:['hdrag'],merge:['hdrag'],split:['hcut','hcut2'],rotate:['hrot'],order:['hdrag','hnum'],remove:['hrem'],extract:['hext'],topdf:['hdrag'],img:['himg']};
const ICON={rl:'M4 4v4h4M4.5 8A6.5 6.5 0 1 1 3.5 11.5',rr:'M16 4v4h-4M15.5 8A6.5 6.5 0 1 0 16.5 11.5',undo:'M7 4 3 8l4 4M3 8h9a4.5 4.5 0 0 1 0 9H9',redo:'M13 4l4 4-4 4M17 8H8a4.5 4.5 0 0 0 0 9h3',zoom:'M8.5 3a5.5 5.5 0 1 0 0 11a5.5 5.5 0 0 0 0-11M13 13l4 4',del:'M5 5l10 10M15 5 5 15',ok:'M4 10.5l4 4 8-9',fwd:'M12 4l-6 6 6 6',back:'M8 4l6 6-6 6',up:'M4 12l6-6 6 6',down:'M4 8l6 6 6-6',grip:'M7 5h.01M7 10h.01M7 15h.01M13 5h.01M13 10h.01M13 15h.01',cut:'M6 12.5a2.3 2.3 0 1 0 .01 0M14 12.5a2.3 2.3 0 1 0 .01 0M7.2 12.9 14 3M12.8 12.9 6 3'};
const $=id=>document.getElementById(id),root=document.documentElement,KEY='pdf-tools',V=root.dataset.v?'?v='+root.dataset.v:'';
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
const icon=k=>{const s=document.createElementNS('http://www.w3.org/2000/svg','svg'),p=document.createElementNS(s.namespaceURI,'path');s.setAttribute('class','i'+(/^(fwd|back|undo|redo)$/.test(k)?' flip':''));s.setAttribute('viewBox','0 0 20 20');s.setAttribute('aria-hidden','true');p.setAttribute('d',ICON[k]);s.append(p);return s};
const iconBtn=(k,label,act)=>{const b=el('button');b.type='button';b.append(icon(k));b.dataset.do=act;b.dataset.a=label;b.ariaLabel=b.title=t(label);return b};
const base=new URL(root.dataset.base||'./',location.href);

// ---- 言語
let saved={};try{saved=JSON.parse(localStorage.getItem(KEY))||{}}catch{}
const match=tag=>{
  const p=String(tag||'').toLowerCase().split(/[-_]/);
  if(p[0]==='zh')return p.includes('hant')||!p.includes('hans')&&p.some(x=>/^(tw|hk|mo)$/.test(x))?'zh-TW':'zh-CN';
  const b=p[0]==='in'?'id':p[0];
  return Object.hasOwn(LANGS,b)?b:null;
};
const detect=()=>{for(const l of navigator.languages?.length?navigator.languages:[navigator.language]){const m=match(l);if(m)return m}return'en'};
let fixed=match(root.dataset.lang)||'',lang=fixed||match(saved.lang)||detect(),T={};   // fixed：URLに言語が入っているページ
const t=(k,v={})=>(T[k]??k).replace(/\{(\w)\}/g,(_,x)=>v[x]??'');
const load=async l=>{T=(await import(new URL(`i18n/${l}.js${V}`,base))).default;lang=l};
let tool=Math.max(0,TOOLS.findIndex(x=>x[0]===(root.dataset.tool||'')));
const kind=()=>TOOLS[tool][1],isJpg=()=>TOOLS[tool][0]==='pdf-to-jpg';
const canon=document.querySelector('link[rel=canonical]'),site=canon&&new URL(root.dataset.base||'./',canon.href).href;   // 公開先のURL
const link=(l,i)=>new URL((l?l.toLowerCase()+'/':'')+(TOOLS[i][0]?TOOLS[i][0]+'/':''),base).href;
function words(){
  root.lang=lang;root.dir=/^(ar|fa)$/.test(lang)?'rtl':'ltr';
  const img=kind()==='topdf';
  for(const e of document.querySelectorAll('[data-t]')){let k=e.dataset.t.replace(/^\d+(?=[tdsbqa]$)/,tool);if(/^dropi?$/.test(k))k=img?'dropi':'drop';if(/^s1i?$/.test(k))k=img?'s1i':'s1';e.dataset.t=k;if(T[k])e.textContent=t(k)}
  for(const e of document.querySelectorAll('[data-a]')){e.ariaLabel=t(e.dataset.a);if(e.tagName==='BUTTON')e.title=e.ariaLabel}
  $('own').hidden=!tool;
  if(canon){canon.href=link(fixed,tool).replace(base.href,()=>site);document.querySelector('meta[name=description]').content=t(tool+'d')}   // スマホの「共有」は canonical のURLを使うので、表示に合わせる
  document.title=tool?`${t(tool+'t')} | ${t('0t')}`:t('0t');
  document.querySelectorAll('#feat a').forEach((a,i)=>{a.href=link(fixed,i);a.textContent=t(i+'t');i===tool?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current')});
  $('lic').href=new URL('lib/LICENSES.txt',base);
}

// ---- 状態。pages の並びが、そのまま保存する並びになる
const files=new Map(),thumbs=new Map(),cards=new Map();
let pages=[],sel=new Set(),cuts=new Set(),view='pages',past=[],future=[],uid=0,anchor=null,busy=0,adding=0,named=false,job=null,urls=[];
const snap=()=>({pages,sel:new Set(sel),cuts:new Set(cuts)}),restore=s=>{({pages}=s);sel=new Set(s.sel);cuts=new Set(s.cuts)};
function change(fn){if(busy)return;const s=snap();fn();past.push(s);if(past.length>200)past.shift();future=[];render()}
const step=(from,to)=>{if(busy||!from.length)return;to.push(snap());restore(from.pop());render()};
const marks=()=>/^(remove|extract|img)$/.test(kind());
const select=fn=>marks()?change(fn):(fn(),render());
const groups=()=>{const g=new Map();for(const p of pages){g.has(p.f)||g.set(p.f,[]);g.get(p.f).push(p)}return g};
const byFile=order=>{const g=groups();pages=order.flatMap(f=>g.get(f))};
const remove=ids=>{let prev=null;for(const p of pages){if(ids.has(p.id)){if(cuts.delete(p.id)&&prev)cuts.add(prev)}else prev=p.id;}pages=pages.filter(p=>!ids.has(p.id));for(const i of ids)sel.delete(i)};
const turn=(ids,d)=>{pages=pages.map(p=>ids.has(p.id)?{...p,rot:(p.rot+d+360)%360}:p)};
const target=()=>sel.size&&view==='pages'?sel:new Set(pages.map(p=>p.id));
const moveTo=(ids,before)=>{ // before：この id の前へ（null は最後）
  while(before!=null&&ids.has(before))before=pages[pages.findIndex(p=>p.id===before)+1]?.id??null;
  const m=pages.filter(p=>ids.has(p.id)),rest=pages.filter(p=>!ids.has(p.id)),at=before==null?rest.length:rest.findIndex(p=>p.id===before);
  pages=[...rest.slice(0,at),...m,...rest.slice(at)];
};
const shift=(id,d)=>{const i=pages.findIndex(p=>p.id===id),j=i+d;if(j<0||j>=pages.length)return;pages=pages.slice();[pages[i],pages[j]]=[pages[j],pages[i]]};

const ACT={
  all:()=>select(()=>{sel=new Set(pages.map(p=>p.id))}),none:()=>select(()=>sel.clear()),
  odd:()=>select(()=>{sel=new Set(pages.filter((_,i)=>i%2===0).map(p=>p.id))}),even:()=>select(()=>{sel=new Set(pages.filter((_,i)=>i%2).map(p=>p.id))}),
  land:async()=>{const l=[];for(const p of pages){const [w,h]=await dims(p);if(p.rot%180?h>w:w>h)l.push(p.id)}select(()=>{sel=new Set(l)})},
  blank:findBlank,
  rl:()=>change(()=>turn(target(),-90)),rr:()=>change(()=>turn(target(),90)),
  del:()=>sel.size&&change(()=>remove(new Set(sel))),
  rev:()=>change(()=>{const ids=sel.size>1?sel:new Set(pages.map(p=>p.id)),r=pages.filter(p=>ids.has(p.id)).reverse();let i=0;pages=pages.map(p=>ids.has(p.id)?r[i++]:p)}),
  mix:()=>change(()=>{const g=[...groups().values()],out=[];for(let i=0;out.length<pages.length;i++)for(const l of g)if(l[i])out.push(l[i]);pages=out;view='pages'}),
  sort:()=>change(()=>{const c=new Intl.Collator(lang,{numeric:true});byFile([...groups().keys()].sort((a,b)=>c.compare(files.get(a).name,files.get(b).name)))}),
};

// ---- ファイルを開く
let pdfjs=null,pdfWorker=null;
async function reader(){
  if(!pdfjs){pdfjs=await import(new URL('lib/pdf.js'+V,base));pdfjs.GlobalWorkerOptions.workerSrc=new URL('lib/pdf.worker.js'+V,base).href;pdfWorker=new pdfjs.PDFWorker()}
  return pdfjs;
}
// 別のタブを見ている間も、画像への変換を止めない
const raf=window.requestAnimationFrame.bind(window);window.requestAnimationFrame=f=>document.hidden?setTimeout(()=>f(performance.now()),0):raf(f);
const say=(k,f)=>$('msg').append(el('li','',t(k,{f})));
const sniff=b=>{const s=String.fromCharCode(...b);return s.includes('%PDF-')?'pdf':/^(\xff\xd8\xff|\x89PNG|GIF8|BM|RIFF....WEBP)/s.test(s)?'img':''};
async function openPdf(blob,name){
  const lib=await reader(),dir=k=>new URL(`lib/${k}/`,base).href;let pw,ask='';
  for(;;){
    if(ask){pw=await password(ask,name,pw!==undefined);if(pw==null)return null}
    try{
      const pdf=await lib.getDocument({data:await blob.arrayBuffer(),password:pw,worker:pdfWorker,cMapUrl:dir('cmaps'),cMapPacked:true,standardFontDataUrl:dir('standard_fonts'),wasmUrl:dir('wasm'),useWorkerFetch:true,enableXfa:false}).promise;
      // 作成者が編集を禁止しているPDFは、所有者のパスワードを知っている人だけが編集できるようにする
      const ok=pw===undefined&&await pdf.getPermissions();
      if(ok&&![...ok].some(x=>x===8||x===1024)){pdf.loadingTask.destroy();ask='pwo';continue}
      return{pdf,pw};
    }catch(e){if(e?.name!=='PasswordException')throw e;ask||='pw'}
  }
}
function password(k,name,wrong){
  return new Promise(done=>{
    const d=$('pwd'),i=$('pwi');$('pwt').textContent=t(k,{f:name});$('pwe').hidden=!wrong;i.value='';let v=null;
    $('pwk').onclick=()=>{if(i.value){v=i.value;d.close()}else i.focus()};$('pws').onclick=()=>d.close();
    i.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();$('pwk').click()}};
    d.onclose=()=>{i.value='';done(v)};d.showModal();i.focus();
  });
}
let turnstile=Promise.resolve();
const add=list=>{const l=[...list];if(l.length)turnstile=turnstile.then(()=>addAll(l)).catch(console.error)};
async function addAll(list){
  if(busy)return;
  adding++;$('msg').replaceChildren();$('pick').disabled=$('add').disabled=true;progress(0,list.length);
  const before=snap(),had=pages.length;let n=0;
  for(const blob of list){
    const name=blob.name||'file';
    try{
      const type=sniff(new Uint8Array(await blob.slice(0,1024).arrayBuffer()));
      if(!type)say('unsup',name);
      else if(type==='img'){
        const f={id:++uid,name,blob,img:true,n:1};
        const b=await createImageBitmap(blob);f.size=[b.width,b.height];await keep(f.id+':0',b,b.width,b.height);b.close();
        files.set(f.id,f);pages=[...pages,{id:++uid,f:f.id,i:0,rot:0}];
      }else{
        const r=await openPdf(blob,name);
        if(r){const f={id:++uid,name,blob,pw:r.pw,pdf:r.pdf,n:r.pdf.numPages};files.set(f.id,f);if(kind()==='split'&&pages.length)cuts.add(pages.at(-1).id);pages=[...pages,...Array.from({length:f.n},(_,i)=>({id:++uid,f:f.id,i,rot:0}))]}
      }
    }catch(e){console.warn(e);say('broken',name)}
    progress(++n,list.length);
  }
  adding--;$('pick').disabled=$('add').disabled=false;progress();
  if(pages.length!==had){if(had){past.push(before);future=[]}else if(kind()==='merge')view='files'}
  render();
}

// ---- 小さい見本
const dims=async p=>{const f=files.get(p.f);if(f.img)return f.size;const g=await f.pdf.getPage(p.i+1),v=g.getViewport({scale:1});return[v.width,v.height]};
async function keep(key,src,w,h){
  const k=Math.min(1,480/Math.max(w,h)),c=el('canvas');c.width=Math.max(1,w*k);c.height=Math.max(1,h*k);
  const x=c.getContext('2d',{willReadFrequently:true});x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.imageSmoothingQuality='high';x.drawImage(src,0,0,c.width,c.height);
  // 何か書いてある割合。紙の色（いちばん多い明るさ）より暗い点を数える
  const d=x.getImageData(0,0,c.width,c.height).data,hist=new Uint32Array(256);for(let i=0;i<d.length;i+=4)hist[Math.min(d[i],d[i+1],d[i+2])]++;
  const paper=hist.indexOf(Math.max(...hist));let ink=0;for(let i=0;i<256;i++)if(Math.abs(i-paper)>25)ink+=hist[i];
  const b=await new Promise(r=>c.toBlob(r,'image/jpeg',.82));
  const o={url:URL.createObjectURL(b),ink:paper<150?1:ink/(d.length/4)};c.width=0;thumbs.set(key,o);return o;
}
const making=new Map(),keyOf=p=>p.f+':'+p.i;
function thumb(p){
  const k=keyOf(p);if(thumbs.has(k))return thumbs.get(k);
  if(!making.has(k))making.set(k,(async()=>{
    const f=files.get(p.f);
    try{const g=await f.pdf.getPage(p.i+1),v1=g.getViewport({scale:1}),v=g.getViewport({scale:480/Math.max(v1.width,v1.height)}),c=el('canvas');c.width=Math.ceil(v.width);c.height=Math.ceil(v.height);
      await g.render({canvas:c,viewport:v}).promise;const o=await keep(k,c,c.width,c.height);c.width=0;g.cleanup();return o}
    catch(e){console.warn(e);const o={url:'',ink:1};if(files.has(p.f))thumbs.set(k,o);return o}
    finally{making.delete(k)}
  })());
  return making.get(k);
}
const seen=new Set();let running=0;
async function pump(){ // 見えているページから順に作る
  while(running<2){
    const p=pages.find(p=>seen.has(p.id)&&!thumbs.has(keyOf(p))&&!making.has(keyOf(p)))||(view==='files'&&[...groups().values()].map(g=>g[0]).find(p=>!thumbs.has(keyOf(p))&&!making.has(keyOf(p))));
    if(!p||busy)return;
    running++;Promise.resolve(thumb(p)).then(()=>{paint(keyOf(p));running--;pump()});
  }
}
const paint=k=>{const o=thumbs.get(k);if(o?.url)for(const e of document.querySelectorAll(`.box[data-k="${k}"],.th[data-k="${k}"]`))if(!e.querySelector('img'))picture(e,k,+e.dataset.r)};
function picture(e,k,rot){
  const o=thumbs.get(k);if(e.dataset.k===k&&+e.dataset.r===rot&&(e.querySelector('img')||!o?.url)&&e.firstChild)return;
  e.dataset.k=k;e.dataset.r=rot;
  if(o?.url){let i=e.querySelector('img');if(!i){i=el('img');i.alt='';i.draggable=false;e.replaceChildren(i)}if(i.getAttribute('src')!==o.url)i.src=o.url;i.style.transform=rot?`rotate(${rot}deg)`:''; // 横に倒したときに枠からはみ出さないよう縮める
    const fit=()=>{const w=e.clientWidth,h=e.clientHeight,a=i.naturalWidth/i.naturalHeight;if(!w||!a)return;const iw=Math.min(w,h*a),ih=iw/a;i.style.transform=rot?`rotate(${rot}deg)`+(rot%180?` scale(${Math.min(1,w/ih,h/iw)})`:''):''};i.complete?fit():i.onload=fit}
  else e.replaceChildren(el('span','ph'));
}
const eye=new IntersectionObserver(l=>{for(const x of l){const id=+x.target.dataset.id;x.isIntersecting?seen.add(id):seen.delete(id)}pump()},{rootMargin:'500px 0px'});
async function findBlank(){
  if(busy||!pages.length)return;
  setBusy(true);const found=[],mine=busy;let n=0;
  for(const p of pages){const o=await thumb(p);if(busy!==mine)return;paint(keyOf(p));if(o.ink<.0001)found.push(p.id);progress(++n,pages.length)}
  setBusy(false);change(()=>{sel=new Set(found)});$('sum').textContent=t('ns',{n:found.length});
}

// ---- 描画
function card(p){
  let c=cards.get(p.id);
  if(c&&c.dataset.m===kind())return c;
  const old=c,k=kind();c=el('li','pg');c.dataset.id=p.id;c.dataset.m=k;c.role='option';c.tabIndex=-1;
  const mark=el('span','mark');mark.append(icon(k==='remove'?'del':'ok'));
  const box=el('div','box'),meta=el('div','meta'),from=el('span','from');from.dir='auto';
  let no=el('span','no');
  if(k==='order'){no=el('input','no');no.type='text';no.inputMode='numeric';no.dataset.a='rng';no.ariaLabel=t('rng')}
  const z=iconBtn('zoom','zoom','zoom');
  if(k==='rotate')meta.append(iconBtn('rl','rl','rl'),no,iconBtn('rr','rr','rr'),z);
  else if(k==='order')meta.append(iconBtn('fwd','fwd','fwd'),no,iconBtn('back','back','back'),z);
  else if(k==='edit'||k==='merge'||k==='topdf')meta.append(z,no,iconBtn('rr','rr','rr'),iconBtn('del','del','del'));
  else meta.append(no,z);
  c.append(mark,box,meta,from);
  if(k==='split'){const s=iconBtn('cut','cut','cut');s.className='sc';c.append(s,el('span','part'));mark.style.insetInlineStart='38px'}
  old?.replaceWith(c);if(old)eye.unobserve(old);cards.set(p.id,c);eye.observe(c);
  return c;
}
let focusId=null;
function render(){
  const k=kind(),has=pages.length>0,ids=new Set(pages.map(p=>p.id));
  for(const s of [sel,cuts])for(const i of s)if(!ids.has(i))s.delete(i);
  $('drop').hidden=has;$('work').hidden=!has;stale();
  const held=document.activeElement?.closest?.('.pg'),heldId=held&&+held.dataset.id,inner=held&&document.activeElement!==held?document.activeElement.dataset.do:null;
  for(const [id,c] of cards)if(!ids.has(id)){eye.unobserve(c);c.remove();cards.delete(id);seen.delete(id)}
  const many=groups().size>1,grid=$('grid'),pv=view==='pages';
  grid.className=k==='remove'?'rem':k==='split'?'cut':'';grid.hidden=!pv;$('files').hidden=pv;
  if(!ids.has(focusId))focusId=pages[0]?.id;
  if(pv){
    let part=0;
    const list=pages.map((p,i)=>{
      const c=card(p),no=c.querySelector('.no'),f=files.get(p.f);
      picture(c.querySelector('.box'),keyOf(p),p.rot);
      if(no.tagName==='INPUT'){if(document.activeElement!==no||heldId!==p.id||no.dataset.at!==String(i+1))no.value=i+1;no.dataset.at=i+1}else no.textContent=i+1;
      c.ariaSelected=sel.has(p.id);c.tabIndex=p.id===focusId?0:-1;c.ariaLabel=String(i+1);
      const from=many||p.i!==i&&!f.img?(f.img?f.name:`${f.name} · ${p.i+1}`):'';const fr=c.querySelector('.from');fr.textContent=fr.title=from;fr.hidden=!from;
      if(k==='split'){const cut=cuts.has(p.id),alone=!cuts.size,last=i===pages.length-1,s=c.querySelector('.sc');c.style.setProperty('--part',alone?'transparent':`var(--c${part%2})`);const b=c.querySelector('.part');b.textContent=part+1;b.hidden=alone||i>0&&!cuts.has(pages[i-1].id);s.hidden=last;s.ariaPressed=cut;if(cut)part++}
      return c;
    });
    if(list.length!==grid.children.length||list.some((c,i)=>grid.children[i]!==c))grid.replaceChildren(...list);
    if(heldId&&ids.has(heldId)){const c=cards.get(heldId),b=inner&&c.querySelector(`[data-do=${inner}]`);(b||(inner===undefined?c.querySelector('input')||c:c)).focus({preventScroll:true})}
  }else fileList();
  for(const b of $('view').children)b.ariaPressed=b.dataset.v===view;
  const acts=(pv?ACTS[k]:FILE_ACTS).split(' ');
  if($('acts').dataset.k!==acts.join()+lang){$('acts').dataset.k=acts.join()+lang;$('acts').replaceChildren(...acts.map(a=>{const b=el('button');b.type='button';b.dataset.act=a;if(ICON[a])b.append(icon(a));b.append(el('span','',t(a)));return b}))}
  for(const b of $('acts').children)b.disabled=busy>0||b.dataset.act==='del'&&!sel.size||b.dataset.act==='none'&&!sel.size||/^(mix|sort)$/.test(b.dataset.act)&&!many;
  $('undo').disabled=busy>0||!past.length;$('redo').disabled=busy>0||!future.length;
  $('hint').textContent=[...(pv?HINTS[k]:[])].map(x=>t(x==='hdrag'&&matchMedia('(pointer:coarse)').matches?'htouch':x)).join(/^(ja|zh)/.test(lang)?'':' ');$('hint').hidden=!$('hint').textContent;
  // 右側の設定
  const img=k==='img',on=new Set([k,img&&(isJpg()?'jpg':'png'),!img&&pages.some(p=>files.get(p.f).img)&&'paper']);
  for(const e of document.querySelectorAll('[data-m]:not(.pg)'))e.hidden=!e.dataset.m.split(' ').some(m=>on.has(m));
  $('imgs').hidden=k==='topdf';$('sizebox').hidden=!pv;$('orib').hidden=$('paper').value==='fit';$('nocut').disabled=!cuts.size;
  if(document.activeElement!==$('rng'))$('rng').value=ranges();
  if(!named&&has){const s=TOOLS[tool][2];$('name').value=stem(files.get(pages[0].f).name)+(s?'-'+s:'')}
  const pl=plan();$('sum').replaceChildren(...[!pl.err&&(pl.length>1||k==='split')&&t('nf',{n:pl.length}),t('np',{n:pl.err?0:pl.reduce((s,d)=>s+d.pages.length,0)}),sel.size&&!/^(extract|img)$/.test(k)&&pv&&t('ns',{n:sel.size})].filter(Boolean).map(x=>el('span','',x)));
  if(!busy)$('go').textContent=t(img?'goi':'go');
  $('file').accept=k==='topdf'?(TOOLS[tool][0]==='png-to-pdf'?'image/png,image/jpeg,image/webp':'image/jpeg,image/png,image/webp'):img?'application/pdf,.pdf':'application/pdf,.pdf,image/jpeg,image/png,image/webp';
  pump();
}
function fileList(){
  const g=[...groups()],held=document.activeElement?.closest?.('#files li')&&[document.activeElement.closest('li').dataset.f,document.activeElement.dataset.do];
  $('files').replaceChildren(...g.map(([id,ps],i)=>{
    const f=files.get(id),li=el('li');li.dataset.f=id;
    const th=el('div','th'),tx=el('div'),nm=el('div','nm',f.name),act=el('div','act');nm.dir='auto';nm.title=f.name;
    picture(th,keyOf(ps[0]),ps[0].rot);
    tx.append(nm,el('div','sub nums',t('np',{n:ps.length})));
    const up=iconBtn('up','fwd','up'),dn=iconBtn('down','back','down');up.disabled=!i;dn.disabled=i===g.length-1;
    act.append(up,dn,iconBtn('rr','rr','rr'),iconBtn('del','del','del'));
    li.append(icon('grip'),th,tx,act);return li;
  }));
  $('files').querySelectorAll('.th').forEach(e=>{const k=e.dataset.k,r=+e.dataset.r;e.dataset.k='';picture(e,k,r)});
  if(held)$('files').querySelector(`[data-f="${held[0]}"] [data-do=${held[1]}]`)?.focus();
}
const stem=n=>n.replace(/\.[^.]{1,5}$/,'')||n;
const ranges=()=>{const out=[];let a=0;pages.forEach((p,i)=>{if(!sel.has(p.id))return;if(!i||!sel.has(pages[i-1].id))a=i+1;if(!pages[i+1]||!sel.has(pages[i+1].id))out.push(a===i+1?a:a+'-'+(i+1))});return out.join(', ')};
const digits=s=>s.normalize('NFKC').replace(/[٠-٩۰-۹०-९০-৯]/g,c=>{const n=c.charCodeAt(0);return n>=0x9e6?n-0x9e6:n>=0x966?n-0x966:n>=0x6f0?n-0x6f0:n-0x660});

// ---- ページの操作
$('acts').onclick=e=>{const b=e.target.closest('button');if(b&&!b.disabled)ACT[b.dataset.act]()};
$('undo').onclick=()=>step(past,future);$('redo').onclick=()=>step(future,past);
$('view').onclick=e=>{const v=e.target.dataset.v;if(v){view=v;render()}};
$('size').oninput=()=>{$('grid').style.setProperty('--w',$('size').value+'px');clearTimeout($('size').t);$('size').t=setTimeout(()=>{for(const p of pages){const b=cards.get(p.id)?.querySelector('.box');if(b&&p.rot%180){b.dataset.r=-1;picture(b,keyOf(p),p.rot)}}},150)};
let ignoreClick=false;
$('grid').onclick=e=>{
  const c=e.target.closest('.pg');if(!c||ignoreClick||busy)return;
  const id=+c.dataset.id,one=new Set([id]),b=e.target.closest('button');
  if(e.target.tagName==='INPUT')return e.target.select();
  focusId=id;
  if(b){const d=b.dataset.do;
    if(d==='zoom')enlarge(pages.findIndex(p=>p.id===id));
    else change(()=>({rl:()=>turn(one,-90),rr:()=>turn(one,90),del:()=>remove(one),fwd:()=>shift(id,-1),back:()=>shift(id,1),cut:()=>cuts.delete(id)||cuts.add(id)})[d]());
    return}
  toggle(id,e.shiftKey);
};
function toggle(id,range){
  select(()=>{
    const at=i=>pages.findIndex(p=>p.id===i);
    if(range&&at(anchor)>=0){const [a,b]=[at(anchor),at(id)].sort((x,y)=>x-y);for(const p of pages.slice(a,b+1))sel.add(p.id)}
    else{sel.delete(id)||sel.add(id);anchor=id}
  });
}
const renumber=i=>{const id=+i.closest('.pg').dataset.id,n=parseInt(digits(i.value),10),at=pages.findIndex(p=>p.id===id);if(!(n>=1)||n-1===at){i.value=at+1;return}
  change(()=>{const p=pages[at],r=pages.filter(x=>x!==p);r.splice(Math.min(n,pages.length)-1,0,p);pages=r});cards.get(id).scrollIntoView({block:'nearest'})};
$('grid').addEventListener('change',e=>{if(e.target.tagName==='INPUT')renumber(e.target)});
$('grid').onkeydown=e=>{
  if(e.target.tagName==='INPUT'){if(e.key==='Enter')e.target.blur();return}
  const c=e.target.closest('.pg');if(!c)return;
  const i=pages.findIndex(p=>p.id===+c.dataset.id),dir=root.dir==='rtl'?-1:1,cols=getComputedStyle($('grid')).gridTemplateColumns.split(' ').length;
  const d={ArrowRight:dir,ArrowLeft:-dir,ArrowDown:cols,ArrowUp:-cols,Home:-i,End:pages.length-1-i}[e.key];
  if(d!==undefined){e.preventDefault();if(e.altKey){if(Math.abs(d)===1)change(()=>shift(pages[i].id,d));return}const n=pages[Math.max(0,Math.min(pages.length-1,i+d))];if(e.shiftKey){anchor=sel.size&&anchor!=null?anchor:pages[i].id;focusId=n.id;toggle(n.id,true)}focusId=n.id;c.tabIndex=-1;const x=cards.get(n.id);x.tabIndex=0;x.focus()}
  else if(e.target===c&&(e.key===' '||e.key==='Enter')){e.preventDefault();toggle(pages[i].id,e.shiftKey)}
  else if((e.key==='Delete'||e.key==='Backspace')&&!marks()){e.preventDefault();const ids=sel.size?new Set(sel):new Set([pages[i].id]);change(()=>remove(ids))}
};
addEventListener('keydown',e=>{
  if(!pages.length||/^(INPUT|SELECT)$/.test(e.target.tagName)&&e.target.type!=='range'&&e.target.type!=='checkbox'||document.querySelector('dialog[open]')||!(e.ctrlKey||e.metaKey))return;
  const k=e.key.toLowerCase();
  if(k==='z'){e.preventDefault();e.shiftKey?step(future,past):step(past,future)}else if(k==='y'){e.preventDefault();step(future,past)}else if(k==='a'&&view==='pages'){e.preventDefault();ACT.all()}
});
$('files').onclick=e=>{
  const b=e.target.closest('button');if(!b||ignoreClick)return;
  const f=+b.closest('li').dataset.f,ids=new Set(pages.filter(p=>p.f===f).map(p=>p.id)),o=[...groups().keys()],i=o.indexOf(f),sw=j=>{[o[i],o[j]]=[o[j],o[i]];byFile(o)};
  change({up:()=>sw(i-1),down:()=>sw(i+1),rr:()=>turn(ids,90),del:()=>remove(ids)}[b.dataset.do]);
};

// ---- ドラッグ。マウスは動かした時点で、指は長押しで始まる（ふつうの指の動きは画面のスクロールのまま）
function draggable(box,item,vertical,start,drop){
  let d=null;
  const stop=()=>{if(!d)return;clearTimeout(d.timer);cancelAnimationFrame(d.raf);d.ghost?.remove();document.body.classList.remove('dragging');$('ins').hidden=true;box.querySelectorAll('.drag').forEach(e=>e.classList.remove('drag'));const x=d;d=null;return x};
  const begin=()=>{
    d.on=true;d.what=start(d.el);d.ghost=el('div');d.ghost.id='ghost';const im=d.el.querySelector('img');if(im){const c=el('img');c.src=im.src;c.style.transform=im.style.transform;d.ghost.append(c)}else d.ghost.append(el('span','',d.el.querySelector('.no')?.textContent||''));
    if(d.what.size>1)d.ghost.append(el('b','',d.what.size));
    document.body.append(d.ghost);document.body.classList.add('dragging');
    for(const e of box.querySelectorAll(item))if(d.what.has(+(e.dataset.id||e.dataset.f)))e.classList.add('drag');
    try{box.setPointerCapture(d.id)}catch{}
    navigator.vibrate?.(15);loop();
  };
  const loop=()=>{
    if(!d?.on)return;
    const m=70,v=d.y<m?d.y-m:d.y>innerHeight-m?d.y-innerHeight+m:0;if(v)scrollBy({top:v/4,behavior:'instant'});
    d.ghost.style.transform=`translate(${d.x-55}px,${d.y-60}px)`;
    const list=[...box.querySelectorAll(item)],rtl=root.dir==='rtl';let best=null,min=Infinity,r0;
    for(const e of list){const r=e.getBoundingClientRect();if(!r.height)continue;const dx=Math.max(r.left-d.x,0,d.x-r.right),dy=Math.max(r.top-d.y,0,d.y-r.bottom),s=dx+dy*3;if(s<min){min=s;best=e;r0=r}}
    if(best){
      const after=vertical?d.y>r0.top+r0.height/2:(d.x>r0.left+r0.width/2)!==rtl,i=list.indexOf(best)+(after?1:0);d.before=list[i]?+(list[i].dataset.id||list[i].dataset.f):null;
      const o=$('desk').getBoundingClientRect(),n=$('ins');n.hidden=false;
      if(vertical)n.style.cssText=`left:${r0.left-o.left}px;width:${r0.width}px;height:4px;top:${(after?r0.bottom+4:r0.top-6)-o.top}px`;
      else n.style.cssText=`top:${r0.top-o.top}px;height:${r0.height}px;left:${(after!==rtl?r0.right+6:r0.left-10)-o.left}px`;
    }
    d.raf=raf(loop);
  };
  box.addEventListener('pointerdown',e=>{
    const it=e.target.closest(item);if(!it||e.button||busy||e.target.closest('button,input'))return;
    if(d)return;
    d={el:it,id:e.pointerId,x:e.clientX,y:e.clientY,sx:e.clientX,sy:e.clientY,touch:e.pointerType==='touch'};
    if(d.touch)d.timer=setTimeout(begin,350);
  });
  addEventListener('pointermove',e=>{
    if(!d||e.pointerId!==d.id)return;d.x=e.clientX;d.y=e.clientY;
    if(!d.on&&Math.hypot(d.x-d.sx,d.y-d.sy)>(d.touch?10:5))d.touch?stop():begin();
  });
  addEventListener('pointerup',e=>{
    if(!d||e.pointerId!==d.id)return;const x=stop();
    if(x.on){ignoreClick=true;setTimeout(()=>{ignoreClick=false},0);if(x.before!==undefined&&!busy)drop(x.what,x.before)}
  });
  addEventListener('pointercancel',e=>{if(d&&e.pointerId===d.id)stop()});
  addEventListener('keydown',e=>{if(e.key==='Escape'&&d?.on)stop()});
  box.addEventListener('touchmove',e=>{if(d?.on)e.preventDefault()},{passive:false});
  box.addEventListener('contextmenu',e=>{if(d?.touch)e.preventDefault()});
}
draggable($('grid'),'.pg',false,c=>{const id=+c.dataset.id;return sel.has(id)&&!marks()?new Set(sel):new Set([id])},(ids,before)=>{const was=pages;moveTo(ids,before);const now=pages;pages=was;if(now.some((p,i)=>p!==was[i]))change(()=>{pages=now})});
draggable($('files'),'li',true,li=>new Set([+li.dataset.f]),(ids,before)=>{
  const [f]=ids;if(f===before)return;const all=[...groups().keys()],o=all.filter(x=>x!==f);o.splice(before==null?o.length:o.indexOf(before),0,f);if(o.join()!==all.join())change(()=>byFile(o))});

// ---- 大きく見る
let at=0,shown=0;
async function draw(p,scale,limit,clear){ // ページを canvas に描く
  const f=files.get(p.f),c=el('canvas');
  if(f.img){const b=await createImageBitmap(f.blob),side=p.rot%180,k=Math.min(scale(side?b.height:b.width,side?b.width:b.height,true),Math.sqrt(limit/(b.width*b.height))),w=b.width*k,h=b.height*k;c.width=Math.max(1,Math.round(side?h:w));c.height=Math.max(1,Math.round(side?w:h));const x=c.getContext('2d');if(!clear){x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height)}x.translate(c.width/2,c.height/2);x.rotate(p.rot*Math.PI/180);x.imageSmoothingQuality='high';x.drawImage(b,-w/2,-h/2,w,h);b.close();return c}
  const g=await f.pdf.getPage(p.i+1),rotation=(g.rotate+p.rot)%360,v1=g.getViewport({scale:1,rotation}),k=Math.min(scale(v1.width,v1.height),Math.sqrt(limit/(v1.width*v1.height)),16000/Math.max(v1.width,v1.height)),v=g.getViewport({scale:k,rotation});
  c.width=Math.max(1,Math.round(v.width));c.height=Math.max(1,Math.round(v.height));c.dpi=Math.round(k*72);if(clear)c.getContext('2d'); // 先に作っておかないと PDF.js が不透明の canvas にする
  await g.render({canvas:c,viewport:v,...(clear&&{background:'rgba(0,0,0,0)'})}).promise;g.cleanup();return c;
}
async function enlarge(i){
  at=i;const d=$('big'),p=pages[i],n=++shown;if(!d.open)d.showModal();
  $('bno').textContent=`${i+1} / ${pages.length}`;$('bp').disabled=!i;$('bn').disabled=i===pages.length-1;
  const s=$('sheet'),r=Math.min(devicePixelRatio||1,2);
  try{const c=await draw(p,(w,h)=>Math.min(s.clientWidth/w,s.clientHeight/h)*r*.97,16e6);if(n!==shown)return;c.style.width=c.width/r+'px';c.style.aspectRatio=c.width+'/'+c.height;c.role='img';c.ariaLabel=String(i+1);s.replaceChildren(c)}catch(e){console.warn(e);s.replaceChildren()}
}
$('bp').onclick=()=>at&&enlarge(at-1);$('bn').onclick=()=>at<pages.length-1&&enlarge(at+1);
for(const [b,d] of [['bl',-90],['br',90]])$(b).onclick=()=>{change(()=>turn(new Set([pages[at].id]),d));enlarge(at)};
$('bx').onclick=()=>$('big').close();$('big').onclose=()=>{shown++;$('sheet').replaceChildren()};
$('big').onclick=e=>{if(e.target===$('big'))$('big').close()};
$('big').onkeydown=e=>{const d=root.dir==='rtl'?-1:1,m={ArrowRight:d,ArrowLeft:-d}[e.key];if(m){e.preventDefault();$(m>0?'bn':'bp').click()}};

// ---- 保存
function plan(){ // 作るファイルごとのページ。作れないときは {err}
  const k=kind(),each=l=>l.map(p=>({pages:[p]}));
  if(k==='remove'){const l=pages.filter(p=>!sel.has(p.id));return l.length?[{pages:l}]:{err:'e2'}}
  if(k==='extract'){const l=pages.filter(p=>sel.has(p.id));return!l.length?{err:'e1'}:$('sep').checked?each(l):[{pages:l}]}
  if(k==='img')return each(sel.size?pages.filter(p=>sel.has(p.id)):pages);
  if(k==='topdf'&&$('sep').checked)return each(pages);
  if(k==='split'){if(![...pages].slice(0,-1).some(p=>cuts.has(p.id)))return each(pages);const out=[{pages:[]}];pages.forEach((p,i)=>{out.at(-1).pages.push(p);if(cuts.has(p.id)&&i<pages.length-1)out.push({pages:[]})});return out}
  return[{pages}];
}
function progress(n,of){$('prog').hidden=n===undefined;$('prog').firstChild.style.width=of?n/of*100+'%':0}
function setBusy(on){busy=on?++uid:0;$('go').disabled=on;$('go').textContent=on?t('work'):t(kind()==='img'?'goi':'go');for(const e of document.querySelectorAll('#side input,#side select,#side #apply,#side #nocut,#tools button'))e.disabled=on;progress(on?0:undefined,1);if(!on)$('nocut').disabled=!cuts.size}
const stale=()=>{for(const u of urls)URL.revokeObjectURL(u);urls=[];$('out').hidden=true;$('out').replaceChildren()};
addEventListener('pagehide',stale); // 「戻る」用に残されたページが大きな結果を抱えたままだと、次のページで保存できなくなる
const clean=s=>s.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').replace(/^[.\s]+|[.\s]+$/g,'').slice(0,150);
function build(docs){ // worker.js に渡して待つ
  return new Promise((ok,no)=>{
    const w=new Worker(new URL('worker.js'+V,base),{type:'module'}),used=new Set(docs.flatMap(d=>d.pages.map(p=>p.f)));job={stop(){w.terminate();no({stopped:true})}};
    w.onmessage=({data:m})=>{if(m.out){w.terminate();ok(m.out)}else if(m.err){w.terminate();no(m)}else progress(m.step,m.of)};w.onerror=e=>{w.terminate();no(e)};
    w.postMessage({id:1,docs:docs.map(d=>({name:d.name,pages:d.pages.map(p=>[p.f,p.i,p.rot])})),files:Object.fromEntries([...used].map(i=>{const {blob,pw,img}=files.get(i);return[i,{blob,pw,img}]})),opt:{paper:$('paper').value,orient:$('ori').value,margin:+$('mg').value}});
  });
}
async function images(docs,mine){
  const jpg=isJpg(),dpi=+$('dpi').value,q=+$('q').value/100,clear=!jpg&&$('clr').checked,limit=matchMedia('(pointer:coarse)').matches?16e6:1e8,out=[];
  for(const d of docs){
    const c=await draw(d.pages[0],(w,h,img)=>img?1:dpi/72,limit,clear);if(busy!==mine)throw{stopped:true};
    const b=await new Promise(r=>c.toBlob(r,jpg?'image/jpeg':'image/png',q));if(!b)throw new Error('canvas');
    out.push({name:d.name,blob:await density(b,c.dpi||dpi,jpg)});c.width=0;progress(out.length,docs.length);
  }
  return out;
}
async function density(b,dpi,jpg){ // 印刷したときに元の大きさになるよう、解像度を書き込む
  const a=new Uint8Array(await b.arrayBuffer());
  if(jpg){if(a[2]!==0xff||a[3]!==0xe0)return b;a[13]=1;a[14]=a[16]=dpi>>8;a[15]=a[17]=dpi&255;return new Blob([a],{type:b.type})}
  const c=new Uint8Array(21),v=new DataView(c.buffer),m=Math.round(dpi/.0254);v.setUint32(0,9);c.set([112,72,89,115],4);v.setUint32(8,m);v.setUint32(12,m);c[16]=1;v.setUint32(17,crc32(c.subarray(4,17)));
  return new Blob([a.subarray(0,33),c,a.subarray(33)],{type:b.type});
}
$('go').onclick=async()=>{
  if(busy||adding)return;
  $('msg').replaceChildren();stale();const docs=plan();if(docs.err){say(docs.err);return $('msg').scrollIntoView({block:'nearest'})}
  const img=kind()==='img',ext=img?(isJpg()?'.jpg':'.png'):'.pdf',name=clean($('name').value.replace(/\.(pdf|jpe?g|png|zip)$/i,''))||'document',wide=String(Math.max(docs.length,img?pages.length:0)).length,own=kind()==='topdf',used=new Set();
  docs.forEach((d,i)=>{ // ページごとに分けるときは、元のページ番号が分かる名前にする
    let n=docs.length<2?name:own?clean(stem(files.get(d.pages[0].f).name))||name:`${name}-${String(kind()==='split'?i+1:pages.indexOf(d.pages[0])+1).padStart(wide,'0')}`,x=n;for(let j=2;used.has(x.toLowerCase());j++)x=`${n} (${j})`;used.add(x.toLowerCase());d.name=x+ext});
  setBusy(true);const mine=busy;
  try{
    const out=await(img?images(docs,mine):build(docs));if(busy!==mine)return;
    const main=out.length>1?{name:name+'.zip',blob:await zip(out)}:out[0];await main.blob.slice(-1).arrayBuffer(); // 端末の空きが足りないと、エラーなしで壊れた結果になる。読めなければここで失敗にする
    if(busy!==mine)return;
    setBusy(false);
    const a=(f,cls,text)=>{const x=el('a',cls,text);x.href=URL.createObjectURL(f.blob);urls.push(x.href);x.download=f.name;return x};
    const size=n=>new Intl.NumberFormat(lang,{maximumFractionDigits:n<1e6?0:1}).format(n<1e6?Math.max(1,n/1000):n/1e6)+(n<1e6?' KB':' MB');
    const b=a(main,'primary',t(out.length>1?'zip':'dl'));
    $('out').append(el('p','',`${t('done')} · ${size(main.blob.size)}`),b);
    if(out.length>1){const u=el('ul');for(const f of out.slice(0,500)){const li=el('li'),x=a(f,'',`${f.name} · ${size(f.blob.size)}`);x.dir='auto';li.append(x);u.append(li)}$('out').append(u)}
    $('out').hidden=false;b.click();$('out').scrollIntoView({block:'nearest'});
  }catch(e){
    if(e?.stopped)return;console.warn(e);if(busy===mine)setBusy(false);
    e?.err==='broken'?say('broken',files.get(e.file)?.name):say('fail');$('msg').scrollIntoView({block:'nearest'});
  }finally{job=null;if(!busy)render2()}
};
const render2=()=>{for(const b of $('acts').children)b.disabled=b.dataset.act==='del'&&!sel.size||b.dataset.act==='none'&&!sel.size||/^(mix|sort)$/.test(b.dataset.act)&&groups().size<2;$('undo').disabled=!past.length;$('redo').disabled=!future.length;pump()};
$('clear').onclick=()=>{
  job?.stop();job=null;setBusy(false);
  for(const f of files.values())f.pdf?.loadingTask.destroy();for(const o of thumbs.values())if(o.url)URL.revokeObjectURL(o.url);
  files.clear();thumbs.clear();pages=[];sel.clear();cuts.clear();past=[];future=[];named=false;view='pages';$('msg').replaceChildren();render();$('pick').focus();
};

// ---- 設定
$('rng').oninput=()=>{
  const s=digits($('rng').value).replace(/[‐-―−〜～~]/g,'-').replace(/[、，;،]/g,','),l=new Set();
  for(const m of s.matchAll(/(\d+)\s*(?:(-)\s*(\d*))?/g)){const a=+m[1],b=m[2]?(m[3]?+m[3]:a):a;for(let i=Math.max(1,Math.min(a,b));i<=Math.min(pages.length,Math.max(a,b));i++)l.add(pages[i-1].id)}
  select(()=>{sel=l});
};
$('rng').onblur=()=>{$('rng').value=ranges()};
const every=()=>{const n=Math.floor(+$('every').value);if(n>=1)change(()=>{cuts=new Set(pages.filter((_,i)=>(i+1)%n===0&&i<pages.length-1).map(p=>p.id))})};
$('apply').onclick=every;$('every').onkeydown=e=>{if(e.key==='Enter')every()};$('nocut').onclick=()=>change(()=>cuts.clear());
for(const i of ['sep','paper','ori','mg','dpi','clr'])$(i).onchange=()=>render();
$('q').oninput=()=>{$('qn').value=$('q').value;stale()};
$('name').oninput=()=>{named=$('name').value.trim()!=='';stale()};

// ---- ファイルの受け取り
$('pick').onclick=$('add').onclick=()=>$('file').click();
$('file').onchange=()=>{add($('file').files);$('file').value=''};
let depth=0;const hasFiles=e=>[...e.dataTransfer?.types||[]].includes('Files'),over=on=>document.body.classList.toggle('over',on);
addEventListener('dragenter',e=>{if(hasFiles(e)){e.preventDefault();depth++;over(true)}});
addEventListener('dragleave',e=>{if(hasFiles(e)&&--depth<=0){depth=0;over(false)}});
addEventListener('dragover',e=>{if(hasFiles(e))e.preventDefault()});
addEventListener('drop',e=>{if(hasFiles(e)){e.preventDefault();depth=0;over(false);if(!document.querySelector('dialog[open]'))add(e.dataTransfer.files)}});
addEventListener('paste',e=>{if(e.clipboardData?.files.length&&!document.querySelector('dialog[open]')){e.preventDefault();add(e.clipboardData.files)}});

// ---- ツールと言語の切り替え。ファイルを開いているときは、ページを移動せずにその場で切り替える
function setTool(i){
  tool=i;sel.clear();cuts.clear();past=[];future=[];$('sep').checked=false;if(kind()!=='merge')view='pages';defaults();words();render();
}
function defaults(){const us=/-(US|CA|MX|PH|CL|CO|VE)\b/i.test(navigator.language);$('paper').value=TOOLS[tool][0]==='jpg-to-pdf'?(us?'letter':'a4'):'fit'}
$('feat').onclick=e=>{
  const a=e.target.closest('a');if(!a||!pages.length||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
  e.preventDefault();if(busy||adding)return;const i=[...document.querySelectorAll('#feat a')].indexOf(a);
  history.pushState({tool:i},'',a.href);setTool(i);scrollTo(0,0);
};
addEventListener('popstate',e=>{const i=e.state?.tool;if(i===undefined||busy)return;setTool(i);if(fixed)history.replaceState({tool},'',link(fixed,tool))});
$('lang').onchange=async()=>{
  const l=$('lang').value;try{await load(l)}catch{$('lang').value=lang;return}
  saved.lang=l;try{localStorage.setItem(KEY,JSON.stringify(saved))}catch{}
  fixed=l;history.replaceState({tool},'',link(l,tool));   // 言語なしのURLからでも、その言語のURLに変える。ページは読み直さないので、開いたファイルは残る
  $('acts').dataset.k='';words();if(pages.length&&!busy)render();
};

for(const [b,i] of [['undo','undo'],['redo','redo'],['bp','fwd'],['bn','back'],['bl','rl'],['br','rr']])$(b).append(icon(i));
$('lang').append(...Object.entries(LANGS).map(([k,v])=>{const o=el('option','',v);o.value=k;return o}));
if(!$('feat').querySelector('a'))$('feat').querySelector('ul').append(...TOOLS.map(()=>{const li=el('li');li.append(el('a'));return li}));
history.replaceState({tool},'');
await load(lang);$('lang').value=lang;defaults();words();
if(typeof OffscreenCanvas==='undefined'||typeof CompressionStream==='undefined'){$('old').hidden=false;$('pick').disabled=true}
render();
