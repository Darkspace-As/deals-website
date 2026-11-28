import {writeFileSync} from 'node:fs';
import {deflateSync} from 'node:zlib';
function chunk(name,data){
 const type=Buffer.from(name),size=Buffer.alloc(4),end=Buffer.alloc(4);size.writeUInt32BE(data.length);
 let c=0xffffffff;for(const b of Buffer.concat([type,data])){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}
 end.writeUInt32BE((c^0xffffffff)>>>0);return Buffer.concat([size,type,data,end]);
}
for(const size of [192,512]){
 const hdr=Buffer.alloc(13);hdr.writeUInt32BE(size,0);hdr.writeUInt32BE(size,4);hdr[8]=8;hdr[9]=2;
 const raw=Buffer.alloc(size*(size*3+1));for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const X=(x+.5)*192/size-96,Y=(y+.5)*192/size-96,r=Math.hypot(X,Y),t=Math.max(0,Math.min(1,(X-Y)/86));
  const d=Math.min(Math.abs(r-60),Math.abs(r-35),Math.abs(r-10),Math.hypot(X-43*t,Y+43*t));const v=Math.round(33+203*Math.max(0,Math.min(1,3.8-d)));const i=y*(size*3+1)+1+x*3;raw.fill(v,i,i+3);
 }
 writeFileSync(new URL('../public/icon-'+size+'.png',import.meta.url),Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]));
}
