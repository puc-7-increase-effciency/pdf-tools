// PDFの組み立て（結合・分割・並べ替え・削除・回転・抽出、画像→PDF）。この端末の別スレッドで動き、どこにも送信しない
// 受け取る： {id, files:{番号:{blob,pw,img}}, docs:[{name,pages:[[ファイル番号,ページ番号,回転]]}], opt}   返す： {id,step,of} / {id,out:[{name,blob}]} / {id,err,file}
// lib/pdf-lib.js は通常の pdf-lib ではなく、暗号化されたPDFを読める派生版 @cantoo/pdf-lib。通常版に置き換えるとパスワード付きPDFが開けなくなる
import {PDFDocument,PDFName,PDFDict,PDFArray,PDFRef,PDFStream,PDFRawStream,PDFPageLeaf,PDFPageTree,PDFCatalog,PDFString,PDFHexString,PDFNumber,PDFBool,PDFNull,decodePDFRawStream} from './lib/pdf-lib.js?v=30805f7bcb';
import {jpeg,png,pixels} from './image.js?v=30805f7bcb';
const N=PDFName.of,isRef=o=>o instanceof PDFRef,isDict=o=>o instanceof PDFDict,isArr=o=>o instanceof PDFArray;
const items=a=>{const r=[];if(isArr(a))for(let i=0;i<a.size();i++)r.push(a.get(i));return r};

// ---- 元のPDF1つ分
class Source{
  constructor(doc){
    this.doc=doc;this.cx=doc.context;this.pages=[];
    const seen=new Set();
    doc.catalog.Pages().traverse((node,ref)=>{if(node instanceof PDFPageLeaf&&!seen.has(ref)){seen.add(ref);this.pages.push({node,ref})}});
    this.index=new Map(this.pages.map((p,i)=>[p.ref,i]));
    this.shared=new Map(); // 同じ画像の一覧を何ページで使い回しているか
    for(const p of this.pages){const x=this.xobj(p.node);if(x)this.shared.set(x,(this.shared.get(x)||0)+1)}
  }
  get(o){try{return this.cx.lookup(o)}catch{}}
  at(d,k){return isDict(d)?this.get(d.get(N(k))):undefined}
  xobj(node){const x=this.at(node.Resources(),'XObject');return isDict(x)?x:null}
  // 名前付きの移動先を実際の移動先 [ページ …] に直す
  dest(d){
    d=this.get(d);
    if(d instanceof PDFName||d instanceof PDFString||d instanceof PDFHexString){this.names||=this.readNames();d=this.names.get(d instanceof PDFName?d.decodeText():d.decodeText())}
    if(isDict(d))d=this.at(d,'D');
    return isArr(d)&&isRef(d.get(0))&&this.index.has(d.get(0))?d:null;
  }
  readNames(){
    const m=new Map(),seen=new Set(),old=this.at(this.doc.catalog,'Dests');
    if(isDict(old))for(const [k,v] of old.entries())m.set(k.decodeText(),this.get(v));
    const walk=n=>{if(!isDict(n)||seen.has(n))return;seen.add(n);const a=items(this.at(n,'Names'));for(let i=0;i+1<a.length;i+=2){const k=this.get(a[i]);if(k?.decodeText)m.set(k.decodeText(),this.get(a[i+1]))}for(const k of items(this.at(n,'Kids')))walk(this.get(k))};
    walk(this.at(this.at(this.doc.catalog,'Names'),'Dests'));
    return m;
  }
  // このページで実際に使っている画像の名前。はっきり分からないときは null（全部残す）
  used(node){
    try{
      let s='';
      const c=this.get(node.get(N('Contents')));
      for(const x of isArr(c)?items(c).map(r=>this.get(r)):[c]){if(!(x instanceof PDFRawStream))return null;if(!x.contents.length)continue;const b=decodePDFRawStream(x).decode();for(let i=0;i<b.length;i+=32768)s+=String.fromCharCode.apply(null,b.subarray(i,i+32768));s+='\n'}
      const names=new Set();for(const m of s.matchAll(/\/([^\s()<>\[\]{}\/%]+)/g))names.add(m[1].replace(/#([0-9a-f]{2})/gi,(_,h)=>String.fromCharCode(parseInt(h,16))));
      for(const [k,v] of this.xobj(node).entries()){const f=this.get(v);if(names.has(k.asString().slice(1))&&f instanceof PDFStream&&f.dict.get(N('Subtype'))===N('Form')&&!f.dict.has(N('Resources')))return null}
      return names;
    }catch{return null}
  }
}

// ---- 出力するPDF1つ分
class Target{
  constructor(doc){this.doc=doc;this.cx=doc.context;this.kids=[];this.outline=[];this.fields=[];this.fieldNames=new Set();this.acro=null;this.oc=null}
  leaf(dict,ref){dict.set(N('Type'),N('Page'));dict.set(N('Parent'),this.doc.catalog.get(N('Pages')));this.cx.assign(ref,dict);}
  image(img,rot,opt){
    const cx=this.cx,{w,h,o}=img,turn=(o.r+rot/90)%4,side=turn%2,iw=side?h:w,ih=side?w:h;
    let pw,ph,dw,dh;const mg=opt.margin||0;
    if(opt.paper==='fit'){const k=Math.min(.75,(14400-2*mg)/Math.max(iw,ih));dw=Math.max(1,iw*k);dh=Math.max(1,ih*k);pw=Math.max(3,dw+2*mg);ph=Math.max(3,dh+2*mg)}
    else{const [a,b]=opt.paper==='letter'?[612,792]:[595.28,841.89],land=opt.orient==='land'||opt.orient!=='port'&&iw>ih;[pw,ph]=land?[b,a]:[a,b];const k=Math.min((pw-2*mg)/iw,(ph-2*mg)/ih);dw=iw*k;dh=ih*k}
    const map=(u,v)=>{if(o.m)u=-u;for(let i=0;i<turn;i++)[u,v]=[v,-u];return[u*dw,v*dh]},[ax,ay]=map(1,0),[cx1,cy1]=map(0,1),[ox,oy]=map(-.5,-.5);
    const f=n=>+n.toFixed(4),cm=[ax,ay,cx1,cy1,pw/2+ox,ph/2+oy].map(f).join(' ');
    if(!img.ref||img.home!==this){img.home=this;img.ref=img.make(cx)}
    const ref=cx.nextRef(),page=cx.obj({MediaBox:[0,0,f(pw),f(ph)],Resources:{XObject:{I:img.ref}},Contents:cx.register(cx.stream(`q ${cm} cm /I Do Q`))});
    return[ref,page];
  }
  // src の中から want=[{i:ページ番号, rot, ref:新しい場所}] だけを写す。使わないページにつながるものは入れない（消したページの中身が残らないように）
  graft(src,want,many){
    const cx=this.cx,map=new Map(),queue=[],first=new Map();
    for(const w of want)if(!first.has(w.i))first.set(w.i,w.ref);
    for(const [i,r] of first)map.set(src.pages[i].ref,r);
    const form=src.at(src.doc.catalog,'AcroForm'),dead=new Set();
    if(isDict(form))src.pages.forEach((p,i)=>{if(!first.has(i))for(const a of items(src.get(p.node.get(N('Annots')))))if(isRef(a))dead.add(a)});
    // スクリプト・プログラムの起動・添付ファイルは写さない。どこからつながっていても、写す直前にここで止める
    const banned=d=>{
      if(!isDict(d))return false;
      const s=src.at(d,'S'),type=src.at(d,'Subtype');
      if(s===N('JavaScript')||s===N('Launch')||type===N('FileAttachment')||type===N('RichMedia'))return true;
      if(s===N('URI')){const u=src.at(d,'URI');try{return /^\s*javascript:/i.test(u.decodeText())}catch{return false}}
      return type===N('Popup')&&banned(src.at(d,'Parent'));
    };
    // 開いたとき・入力したときなどに自動で動く操作の一覧（/AA）。同じ名前のフォントなどと間違えないよう、中身が操作だけかを見る
    const auto=v=>{const d=src.get(v);return isDict(d)&&d.entries().every(([,x])=>{const a=src.get(x);return isDict(a)&&a.has(N('S'))})};
    const ref=r=>{
      if(map.has(r))return map.get(r);
      const o=src.get(r);
      if(o===undefined||o===PDFNull||dead.has(r)||banned(o)||o instanceof PDFPageLeaf||o instanceof PDFPageTree||o instanceof PDFCatalog||isDict(o)&&/^\/(Page|Pages|Catalog|StructElem|StructTreeRoot)$/.test(String(o.get(N('Type')))))return map.set(r,PDFNull),PDFNull;
      const n=cx.nextRef();map.set(r,n);queue.push([o,n]);return n;
    };
    const dict=(d,skip)=>{const n=cx.obj({});for(const [k,v] of d.entries())if(!skip?.has(k)&&!(k===N('AA')&&auto(v))&&!SCRIPT.has(k)){const c=copy(v);if(c!==PDFNull)n.set(k,c)}return n};
    const copy=o=>{
      if(isRef(o))return ref(o);
      if(o instanceof PDFRawStream)return PDFRawStream.of(dict(o.dict,LENGTH),o.contents);
      if(o instanceof PDFStream)return PDFRawStream.of(dict(o.dict,LENGTH),o.getContents());
      if(isDict(o))return banned(o)?PDFNull:dict(o);
      if(isArr(o)){const a=PDFArray.withContext(cx);for(const x of items(o))a.push(copy(x));return a}
      return o.clone?o.clone(cx):o;
    };
    const drain=()=>{while(queue.length){const [o,n]=queue.pop();cx.assign(n,copy(o))}};
    const dest=d=>{const a=copy(d);return isRef(a.get(0))?a:null};
    const roots=new Map();
    const annots=(list,twice)=>{
      const out=PDFArray.withContext(cx);
      for(const r of items(list)){
        const a=src.get(r);if(!isDict(a)||banned(a))continue;
        const type=String(a.get(N('Subtype')));
        if(twice&&type==='/Widget')continue;
        if(type==='/Link'){
          const act=src.at(a,'A'),jump=isDict(act)&&act.get(N('S'))===N('GoTo'),to=a.has(N('Dest'))?a.get(N('Dest')):jump?act.get(N('D')):null;
          if(to){const d=src.dest(to),t=d&&dest(d);if(!t)continue;const n=dict(a,LINK);n.set(N('Dest'),t);out.push(cx.register(n));continue}
        }
        const n=twice?cx.register(dict(a,ANNOT)):copy(r);
        if(n===PDFNull)continue;out.push(n);
        if(type==='/Widget'&&isRef(r)&&isDict(form)){let top=r,seen=new Set([r]);for(;;){const p=src.get(top).get(N('Parent'));if(!isRef(p)||seen.has(p)||!isDict(src.get(p)))break;seen.add(top=p)}roots.set(top,copy(top))}
      }
      return out;
    };
    for(const w of want){
      const {node}=src.pages[w.i],twice=first.get(w.i)!==w.ref,n=dict(node,PAGE),x=src.xobj(node);
      for(const k of ['MediaBox','CropBox'])if(!node.has(N(k))){const v=node.getInheritableAttribute(N(k));if(v)n.set(N(k),copy(v))}
      const res=node.Resources();
      if(res){
        const used=x&&src.shared.get(x)>1&&first.size<src.pages.length?src.used(node):null;
        if(used){const r=dict(res,XOBJ),nx=cx.obj({});for(const [k,v] of x.entries())if(used.has(k.asString().slice(1)))nx.set(k,copy(v));r.set(N('XObject'),nx);n.set(N('Resources'),r)}
        else{const raw=node.getInheritableAttribute(N('Resources'));n.set(N('Resources'),copy(raw))}
      }
      const an=src.get(node.get(N('Annots')));if(an){const a=annots(an,twice);if(a.size())n.set(N('Annots'),a)}
      const base=src.get(node.getInheritableAttribute(N('Rotate'))),deg=((base instanceof PDFNumber?base.asNumber():0)+w.rot)%360;
      if(deg)n.set(N('Rotate'),PDFNumber.of((deg+360)%360));
      this.leaf(n,w.ref);
    }
    drain();
    // 入力フォーム
    if(roots.size){
      this.acro||=cx.obj({});
      const prune=(r,seen=new Set())=>{const d=cx.lookup(r);if(!isDict(d)||seen.has(r))return;seen.add(r);if(d.get(N('FT'))===N('Sig'))d.delete(N('V'));const k=cx.lookup(d.get(N('Kids')));if(isArr(k)){const live=items(k).filter(isRef),a=PDFArray.withContext(cx);live.forEach(x=>{a.push(x);prune(x,seen)});d.set(N('Kids'),a)}};
      const mine=[];
      for(const r of roots.values()){
        prune(r);const d=cx.lookup(r),t=cx.lookup(d.get(N('T')));
        if(t?.decodeText){let s=t.decodeText(),name=s;for(let i=2;this.fieldNames.has(name);i++)name=s+'_'+i;if(name!==s)d.set(N('T'),PDFHexString.fromText(name));mine.push(name)}
        this.fields.push(r);
      }
      mine.forEach(x=>this.fieldNames.add(x));
      const DR=copy(form.get(N('DR'))||PDFNull),dr=isRef(DR)?(drain(),cx.lookup(DR)):DR;
      if(isDict(dr)){drain();const to=this.acro.get(N('DR'))||cx.obj({});for(const [k,v] of dr.entries()){const a=cx.lookup(v),b=to.get(k);if(!isDict(a)){if(!b)to.set(k,v);continue}const m=b||cx.obj({});for(const [kk,vv] of a.entries())if(!m.has(kk))m.set(kk,vv);to.set(k,m)}this.acro.set(N('DR'),to)}
      for(const k of ['DA','Q','NeedAppearances'])if(!this.acro.has(N(k))&&form.has(N(k)))this.acro.set(N(k),copy(form.get(N(k))));
      drain();
    }
    // レイヤー（なくすと、隠してあったレイヤーが見えてしまう）
    const oc=src.at(src.doc.catalog,'OCProperties'),D=src.at(oc,'D');
    if(isDict(oc)){
      const all=items(src.at(oc,'OCGs')).filter(isRef),live=l=>l.filter(r=>isRef(r)&&isRef(map.get(r))),o=this.oc||={OCGs:[],OFF:[],Order:[],Locked:[],RBGroups:[],AS:[]};
      const on=new Set(items(src.at(D,'ON'))),off=src.at(D,'BaseState')===N('OFF')?all.filter(r=>!on.has(r)):items(src.at(D,'OFF'));
      const order=a=>{const n=PDFArray.withContext(cx);for(const x of items(a)){const v=src.get(x);if(isArr(v)){const c=order(v);if(c.size())n.push(c)}else if(isRef(x)){if(isRef(map.get(x)))n.push(map.get(x))}else if(v?.decodeText)n.push(copy(v))}return n};
      o.OCGs.push(...live(all).map(ref));o.OFF.push(...live(off).map(ref));o.Locked.push(...live(items(src.at(D,'Locked'))).map(ref));o.Order.push(...items(order(src.at(D,'Order'))));
      for(const g of items(src.at(D,'RBGroups'))){const l=live(items(src.get(g))).map(ref);if(l.length>1)o.RBGroups.push(l)}
      for(const g of items(src.at(D,'AS'))){const a=src.get(g);if(!isDict(a))continue;const l=live(items(src.at(a,'OCGs'))).map(ref);if(l.length){const n=dict(a,OCGS);n.set(N('OCGs'),cx.obj(l));o.AS.push(n)}}
      drain();
    }
    // しおり（残ったページを指すものだけ）
    let left=20000;const seen=new Set();
    const walk=(r,deep)=>{
      const out=[];
      while(isRef(r)&&!seen.has(r)&&left-->0&&deep<50){
        seen.add(r);const it=src.get(r);if(!isDict(it))break;
        const act=src.at(it,'A'),raw=it.has(N('Dest'))?it.get(N('Dest')):isDict(act)&&act.get(N('S'))===N('GoTo')?act.get(N('D')):null;
        const kids=walk(it.get(N('First')),deep+1),d=raw&&src.dest(raw),t=d&&dest(d),title=src.at(it,'Title'),count=src.at(it,'Count');
        if((t||kids.length)&&title)out.push({title:title.clone?title.clone(cx):title,t,kids,open:count instanceof PDFNumber&&count.asNumber()>0});
        r=it.get(N('Next'));
      }
      return out;
    };
    this.outline.push(...walk(src.at(src.doc.catalog,'Outlines')?.get?.(N('First')),0));drain();
    if(!many){ // 元が1つだけなら、言語と文書情報を引き継ぐ
      for(const k of ['Lang','ViewerPreferences','PageLayout'])if(src.doc.catalog.has(N(k)))this.doc.catalog.set(N(k),copy(src.doc.catalog.get(N(k))));
      const info=src.get(src.cx.trailerInfo.Info);if(isDict(info)){const n=cx.obj({});for(const k of ['Title','Author','Subject','Keywords','CreationDate'])if(info.has(N(k)))n.set(N(k),copy(src.get(info.get(N(k)))));cx.trailerInfo.Info=cx.register(n)}
      drain();
    }
  }
  async save(refs){
    const cx=this.cx,cat=this.doc.catalog,tree=cat.Pages();
    tree.set(N('Kids'),cx.obj(refs));tree.set(N('Count'),PDFNumber.of(refs.length));
    if(this.acro){this.acro.set(N('Fields'),cx.obj(this.fields));cat.set(N('AcroForm'),cx.register(this.acro))}
    if(this.oc?.OCGs.length){const {OCGs,...d}=this.oc;const D=cx.obj({});for(const [k,v] of Object.entries(d))if(v.length)D.set(N(k),cx.obj(v));cat.set(N('OCProperties'),cx.obj({OCGs,D}))}
    if(this.outline.length){
      const root=cx.nextRef(),put=(list,parent)=>{const rs=list.map(()=>cx.nextRef());let shown=0;list.forEach((o,i)=>{const d=cx.obj({});d.set(N('Title'),o.title);d.set(N('Parent'),parent);if(o.t)d.set(N('Dest'),o.t);if(i)d.set(N('Prev'),rs[i-1]);if(i<rs.length-1)d.set(N('Next'),rs[i+1]);if(o.kids.length){const k=put(o.kids,rs[i]);d.set(N('First'),k.rs[0]);d.set(N('Last'),k.rs.at(-1));d.set(N('Count'),PDFNumber.of(o.open?k.shown:-k.shown));if(o.open)shown+=k.shown}shown++;cx.assign(rs[i],d)});return{rs,shown}};
      const k=put(this.outline,root),d=cx.obj({Type:'Outlines'});d.set(N('First'),k.rs[0]);d.set(N('Last'),k.rs.at(-1));d.set(N('Count'),PDFNumber.of(k.shown));cx.assign(root,d);cat.set(N('Outlines'),root);
    }
    return new Blob([await this.doc.save({useObjectStreams:true,addDefaultPage:false,updateFieldAppearances:false})],{type:'application/pdf'});
  }
}
const set=(...k)=>new Set(k.map(N)),LENGTH=set('Length'),LINK=set('Dest','A','StructParent'),ANNOT=set('Parent','Popup','IRT','StructParent'),XOBJ=set('XObject'),OCGS=set('OCGs');
const PAGE=set('Parent','Resources','Annots','Rotate','StructParents','B','PieceInfo','Metadata','Tabs','AA','AF'),SCRIPT=set('OnInstantiate');

const fail=(err,file)=>Object.assign(new Error(err),{file});
async function open(f,no){
  try{
    if(f.img){const b=new Uint8Array(await f.blob.arrayBuffer());return(await jpeg(b))||(await png(b))||await pixels(f.blob)}
    return new Source(await PDFDocument.load(await f.blob.arrayBuffer(),{password:f.pw||'',updateMetadata:false,parseSpeed:Infinity}));
  }catch(e){console.warn(e);throw fail('broken',no)}
}
onmessage=async({data:{id,files,docs,opt}})=>{
  try{
    // 開いたままにするのは、あとの出力でも使うファイルだけ（多くのファイルの結合でもメモリーを使いすぎないように）
    const last=new Map(),cache=new Map(),out=[];docs.forEach((d,i)=>d.pages.forEach(p=>last.set(p[0],i)));
    const of=docs.reduce((s,d)=>s+new Set(d.pages.map(p=>p[0])).size+1,0);let step=0;
    for(const [di,d] of docs.entries()){
      const doc=await PDFDocument.create({updateMetadata:false}),to=new Target(doc),refs=Array(d.pages.length),by=new Map();
      d.pages.forEach(([f,i,rot],k)=>{by.has(f)||by.set(f,[]);by.get(f).push({k,i,rot})});
      for(const [f,list] of by){
        const src=cache.get(f)||await open(files[f],f);
        if(src instanceof Source){
          if(list.some(w=>!src.pages[w.i]))throw fail('broken',f);
          for(const w of list)refs[w.k]=w.ref=doc.context.nextRef();
          to.graft(src,list,by.size>1);
        }else for(const w of list){const [ref,page]=to.image(src,w.rot,opt);to.leaf(page,ref);refs[w.k]=ref}
        last.get(f)>di?cache.set(f,src):cache.delete(f);
        postMessage({id,step:++step,of});
      }
      out.push({name:d.name,blob:await to.save(refs)});postMessage({id,step:++step,of});
    }
    postMessage({id,out});
  }catch(e){console.warn(e);postMessage({id,err:e.file!==undefined?e.message:'fail',file:e.file})}
};
