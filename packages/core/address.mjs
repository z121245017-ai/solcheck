export const SOL = 'So11111111111111111111111111111111111111112'
export const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
export const PROGRAMS = new Set(['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA','TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'])
const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

export function isMintAddress(value) {
  if (typeof value !== 'string' || value.length < 32 || value.length > 44) return false
  let number = 0n
  for (const char of value) {
    const digit = alphabet.indexOf(char)
    if (digit < 0) return false
    number = number * 58n + BigInt(digit)
  }
  let bytes = value.match(/^1*/)[0].length
  while (number > 0n) { bytes++; number >>= 8n }
  return bytes === 32
}

function candidate(raw, kind = 'mint', symbols = false) {
  const address = symbols && raw === 'SOL' ? SOL : symbols && raw === 'USDC' ? USDC : raw
  return isMintAddress(address) ? {kind,address} : null
}

// Accept only a complete, unambiguous output on a supported route. Never scan
// fragments, redirect targets or a suffix of a longer Base58 string.
export function fromDexUrl(input) {
  if (typeof input !== 'string' || !/^https:\/\//i.test(input) || /[\s\\]/.test(input)) return null
  let u
  try { u = new URL(input) } catch { return null }
  if (u.username || u.password || u.port) return null
  const host = u.hostname.replace(/^www\./,'')
  const path = u.pathname.slice(1).replace(/\/$/,'')
  if (path.includes('//') || /%2f|%5c/i.test(path)) return null
  const parts = path.split('/')
  const values = names => names.flatMap(name=>u.searchParams.getAll(name))
  const unique = (outputs, kind='mint') => {
    const candidates=outputs.map(o=>candidate(o,kind,kind==='mint'))
    const first=candidates[0]
    return first && candidates.every(c=>c?.address===first.address) ? first : null
  }
  if (['jup.ag','swap.jup.ag'].includes(host)) {
    if (['tokens','token'].includes(parts[0]) && parts.length===2) return candidate(parts[1])
    if ((path && !['swap','ultra'].includes(parts[0])) || parts.length>2) return null
    const outputs=values(['outputMint','buy'])
    if (parts.length===2) {
      const pair=parts[1].split('-')
      if (pair.length>2 || (pair.length===2 && !/^[a-zA-Z0-9]{1,44}$/.test(pair[0]))) return null
      outputs.push(pair.at(-1))
    }
    return unique(outputs)
  }
  if (['raydium.io','app.raydium.io'].includes(host)) {
    if (!['','swap','liquidity','liquidity/increase','liquidity/decrease','clmm','concentrated'].includes(path)) return null
    const outputs=values(['outputMint','outputCurrency'])
    return outputs.length ? unique(outputs) : unique(values(['pool_id','poolId']),'pool')
  }
  if (parts.length !== 2) return null
  const [route,address]=parts
  if (host==='dexscreener.com' && route==='solana') return candidate(address,'pool')
  if (host==='birdeye.so' && route==='token' && values(['chain']).every(v=>v==='solana')) return candidate(address)
  if (host==='pump.fun' && route==='coin') return candidate(address)
  return null
}
export function rpcUrl(value) {
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw new Error('Use an HTTPS RPC address without embedded login details or a fragment.')
  return url.href
}
