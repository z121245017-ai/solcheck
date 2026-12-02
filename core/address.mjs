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

function candidate(raw, kind = 'mint') {
  const mint = ({SOL, USDC})[raw] || raw
  return isMintAddress(mint) ? {kind, address:mint} : null
}

export function fromDexUrl(input) {
  let u
  try { u = new URL(input) } catch { return null }
  if (u.protocol !== 'https:' || u.username || u.password) return null
  const host = u.hostname.replace(/^www\./,'')
  const path = u.pathname.split('/').filter(Boolean)
  const last = path.at(-1)
  if (['jup.ag','swap.jup.ag'].includes(host)) {
    if (['tokens','token'].includes(path[0]) && path.length === 2) return candidate(last)
    if (['swap','ultra'].includes(path[0]) || !path.length) {
      return candidate(u.searchParams.get('outputMint') || u.searchParams.get('buy') || last?.split('-').at(-1))
    }
  }
  if (['raydium.io','app.raydium.io'].includes(host)) {
    const output = u.searchParams.get('outputMint') || u.searchParams.get('outputCurrency')
    if (output) return candidate(output)
    return candidate(u.searchParams.get('pool_id') || u.searchParams.get('poolId'),'pool')
  }
  if (host === 'dexscreener.com' && path.length === 2 && path[0] === 'solana') return candidate(last,'pool')
  if (host === 'birdeye.so' && path.length === 2 && path[0] === 'token' && [null,'solana'].includes(u.searchParams.get('chain'))) return candidate(last)
  if (host === 'pump.fun' && path.length === 2 && path[0] === 'coin') return candidate(last)
  return null
}
export function rpcUrl(value) {
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw new Error('Use an HTTPS RPC address without embedded login details or a fragment.')
  return url.href
}
