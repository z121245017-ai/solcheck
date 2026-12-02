// PNG tEXt chunks are ancillary metadata. A standalone bitmap has no clickable hit areas.
export async function creditPng(blob,report) {
  const original=new Uint8Array(await blob.arrayBuffer()), encoder=new TextEncoder()
  const blocks=[]
  for(const [key,value] of [['Source',report.credit.label+' '+report.credit.url+' | '+report.credit.onchainLabel+' '+report.credit.onchainUrl],['Snapshot SHA-256',report.archiveSha256 || 'Live report']]){
    const body=encoder.encode(key+'\0'+value),chunk=new Uint8Array(12+body.length)
    const view=new DataView(chunk.buffer);view.setUint32(0,body.length)
    chunk.set(encoder.encode('tEXt'),4);chunk.set(body,8)
    let crc=0xffffffff
    for(const byte of chunk.subarray(4,-4)) {
      crc^=byte
      for(let i=0;i<8;i++) crc=(crc>>>1)^((crc&1)?0xedb88320:0)
    }
    view.setUint32(chunk.length-4,(crc^0xffffffff)>>>0);blocks.push(chunk)
  }
  return new Blob([original.subarray(0,-12),...blocks,original.subarray(-12)],{type:'image/png'})
}
export async function linkedCard(blob,report){
  const image=await new Promise((ok,fail)=>{const reader=new FileReader();reader.onload=()=>ok(reader.result);reader.onerror=fail;reader.readAsDataURL(blob)})
  const html='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SolCheck token report</title><main style="max-width:760px;margin:1em auto;font:16px system-ui"><img alt="SolCheck token report" style="display:block;width:100%" src="'+image+'"><p><a href="'+report.credit.url+'">'+report.credit.label+'</a> · <a href="'+report.credit.onchainUrl+'">'+report.credit.onchainLabel+'</a></p></main></html>'
  return new Blob([html],{type:'text/html;charset=utf-8'})
}
