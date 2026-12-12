# SolCheck — Pre-Swap Solana Token Check

Paste a Solana token address to see who controls it, how easily it trades, who holds it, whether people are selling, and whether the exact address has an established market. One shared engine powers an installable Chrome MV3 action and a static web app.

**Try it in under a minute.** Run `npm start` from the project with Node 24. Open <http://127.0.0.1:4173> and select **CLAUDIA**, then **BUFFETT**. Both examples replay dated data. Switch to **Live** to check a mint against current public sources. No wallet, payment, sign-in or API key is needed.

[Data provided by CoinGecko](https://www.coingecko.com/en/api/) · [Powered by GeckoTerminal](https://www.geckoterminal.com/) · [Official Track 3 listing](https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data)

Open [the young-pool replay](http://127.0.0.1:4173/?sample=BUFFETT) after starting the local server. Each of the six snapshot buttons works without a key. Copy or download either JSON or Markdown directly from the report.

## Run locally and load Chrome

1. Unzip the delivery and enter its root, where `package.json` sits. The included `web/` and `extension/` already contain all scripts, assets, font files and the frozen data.
2. **Web.** Run `npm start`, or serve `web/` with any static HTTPS host or local HTTP server. To change the loopback port use `PORT=4178 npm start`. For GitHub Pages, the published folder must contain the **contents of** `web/`, including `.nojekyll`. All application paths are relative, including on a project subpath. A local server is needed for ES modules when previewing the directory.
3. **Chrome.** Open `chrome://extensions`, enable **Developer mode**, select **Load unpacked**, and choose the `extension/` folder containing `manifest.json`. Pin SolCheck. On a supported DEX, open its toolbar icon and press **Use current tab**. Pasting a mint also works on its own.
4. **Settings.** Enter an optional complimentary CoinGecko Analyst key and, if desired, a trusted mainnet HTTPS RPC. Extension settings use `chrome.storage.local` restricted to trusted extension contexts. Web settings use this origin’s `localStorage`. **Reset to public** removes the saved key. `.env.example` documents the fields. The build does not read an environment file or inject credentials.
5. **Export.** Copy the complete report or download PNG, JSON or Markdown. The PNG carries the credits visibly and in PNG metadata. In its preview, **Save card with clickable credits** saves a standalone HTML file embedding the same image. PNG pixels have no browser hyperlink mechanism. The preview, HTML, JSON and Markdown preserve the source URLs.

## How CoinGecko API is used

Public requests go to `https://api.geckoterminal.com/api/v2`. Analyst requests go directly to `https://pro-api.coingecko.com/api/v3`. The user’s Analyst key is sent only to that origin using the `x-cg-pro-api-key` header. No redirects or cross-site credentials are followed. Public requests and all release acceptance runs use zero paid API calls. An owner-supplied key uses that plan’s quota.

| Path after the base URL | Mode | Used for |
|---|---|---|
| `/networks/solana/tokens/{mint}` | Public | Exact address, listing ID, market cap, FDV and price |
| `/networks/solana/tokens/{mint}/info` | Public | Security fields, GeckoTerminal score and timestamped holder distribution |
| `/networks/solana/tokens/{mint}/pools?page=1` | Public | Matching pools, depth, timestamps, token-oriented trading counts and USD volume |
| `/networks/solana/pools/{pool}/trades` | Public | Direction and size from actual token legs of recent trades |
| `/networks/solana/trending_pools?page=1` | Public, capture time | Discover real long-tail sample addresses |
| `/networks/solana/pools/{pool}` | Public, DEX pair detection | Resolve a Solana pair URL to its verified base mint |
| `/onchain/networks/solana/tokens/{mint}/info` | Analyst | Security and holder metadata |
| `/onchain/networks/solana/tokens/{mint}/top_holders` | Analyst | Ranked holder percentages |
| `/onchain/networks/solana/tokens/{mint}/pools?page=1` | Analyst | Pool selection, depth and activity |
| `/onchain/networks/solana/pools/{pool}/trades` | Analyst | The selected pool’s detailed trades |
| `/simple/token_price/solana?contract_addresses={mint}&vs_currencies=usd` | Analyst | Token price cross-reference |

A failed Analyst request falls back per endpoint where a public equivalent exists. The report records each attempted provider and its outcome. A Pro-only field can remain unavailable. Analyst routing, failure, fallback, ranked holders and key isolation were exercised with explicit test responses. A credentialed Analyst service call was outside this zero-cost acceptance run. [CoinGecko token info](https://docs.coingecko.com/reference/token-info-contract-address) · [Ranked holders](https://docs.coingecko.com/reference/top-token-holders-token-address) · [Attribution guide](https://brand.coingecko.com/resources/attribution-guide)

## How Solana is used

The default preset reads the mint first from `https://api.mainnet-beta.solana.com`. A failed or unreadable mint response is retried at `https://moltnode.ag/solana`. The largest accounts and supply go directly to MoltNode, a public mainnet RPC with no client key. A custom HTTPS RPC handles all three reads on its own. The application requests confirmed commitment. [MoltNode endpoint](https://moltnode.ag/solana)

- `getAccountInfo` uses `jsonParsed`. The evaluator checks the mint is initialized, belongs to SPL Token or Token-2022, and reads mint authority, freeze authority, decimals, raw supply and mint extensions. Permanent delegate, non-transferable accounts, default frozen accounts and transfer fee schedules are surfaced. Uninterpreted transfer controls prevent an all-clear result.
- `getTokenLargestAccounts` and `getTokenSupply` produce an exact integer fraction for the largest ten nonzero token accounts. Both slot numbers appear in the evidence. Decimals cancel. The displays round for reading while the RPC threshold comparison uses the original integers. Accounts can include custodians and pool vaults. Ranked holders take priority in Analyst mode. Otherwise RPC is tried before a recent, timestamped public GeckoTerminal holder distribution. A zero-supply native wrapped-SOL mint cannot supply the RPC denominator.
- Solana's official public endpoints disable `getTokenLargestAccounts`. All six frozen captures recorded HTTP 429 and used an indexed distribution. Live reads pair balances with supply from the same endpoint. The parsed mint can supply the denominator when its endpoint and decimals match. If the balance inputs remain unavailable, the report can use a dated GeckoTerminal distribution. An indexed authority flag is labelled with its source. An explicit on-chain `null` means the authority is disabled. A missing or invalid value remains unconfirmed. [Solana largest accounts](https://solana.com/developers/docs/rpc/http/gettokenlargestaccounts) · [Solana mint account](https://solana.com/docs/rpc/http/getaccountinfo)
- `activeTab` gives access to the current URL after the user invokes the extension. Jupiter output mint routes, Raydium output-mint or pool URLs, Dexscreener Solana pairs, Birdeye Solana token links and pump.fun coin links are recognized. Pair URLs are resolved through the pool endpoint. Unrecognized or ambiguous pages ask for a mint. No DEX content scripts or persistent DEX host access are required. The optional HTTPS host capability is requested for the **exact** RPC origin only when the user saves a custom endpoint. Switching endpoints releases the previous custom grant.

### Keyless mainnet verification

On 2 Dec 2026 the public web app and the installed 400 × 600 Chrome action checked PYUSD, `2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo`. This address is absent from the entire six-mint archive. Both checks used clean browser storage and real HTTPS responses. The official mint endpoint returned 403 on both surfaces. MoltNode returned the following confirmed mainnet fields. [Solana PYUSD mint](https://solana.com/pyusd) · [Both live exports and response bodies](verification/public_live_browser_20261202.json)

| Field | Observed value on both surfaces | Web slot | Chrome action slot |
|---|---|---:|---:|
| Mint authority · `getAccountInfo` | Enabled · `DRXA1H9SjZPyPCEeuAWpfwk8GqVW6dZsKFAtdfpFwApX` | 476447838 | 476447852 |
| Freeze authority · `getAccountInfo` | Enabled · `2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk` | 476447838 | 476447852 |
| Top ten token accounts · `getTokenLargestAccounts` and `getTokenSupply` | 631393633371523 / 736727705597289 = **85.7024%** | 476447836 / 476447837 | 476447853 / 476447851 |

The web request returned 100 rows and the popup request returned 20. Each was independently sorted by raw balance and the largest ten nonzero accounts were summed. An acceptance-only read on the official endpoint fetched the mint and those ten nominated accounts together at slot 476446514. Both authorities, the supply and all ten balances matched. The ranking comes from the largest-account responses. [Official single-bank balance cross-check](verification/pyusd_account_crosscheck_20261202.json) · [Independent official mint read](verification/pyusd_reference_20261202.json)

The web verdict appeared at 795 ms, the first report could be exported at 2482 ms, and all requests settled at 2664 ms. Chrome took 778 ms, 1731 ms and 1731 ms respectively. Chrome's first display used the index and its final display used the chain, both measuring 85.7024% on this run. The separate recent-trades read timed out on web and returned 429 in Chrome. The application can keep a slow chain read open for up to 7.2 seconds while an explicitly provisional report is available around 2.45 seconds. A downloaded JSON keeps its stage and pending checks. The open report updates when the remaining requests settle.

Before the fix, both surfaces lacked confirmed authorities and used a GeckoTerminal concentration of 85.6866%. An intermediate action run recovered both authorities but retained that indexed value when the balance read expired. The original failures remain available for comparison. [Before the fix](verification/pyusd_before_20261202.json) · [Observed fallback on a slow balance read](verification/pyusd_deadline_fallback_20261202.json)

## Read the five checks

| Check | How the result is produced |
|---|---|
| Mint controls | Active mint or freeze powers, a permanent delegate, a transfer restriction or a scheduled fee above 500 bps yields AVOID. A positive fee up to 500 bps yields CAUTION. These rules also apply to familiar stablecoins. |
| Ability to sell | Use the deepest matching pool on the first returned page. Under $10,000 or under 24 hours yields AVOID. Depth below $100,000, age under a week, or a thin depth/FDV ratio on a sub-$250,000 pool yields CAUTION. Size estimates use `size / (reserveUSD / 2 + size)`, an equal-sided constant-product approximation. Fees, routing and concentrated liquidity affect execution. |
| Holder concentration | Above 50% in the top ten yields AVOID. Above 33% yields CAUTION. Evidence identifies whether accounts or indexed holders were counted. Indexed fallback must have updated within 48 hours. |
| Selling pressure | Over 85% sells in the last hour yields AVOID. Other one-hour/day skews, large trades, source-flagged trades and concentrated recent selling yield CAUTION. Token-scoped pool counts already follow the requested token. Raw trades are oriented independently by their two mint addresses. Separate hourly/day totals and sampled buy/sell USD appear in evidence. |
| Track record | Check CoinGecko’s exact-address listing, number of matching pools on page one, cap/FDV and turnover versus pool depth. A flagged honeypot yields AVOID. Extreme turnover, odd valuations and a sole pool warrant caution. Volume alone cannot prove independent trading. |

One hard flag sets **AVOID**. A missing dimension or another warning yields **CAUTION**. **CLEAR** requires all five checks to pass at the stated time. Each source retains its UTC time, status and available response hash. Measurements describe the selected pool and observation window.

## Frozen data and provenance

The archive contains six Solana mints captured on 2 Dec 2026. Each returned HTTP body is preserved as its original UTF-8 text with its own SHA-256. Request method, endpoint, RPC parameters, time and provider status accompany it. The build verifies the raw bodies before deriving the offline reports. Opening **Technical evidence → Verify and view raw response** verifies the whole archive and selected response in the browser.

Archive SHA-256: `514d6971fc866c782650629c31e370b199e6916e22b8bfd7690ae3168c771c49`. [Frozen source archive](packages/core/data/solana_snapshot_20261202.json)

| Captured sample | Observed result | Reason to try it |
|---|---|---|
| CLAUDIA | CLEAR | All five checks passed. Top ten indexed holders owned about 20.2%. |
| Bonk | CAUTION | Top ten indexed holders owned about 40.6%. |
| BUFFETT | AVOID | Its deepest observed pool was under a day old. |
| USDC | AVOID | Mainnet confirmed active mint and freeze powers. |
| JUP | AVOID | The indexed top ten held more than half the supply. |
| Wrapped SOL | AVOID | The deepest returned pool was newly created and its indexed concentration was high. The native mint reported zero for raw supply. |

The historical verdict stays tied to its capture time. An online check never silently substitutes historical evidence. A new collection can be made with `python3 scripts/capture.py --output path/to/new-capture.json` using Python 3.9+. The capture script keeps the original release archive intact.

## Built from 1 Dec 2026 onwards

SolCheck was built independently from scratch on **2 Dec 2026** for the Long Tail Consumer Apps track. The new work includes the MV3 extension, shared risk engine, static web experience, public/Analyst adapters, actual six-token capture, exports, tests, screenshots and recorded demo.

## Screenshots and demo

| Chrome action · CLEAR | Chrome action · AVOID |
|---|---|
| ![Native Chrome action showing CLAUDIA with five passing checks](docs/screenshots/popup-clear.png) | ![Native Chrome action warning about BUFFETT’s young pool](docs/screenshots/popup-avoid.png) |

![Two actual Web views showing the same five checks on a mature and a newly opened pool](docs/screenshots/web-comparison.png)

![Local settings over the expanded technical evidence](docs/screenshots/settings-sources.png)

[Watch the 102-second captioned 1080p recording](docs/demo_solcheck_1080p.mp4) · [Submission text](docs/SUBMISSION_PACK.md)

## Build and reproduce

Node 24 and npm are required for source tests and builds. The delivered web and extension directories work without installing dependencies.

```sh
npm ci --ignore-scripts --no-audit --no-fund --cache .work/npm-cache
npm test
npm run build:extension
npm run build:web
npm start
```

The Git checkout uses the lockfile. With a populated cache, add `--offline` to the install command. Separately prepared offline packages include registry tarballs and use `node scripts/install-offline.mjs`. macOS arm64 is the unpack-and-rerun acceptance host. The inventory also includes macOS x64, Linux x64/glibc and Windows x64 optional binaries. Online installation uses `npm ci --ignore-scripts`. Known-advisory checks require network access to npm.

```sh
npm audit
npm audit --omit=dev
npm run qa:privacy
CHROMIUM_PATH="/path/to/chrome-for-testing" npm run qa:browser
CHROMIUM_PATH="/path/to/chrome-for-testing" npm run demo
```

Run `node scripts/verify-live.mjs` in a clone containing revision `a7aa77e` to verify the original live exports, captured runtime files and official balance cross-check offline. Use `npm run check` for the current bundles. For a new keyless check on both surfaces, run `node scripts/live-smoke.mjs` with the same Chrome for Testing executable. Its new files go under `.work/live-<timestamp>/`. Public input bodies up to 128 KiB are eligible for inclusion in a live export. A supplied custom RPC is identified by its method and an anonymized endpoint label. Its URL and response body stay out of the export.

The browser checks use a temporary private Chromium profile, a loopback server and the unpacked production extension. The recording needs local FFmpeg and ffprobe. Browser QA checks the actual action target, four web viewports, downloads, copy and signed-by-hash source inspection. The OS toolbar click that grants temporary tab access is distinct from Chrome's programmatic popup opener. The parser and pair-resolution tests cover the supported routes; the programmatic popup also tests the missing-grant path. [QA evidence](verification/qa_20261202.json) · [Independent live browser receipts](verification/public_live_browser_20261202.json) · [Test results](verification/vitest_20261202.json) · [Third-party notices](NOTICE)

`packages/core/` owns source selection, normalization and scores. `packages/ui/` owns both user interfaces. `scripts/build.mjs` produces **web/** and **extension/**. The Chrome manifest and its storage-access service worker live in `extension/`. The user-facing bundles load only packaged code and fonts.
