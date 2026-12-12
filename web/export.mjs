import {creditPng} from './png-metadata.mjs'
import {markdown} from './core/report.mjs'
export function download(blob, filename) {
  const a=document.createElement('a'), url=URL.createObjectURL(blob)
  a.href=url; a.download=filename
  document.body.append(a); a.click(); a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}
export async function png(report) {
  await document.fonts.ready
  const width=1120, margin=62, canvas=document.createElement('canvas')
  const ctx=canvas.getContext('2d')
  const rows=[]
  function paragraph(text,size,weight,color,gap=12) {
    const font=weight+' '+size+'px "DM Sans", Arial, sans-serif'
    ctx.font=font
    let current=''
    for (const word of String(text).split(/\s+/)) {
      if (current && ctx.measureText(current+' '+word).width>width-2*margin) {
        rows.push({text:current,font,color,height:Math.ceil(size*1.32)}); current=word
      } else current=current?current+' '+word:word
    }
    rows.push({text:current,font,color,height:Math.ceil(size*1.32)+gap})
  }
  const tone={CLEAR:'#285d47',CAUTION:'#795512',AVOID:'#863a2d'}[report.verdict]
  paragraph('SolCheck  /  Pre-swap token check',26,620,'#334534',18)
  paragraph(report.verdict+'  ·  '+report.facts.symbol,61,680,tone)
  paragraph(report.mode+'   '+report.asOf,23,500,'#424d41')
  paragraph(report.facts.mint,21,510,'#424d41',23)
  for (const c of report.cards) {
    paragraph(c.status+'   '+c.title,27,700,'#242b23',4)
    paragraph(c.answer,25,450,'#424d41',19)
  }
  paragraph('Data provided by CoinGecko  ·  coingecko.com/en/api/',23,660,'#284f38',1)
  paragraph('Powered by GeckoTerminal  ·  geckoterminal.com',20,490,'#284f38',5)
  if (report.archiveSha256) paragraph('Snapshot SHA-256  '+report.archiveSha256,17,500,'#51594e',2)
  canvas.width=width; canvas.height=margin*2+rows.reduce((n,r)=>n+r.height,0)
  ctx.fillStyle='#f8f8f2';ctx.fillRect(0,0,width,canvas.height)
  ctx.fillStyle=tone;ctx.fillRect(0,0,14,canvas.height)
  ctx.textBaseline='top'
  let y=margin
  for (const r of rows) {ctx.font=r.font;ctx.fillStyle=r.color;ctx.fillText(r.text,margin,y);y+=r.height}
  const blob=await new Promise((ok,fail)=>canvas.toBlob(b=>b?ok(b):fail(new Error('PNG export unavailable')),'image/png'))
  return creditPng(blob,report)
}
export function reportText(report,kind) {
  if(kind==='json') return JSON.stringify(report,null,2)+'\n'
  if(kind==='md') return markdown(report)
  throw Error('Unsupported report format.')
}
export function exportData(report,kind) {
  const stem='SolCheck-'+report.facts.symbol.replace(/[^a-zA-Z0-9_.-]/g,'_')+'-'+report.verdict
  if(kind==='json') download(new Blob([reportText(report,kind)],{type:'application/json'}),stem+'.json')
  if(kind==='md') download(new Blob([reportText(report,kind)],{type:'text/markdown;charset=utf-8'}),stem+'.md')
  return stem
}
