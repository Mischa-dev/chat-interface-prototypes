// The existing favicon's pixel room, centered inside a maskable safe area. No emoji/fonts.
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
const crc = b => { let c = -1; for (const x of b) { c ^= x; for (let i=0;i<8;i++) c=(c>>>1)^((c&1)?0xedb88320:0); } return (c^-1)>>>0; };
const chunk = (name, data) => { const n=Buffer.from(name), l=Buffer.alloc(4), c=Buffer.alloc(4); l.writeUInt32BE(data.length); c.writeUInt32BE(crc(Buffer.concat([n,data]))); return Buffer.concat([l,n,data,c]); };
for (const size of [192,512]) {
  const pixels=Buffer.alloc(size*(size*4+1));
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
    const a=Math.floor((x/size-.1)/.8*16),b=Math.floor((y/size-.1)/.8*16);
    let color=[42,32,80];
    if(a>=3&&a<13&&b>=9&&b<13) color=[23,15,39];
    if(a>=9&&a<12&&b>=4&&b<7) color=[248,194,122];
    if((a>=4&&a<6&&b>=7&&b<9)||(a>=6&&a<8&&b>=6&&b<9)) color=[76,42,92];
    const i=y*(size*4+1)+1+x*4;pixels.set([...color,255],i);
  }
  const header=Buffer.alloc(13);header.writeUInt32BE(size);header.writeUInt32BE(size,4);header[8]=8;header[9]=6;
  writeFileSync(new URL(`../static/icon-${size}.png`,import.meta.url),Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]));
}
