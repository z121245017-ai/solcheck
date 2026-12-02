import {deflateSync} from 'node:zlib'
function chunk(name,data) {
  const nameBytes=Buffer.from(name), out=Buffer.alloc(data.length+12)
  out.writeUInt32BE(data.length);nameBytes.copy(out,4);data.copy(out,8)
  let crc=0xffffffff
  for(const n of Buffer.concat([nameBytes,data])) {
    crc^=n
    for(let i=0;i<8;i++) crc=(crc>>>1)^((crc&1)?0xedb88320:0)
  }
  out.writeUInt32BE((crc^0xffffffff)>>>0,out.length-4);return out
}
export function icon(size) {
  const stride=size*4+1, pixels=Buffer.alloc(stride*size)
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
    const channels=[0,0,0,0]
    for(let dy=0;dy<4;dy++) for(let dx=0;dx<4;dx++) {
      const u=(x+(dx+.5)/4)*32/size,v=(y+(dy+.5)/4)*32/size
      const d=Math.hypot(Math.max(7-u,0,u-25),Math.max(7-v,0,v-25))
      if(d>7) continue
      const band=[9,15,21].findIndex(h=>v>=h && v<=h+3)
      const xx=u+(v-([9,15,21][band]??0))*.45
      const rgb=band>=0 && xx>=8 && xx<= (band===1?20:25)?[229,243,189]:[38,58,48]
      for(let c=0;c<3;c++) channels[c]+=rgb[c]
      channels[3]+=255
    }
    const offset=y*stride+1+x*4, alpha=channels[3]/255
    for(let c=0;c<3;c++) pixels[offset+c]=alpha?Math.round(channels[c]/alpha):0
    pixels[offset+3]=Math.round(channels[3]/16)
  }
  const header=Buffer.alloc(13);header.writeUInt32BE(size);header.writeUInt32BE(size,4);header[8]=8;header[9]=6
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))])
}
