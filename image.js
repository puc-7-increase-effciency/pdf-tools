// 画像をPDFに入れる形にする。JPGと普通のPNGは圧縮データをそのまま使い、画質を変えない。返す： {w,h,o:{m:左右反転,r:時計回りに90°×r},make(cx)→参照}
import {PDFName,PDFRawStream} from './lib/pdf-lib.js?v=30805f7bcb';
const NONE={m:0,r:0},EXIF=[NONE,NONE,{m:1,r:0},{m:0,r:2},{m:1,r:2},{m:1,r:3},{m:0,r:1},{m:1,r:1},{m:0,r:3}];
const join=l=>{const r=new Uint8Array(l.reduce((s,b)=>s+b.length,0));let n=0;for(const b of l){r.set(b,n);n+=b.length}return r};
const stream=(cx,dict,data)=>cx.register(PDFRawStream.of(cx.obj(dict),data));
const image=(w,h,bits,cs,filter,more)=>({Type:'XObject',Subtype:'Image',Width:w,Height:h,BitsPerComponent:bits,ColorSpace:cs,Filter:filter,...more});
const DEVICE={1:'DeviceGray',3:'DeviceRGB',4:'DeviceCMYK'},text=(b,i,n)=>String.fromCharCode(...b.subarray(i,i+n));

function orientation(b){ // Exif の TIFF 部分から向きを読む
  try{
    const v=new DataView(b.buffer,b.byteOffset,b.length),le=v.getUint16(0)===0x4949;let p=v.getUint32(4,le);
    for(let n=v.getUint16(p,le),i=0;i<n;i++)if(v.getUint16(p+2+i*12,le)===0x112)return v.getUint16(p+10+i*12,le);
  }catch{}
  return 1;
}
// 撮影場所などの Exif・XMP・コメントは写さない（向きと色のプロファイルだけ引き継ぐ）
export function jpeg(b){
  if(b[0]!==0xff||b[1]!==0xd8)return null;
  const keep=[b.subarray(0,2)],icc=[];let i=2,w=0,h=0,n=0,o=1,adobe=false;
  while(i<b.length){
    if(b[i]!==0xff)throw new Error('jpeg');
    while(b[i+1]===0xff)i++;
    const m=b[i+1],len=b[i+2]<<8|b[i+3],end=i+2+len,d=i+4;
    if(m===0xda){keep.push(b.subarray(i));break}
    if(m>=0xc0&&m<=0xcf&&m!==0xc4&&m!==0xc8&&m!==0xcc){h=b[d+1]<<8|b[d+2];w=b[d+3]<<8|b[d+4];n=b[d+5]}
    if(m===0xe1){if(text(b,d,4)==='Exif')o=orientation(b.subarray(d+6,end))}
    else if(m===0xe2){if(text(b,d,11)==='ICC_PROFILE')icc[b[d+12]]=b.subarray(d+14,end)}
    else if(m===0xee){if(text(b,d,5)==='Adobe')adobe=true;keep.push(b.subarray(i,end))}
    else if(!(m>=0xe3&&m<=0xef||m===0xfe))keep.push(b.subarray(i,end));
    i=end;
  }
  if(!w||!h||!DEVICE[n])throw new Error('jpeg');
  const data=join(keep),prof=join(icc.filter(Boolean)),fits=prof.length>128&&text(prof,16,4)==={1:'GRAY',3:'RGB ',4:'CMYK'}[n];
  return{w,h,o:EXIF[o]||NONE,make:cx=>stream(cx,image(w,h,8,fits?['ICCBased',stream(cx,{N:n,Alternate:DEVICE[n]},prof)]:DEVICE[n],'DCTDecode',n===4&&adobe?{Decode:[1,0,1,0,1,0,1,0]}:{}),data)};
}
export function png(b){
  if(b[0]!==0x89||text(b,1,3)!=='PNG')return null;
  const v=new DataView(b.buffer,b.byteOffset,b.length),idat=[];let i=8,w,h,bits,type,plte,icc,plain=true;
  while(i+8<=b.length){
    const len=v.getUint32(i),k=text(b,i+4,4),d=b.subarray(i+8,i+8+len);
    if(k==='IHDR'){w=v.getUint32(i+8);h=v.getUint32(i+12);bits=d[8];type=d[9];if(d[12]||type>3)plain=false}
    else if(k==='PLTE')plte=d;
    else if(k==='tRNS'||k==='acTL')plain=false;
    else if(k==='iCCP')icc=d.subarray(d.indexOf(0)+2);
    else if(k==='IDAT')idat.push(d);
    else if(k==='IEND')break;
    i+=12+len;
  }
  if(!plain||!idat.length||type===3&&!plte)return null;
  const n=type===2?3:1,data=join(idat);
  return{w,h,o:NONE,make:cx=>{
    const c=type===0?1:3,cs=icc?['ICCBased',stream(cx,{N:c,Alternate:DEVICE[c],Filter:'FlateDecode'},icc)]:DEVICE[c];
    return stream(cx,image(w,h,bits,type===3?['Indexed',cs,plte.length/3-1,stream(cx,{},plte)]:cs,'FlateDecode',{DecodeParms:{Predictor:15,Colors:n,BitsPerComponent:bits,Columns:w}}),data);
  }};
}
// 透明部分のあるPNG・WebP・GIFなど。ブラウザに読ませて、色と透明度を分けて劣化なしで入れる
export async function pixels(blob){
  const bmp=await createImageBitmap(blob),w=bmp.width,h=bmp.height,c=new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true});
  c.drawImage(bmp,0,0);bmp.close();
  const p=c.getImageData(0,0,w,h).data,rgb=new Uint8Array(w*h*3),a=new Uint8Array(w*h);let clear=false;
  for(let i=0,j=0,k=0;k<a.length;i+=4){rgb[j++]=p[i];rgb[j++]=p[i+1];rgb[j++]=p[i+2];if((a[k++]=p[i+3])<255)clear=true}
  const color=await pack(rgb,w*3,3),mask=clear&&await pack(a,w,1),parms=n=>({DecodeParms:{Predictor:15,Colors:n,BitsPerComponent:8,Columns:w}});
  return{w,h,o:NONE,make:cx=>stream(cx,image(w,h,8,'DeviceRGB','FlateDecode',{...parms(3),...(mask&&{SMask:stream(cx,image(w,h,8,'DeviceGray','FlateDecode',parms(1)),mask)})}),color)};
}
async function pack(d,row,n){ // 行ごとに左・上との差のうち小さいほうを選んでから圧縮する
  const h=d.length/row,out=new Uint8Array(d.length+h);
  for(let y=0,o=0;y<h;y++){
    const s=y*row;let left=0,up=0;
    for(let x=0;x<row;x++){const v=d[s+x],l=v-(x>=n?d[s+x-n]:0)<<24>>24,u=v-(y?d[s+x-row]:0)<<24>>24;left+=l<0?-l:l;up+=u<0?-u:u}
    const f=up<left?2:1;out[o++]=f;
    for(let x=0;x<row;x++)out[o++]=d[s+x]-(f===2?(y?d[s+x-row]:0):(x>=n?d[s+x-n]:0));
  }
  return new Uint8Array(await new Response(new Blob([out]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
}
