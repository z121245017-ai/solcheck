# SolCheck · Consumer Apps submission copy

Public submission summary (2 December 2026). The Track 3 deadline is **15 December 2026, 23:59:59 UTC** (16 December, 07:59:59 in Beijing). Cash prizes for the first three places are $3,000, $2,000 and $1,250 in Solana USDC. The larger amounts displayed on the listing include API plans. [Official Consumer Apps listing](https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data) · [Local copy of the public form fields](../verification/competition_20261202.json)

## One-line pitch

SolCheck gives you five plain-language checks before a Solana swap, in a Chrome extension or a web app, with the exact evidence behind every warning.

## Live app or demo link

https://z121245017-ai.github.io/solcheck/ (live interactive static web app served from `web/`). Installable Chrome MV3 Extension ZIP: https://github.com/z121245017-ai/solcheck/releases/download/v1.0.1/solcheck-chrome-mv3-v1.0.1.zip

## Superteam form

1. **Public GitHub repository**  
   https://github.com/z121245017-ai/solcheck

2. **Demo video, up to 3 minutes, public by link**  
   https://github.com/z121245017-ai/solcheck/releases/download/v1.0.1/demo_solcheck_1080p.mp4  
   Upload `docs/demo_solcheck_1080p.mp4`. It is a 102-second English-captioned recording of the working product.

3. **Project name and one-line pitch**  
   SolCheck — Pre-Swap Solana Token Check. Paste a Solana token address and get five plain-language checks before a swap, with a browser extension, a web demo and a shareable evidence card.

4. **What role does CoinGecko API play in your project?**  
   CoinGecko’s GeckoTerminal data drives pool selection, liquidity, pool age, buying and selling, and the check for an exact-address listing. SolCheck reads actual trade legs to identify who sold the selected token and compares the largest reported pools by depth. It shows when holder concentration comes from an indexed distribution. A user-supplied Analyst key adds ranked holders, Pro pool data, security metadata and a second price source. The report shows each source, time and missing field. Six hash-verifiable recordings let judges compare actual outcomes offline.

5. **How does your project use Solana?**  
   SolCheck queries mainnet mint accounts with getAccountInfo, validates the SPL Token or Token-2022 program, and checks mint authority, freeze authority, permanent delegates, transferability and fee schedules. In public mode it uses a keyless mainnet RPC for the ten largest token accounts and their share of supply. The installed extension and web app both computed 85.7024% for PYUSD on 2 December. The reports preserve the integer inputs and their slots. When a chain read expires, any dated holder distribution is explicitly credited to the index. The extension recognizes supported Solana trading-page URLs and resolves pool addresses to mints. All Solana calls are read-only. No wallet is required.

6. **Team members’ X handles**  
   [ACTUAL ENTRANT AND TEAM X HANDLES]

7. **Any feedback on building with CoinGecko API?**  
   The exact-mint pool list and recent trades made it possible to explain sell pressure without asking newcomers to read a chart. The token-scoped buy/sell counters already follow the requested token, including when it is the quote token. A field-level note explaining this difference from pool-scoped counters would help builders. The public holder-distribution timestamp makes it possible to explain freshness when a public Solana RPC cannot return its largest accounts.

## Build-in-public X draft

Building SolCheck for Long Tail on Solana. Paste a mint for five plain-English checks before a swap. Our frozen demo shows why CLAUDIA passed and a five-hour-old pool flagged AVOID. Try the web demo or Chrome extension. @coingecko_api @superteam https://z121245017-ai.github.io/solcheck/

## Judge walkthrough

1. Open the web demo. Select **CLAUDIA** for all five passing checks, then **BUFFETT** to see the young-pool warning. Both cases carry a frozen timestamp.
2. Try **USDC** and expand the mint authority evidence. Choose **Verify and view raw response** to inspect the mainnet data.
3. Export a PNG or the complete JSON/Markdown report. PNG preview offers a self-contained image card with clickable credits.
4. For a keyless online check, switch to **Live** and paste PYUSD, `2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo`. Expand **Technical evidence** to see each authority, the largest-account numerator, total supply and source slots. On a slow connection the provisional report shows which reads are still pending. [Recorded live web and Chrome results](../verification/public_live_browser_20261202.json)

[Data provided by CoinGecko](https://www.coingecko.com/en/api/) · [Powered by GeckoTerminal](https://www.geckoterminal.com/)
