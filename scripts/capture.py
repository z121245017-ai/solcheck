"""Capture unmodified public HTTP response bodies. Run from the repository root."""
from pathlib import Path
from datetime import datetime, timezone
from urllib import request, error
import argparse
import hashlib
import json
import time
import sys

DATA = Path('packages/core/data')
GT = 'https://api.geckoterminal.com/api/v2/networks/solana'
RPC = 'https://api.mainnet-beta.solana.com'
SEEDS = {
    'SOL': 'So11111111111111111111111111111111111111112',
    'USDC': 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    'JUP': 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
}
def utc():
    return datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z')

def collect(url, payload=None):
    stamp = utc()
    req = request.Request(url, data=json.dumps(payload).encode() if payload else None,
                          headers={'Accept':'application/json','Content-Type':'application/json','User-Agent':'SolCheck/1.0'})
    record = {'url':url, 'at':stamp, 'method':'POST' if payload else 'GET', 'request':payload}
    try:
        resp = request.urlopen(req, timeout=12)
    except error.HTTPError as exc:
        resp = exc
    except (OSError, ValueError) as exc:
        return {**record, 'error':str(exc)[:180]}
    with resp:
        raw = resp.read()
        record.update(http=resp.status, serverDate=resp.headers.get('Date'), at=utc(),
                      sha256=hashlib.sha256(raw).hexdigest(), raw=raw.decode('utf-8'))
        if resp.status == 429:
            record['retryAfter'] = resp.headers.get('Retry-After')
    return record

def data(record):
    try:
        return json.loads(record.get('raw','{}')).get('data')
    except (ValueError, AttributeError):
        return None

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--output',required=True)
    parser.add_argument('--initial',type=Path)
    args=parser.parse_args()
    target=Path(args.output)
    if target.exists():
        sys.exit('Choose a new output filename to retain the existing capture.')
    seed=json.loads(args.initial.read_text()) if args.initial else {}
    trend=seed.get('trending') or collect(GT+'/trending_pools?page=1')
    rows=data(trend) or []
    if not rows:
        sys.exit('No trending source returned. No sample identities have been invented.')
    mints=dict(SEEDS)
    # Pick one established, one popular and one very young pool for a varied sample.
    for preferred, fallback in [('Bonk',0),('CLAUDIA',2),('BUFFETT',6)]:
        candidates=[p for p in rows if p['attributes']['name'].split(' / ')[0].lower()==preferred.lower()]
        choice=(candidates or rows[fallback:]+rows[:fallback])[0]
        address=choice['relationships']['base_token']['data']['id'].removeprefix('solana_')
        mints[choice['attributes']['name'].split(' / ')[0]]=address
    snapshot={'schema':1,'startedAt':utc(),'discovery':trend,'tokens':[]}
    for name,mint in mints.items():
        receipts={}
        for key,method,args_rpc in [
            ('mint','getAccountInfo',[mint,{'encoding':'jsonParsed','commitment':'confirmed'}]),
            ('largest','getTokenLargestAccounts',[mint,{'commitment':'confirmed'}]),
            ('supply','getTokenSupply',[mint,{'commitment':'confirmed'}])]:
            receipts[key]=seed.get(name+'_'+key) or collect(RPC,{'id':1,'jsonrpc':'2.0','method':method,'params':args_rpc})
            time.sleep(.25)
        for key,suffix in [('token',''),('info','/info'),('pools','/pools?page=1')]:
            r=seed.get(name+'_'+key,{})
            if r.get('http')!=200:
                time.sleep(4)
                r=collect(GT+'/tokens/'+mint+suffix)
                if r.get('http')==429:
                    time.sleep(max(12,min(120,int(r.get('retryAfter') or 60))))
                    r=collect(GT+'/tokens/'+mint+suffix)
            receipts[key]=r
        pools=[p for p in data(receipts['pools']) or [] if any(p['relationships'][side]['data']['id']=='solana_'+mint for side in ('base_token','quote_token'))]
        if pools:
            pool=max(pools,key=lambda p: float(p['attributes'].get('reserve_in_usd') or 0))
            time.sleep(4)
            trade_url=GT+'/pools/'+pool['attributes']['address']+'/trades'
            r=collect(trade_url)
            if r.get('http')==429:
                time.sleep(max(12,min(120,int(r.get('retryAfter') or 60))))
                r=collect(trade_url)
            receipts['trades']=r
        snapshot['tokens'].append({'mint':mint,'receipts':receipts})
        print(name,mint,{k:v.get('http',v.get('error')) for k,v in receipts.items()},flush=True)
    times=[trend['at']]+[r['at'] for token in snapshot['tokens'] for r in token['receipts'].values()]
    first=min(datetime.fromisoformat(t.replace('Z','+00:00')) for t in times)
    snapshot['startedAt']=first.isoformat(timespec='microseconds').replace('+00:00','Z')
    snapshot['finishedAt']=utc()
    target.parent.mkdir(parents=True,exist_ok=True)
    target.write_text(json.dumps(snapshot,ensure_ascii=False,separators=(',',':'))+'\n')
    print('Snapshot bytes',target.stat().st_size,'SHA-256',hashlib.sha256(target.read_bytes()).hexdigest(),flush=True)

if __name__=='__main__':
    main()
