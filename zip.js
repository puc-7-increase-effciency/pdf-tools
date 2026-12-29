// 無圧縮ZIPの作成（PDF・JPG・PNG は圧縮済みなのでそのまま入れる）と、CRC32
const TAB=new Uint32Array(256).map((_,n)=>{for(let k=0;k<8;k++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n});
export function crc32(b,c=0){c=~c;for(let i=0;i<b.length;i++)c=TAB[(c^b[i])&255]^(c>>>8);return ~c>>>0}
export async function zip(files){ // files: [{name, blob}]
  const parts=[],dir=[],d=new Date(),enc=new TextEncoder();let at=0,dirSize=0;
  const time=d.getHours()<<11|d.getMinutes()<<5|d.getSeconds()>>1,date=(d.getFullYear()-1980)<<9|(d.getMonth()+1)<<5|d.getDate();
  if(files.length>65535||files.reduce((s,f)=>s+f.blob.size,0)>0xf0000000)throw new Error('zip too large');
  for(const {name,blob} of files){
    const n=enc.encode(name),crc=crc32(new Uint8Array(await blob.arrayBuffer()));
    const h=(size,sig,off)=>{const v=new DataView(new ArrayBuffer(size));v.setUint32(0,sig,true);v.setUint16(off,20,true);v.setUint16(off+2,0x800,true);v.setUint16(off+6,time,true);v.setUint16(off+8,date,true);v.setUint32(off+10,crc,true);v.setUint32(off+14,blob.size,true);v.setUint32(off+18,blob.size,true);v.setUint16(off+22,n.length,true);return v};
    const c=h(46,0x02014b50,6);c.setUint16(4,20,true);c.setUint32(42,at,true);
    parts.push(h(30,0x04034b50,4),n,blob);dir.push(c,n);at+=30+n.length+blob.size;dirSize+=46+n.length;
  }
  const e=new DataView(new ArrayBuffer(22));e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,dirSize,true);e.setUint32(16,at,true);
  return new Blob([...parts,...dir,e],{type:'application/zip'});
}
