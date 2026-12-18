# MAPTLE

**How much collateral can a Stellar lending pool safely accept?**

MAPTLE reads Blend lending pools on Stellar mainnet, the oracles that price them and the order books behind those oracles. For each collateral it works out what it would cost to push the oracle price up, what a borrower could take from the pool if they did, and the largest listing the market can safely back.

- **Live site:** https://maptle.vercel.app (shows the latest attested scan)
- **Registry contract (testnet):** [`CDMJSWB23NAJWWGO4NF7RDOW4YDCUTHOKVUGMVJJI4AN45ADXWNHNKE4`](https://stellar.expert/explorer/testnet/contract/CDMJSWB23NAJWWGO4NF7RDOW4YDCUTHOKVUGMVJJI4AN45ADXWNHNKE4)
- **Attestation (testnet):** tx [`0d135a15febb3293f893461461ba57c621e18ec85b328a3f1fd0d33a90b6ec2a`](https://stellar.expert/explorer/testnet/tx/0d135a15febb3293f893461461ba57c621e18ec85b328a3f1fd0d33a90b6ec2a)

Built for [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit) (Dec 2026).

---

## Why

Tokenized real-world assets on Stellar grew past $5B in 2026 (hackathon announcement). Earlier in the year, with about $3B tokenized, RWA lending pools held under $2M of them ([RedStone, via crypto.news](https://crypto.news/stellars-3b-rwa-market-faces-a-2m-defi-gap/)). The usual explanation is pricing: an asset needs a reliable oracle feed before a pool will list it.

A feed makes an asset *eligible*. It doesn't say *how much* of it is safe to accept. That depends on how deep the asset's market is, and on what the pool's oracle guard compares prices against.

On Feb 22, 2026, a Blend V2 pool run by YieldBlox DAO lost about $10–11M, depending on the source ([rekt.news](https://rekt.news/yieldblox-rekt), [Blockaid](https://blockaid.io/blog/73-quarantined-how-blockaid-and-stellar-validators-contained-a-10m-price-manipulation-attack)). It priced USTRY, a Treasury-backed token worth about $1.05, from Stellar DEX trades. That market had under $1 of hourly volume, so one small trade set the price at about $106.73. The pool did have a 10% deviation check, but it compared each price with the previous one. The inflated price held for two windows, the check saw no change, and the attacker borrowed against the inflated collateral. No contract had a bug. Thin collateral, an oracle that trusts any trade, and a guard anchored to the wrong reference: those conditions can be measured before anyone exploits them. MAPTLE measures them.

MAPTLE doesn't fix that incident (the pool was compensated), and it doesn't monitor prices or block trades. It is a read-only calculator for the question an operator or issuer has to answer before listing an asset.

## What it computes

For each pool, collateral and borrowed asset:

| Output | Meaning |
|---|---|
| **Tier** | CRITICAL, HIGH, WATCH or OK (below) |
| **Cost vs extractable** | "It costs $X to push this price far enough to borrow $Y more than the collateral is worth" |
| **Guard** | What the oracle's deviation check compares against: nothing, its own previous price, or an independent price |
| **Safe listing size** | The most collateral the pool can accept, and which limit binds: **manipulation** (the asks are too thin to make an attack expensive) or **liquidation** (the bids are too thin to sell seized collateral) |
| **Safe anchored cap** | The widest deviation cap, anchored to an independent price, under which manipulation can't pay: `1/(c·l) − 1` |
| **Max safe liquidity** | With no anchored guard, the pool liquidity above which the collateral can be drained |

| Tier | Meaning |
|---|---|
| CRITICAL | Manipulation pays, and nothing caps how far the price can go |
| HIGH | Manipulation pays, within an anchored cap |
| WATCH | It doesn't pay, but costs less than 10× what it would take |
| OK | It costs 10× or more, or the asset isn't usable as collateral |

Every result carries the mainnet ledger it was read at, the contracts and Horizon endpoints it came from, and a list of its assumptions. The model and its formulas are in [`MAPTLE.md` §7](MAPTLE.md#7-the-model).

## What the latest scan found

The scan of **mainnet ledger 66,041,085** (closed 2026-12-17 08:39 UTC) covers three Blend pools: the v2.1 reward-zone pool, `YieldBloxV2` (the February pool) and `FixedV2`. It produced 142 results.

- **No live configuration scores CRITICAL or HIGH.** No pool found accepts a real-world asset as collateral today: `YieldBloxV2` still lists USTRY and CETES, but with a collateral factor of 0, and it and `FixedV2` are On-Ice, which disables borrowing.
- So the main output is a **what-if**: if a pool listed this asset at a collateral factor of 0.9 and re-enabled borrowing, how much could it safely accept? These rows are hypothetical and labelled as such everywhere.

For example, CETES as collateral against USDC in `YieldBloxV2`, as a what-if:

| Guard | Tier | Result |
|---|---|---|
| Today's guard: 10%, compared with the previous price | CRITICAL | About **$754** of manipulation takes all **$14,806** of lendable USDC. Safe listing: **$0** |
| The same 10%, anchored to an independent price (hypothetical fix) | OK | Safe listing: about **$308,749**, limited by the bids, not by manipulation |

The second row is the finding behind MAPTLE: with a sound guard the limit becomes market depth. A perfect oracle still can't make a thin market back a large listing.

One caveat on the "anchored" reading: it keeps each asset's own `max_dev`. Where the oracle has no deviation check at all (XLM and AQUA in `YieldBloxV2`), there is nothing to anchor: the pool would first need to add a check. The web page shows those rows as "No check to anchor"; the registry stores the same reading under both guards.

## Check the numbers yourself

Each scan is published on Stellar testnet twice:

1. **Attestation.** One transaction per scan. Its memo is the SHA-256 of the scan file, byte for byte, and its data entries hold one hash per pool. `npm run verify` recomputes every hash and compares it with the transaction. Change one number in a pool's results and that pool's hash fails, and no other.
2. **Risk registry.** A Soroban contract ([`packages/registry`](packages/registry)) holds one record per pool, collateral, borrowed asset and scenario: the tier, safe size and binding limit under today's guard and under the anchored fix, the safe anchored cap, the collateral factor and whether the DEX prices the asset. Each record is stamped with the mainnet ledger and the same SHA-256. Other contracts and apps read it with `get_current(key)`; `latest()` says which scan is current. The contract has no upgrade function. `npm run registry:verify` reads every record back and compares it with the scan file.

| What | Testnet ID |
|---|---|
| Registry contract | [`CDMJSWB23NAJWWGO4NF7RDOW4YDCUTHOKVUGMVJJI4AN45ADXWNHNKE4`](https://stellar.expert/explorer/testnet/contract/CDMJSWB23NAJWWGO4NF7RDOW4YDCUTHOKVUGMVJJI4AN45ADXWNHNKE4) |
| Registry wasm hash | `a58305a09e3cf0b3085f98894d52126c283da33f25052e3989631dff365e300c` (copy in [`packages/registry/deployed/`](packages/registry/deployed)) |
| Attestation of the scan | [`0d135a15febb3293f893461461ba57c621e18ec85b328a3f1fd0d33a90b6ec2a`](https://stellar.expert/explorer/testnet/tx/0d135a15febb3293f893461461ba57c621e18ec85b328a3f1fd0d33a90b6ec2a) |
| Scan file and its SHA-256 | [`snapshots/attested/66041085.json`](snapshots/attested/66041085.json), `635d2c5cc7aeb0a18e7593117833b080f544ee22fdfb6118a01bc7fd95cac3fd` |
| Registry upload and creation | [`a884d0bc…`](https://stellar.expert/explorer/testnet/tx/a884d0bc568dee9d07fbca6c80e9d377569b89f64f359e1a28fef2d638e0a3b3), [`81b18d3a…`](https://stellar.expert/explorer/testnet/tx/81b18d3ae400469867fd7987c0735f327c70f5ff6adcaf84d4c304c42776012e) |
| Registry publication (71 records) | [`2cbf7b4e…`](https://stellar.expert/explorer/testnet/tx/2cbf7b4e6291dfc4f1060fdbad761aa075d858f0370459db4afd76cd1d78ab73), [`0df9386f…`](https://stellar.expert/explorer/testnet/tx/0df9386f01796c0d4aa587d0207fa01de671ce2dc61b3c4cc7f9e97858ce3f87), [`62ac8e3c…`](https://stellar.expert/explorer/testnet/tx/62ac8e3c48813c4d778bbd4a1fb8a760c9f6fd1ab2a050c51a66b582a79acc29), [`0c8da919…`](https://stellar.expert/explorer/testnet/tx/0c8da919838f714afd1b974f8072851a8033bf1a3eb7707c3a276d1f156c46c4) |

Every transaction is also recorded in [`snapshots/attestations.json`](snapshots/attestations.json) and [`snapshots/registry.json`](snapshots/registry.json). Testnet is reset from time to time; the scan files and hashes stay in this repository, and a reset only means publishing again.

The mainnet pools, oracles and assets MAPTLE reads, with where each ID came from, are listed in [`MAPTLE.md` §6](MAPTLE.md#known-contract-ids-mainnet).

## How to run

Needs Node 22.6 or later and a POSIX shell (Linux, macOS, WSL or Git Bash). Tested from a fresh clone in Git Bash on Windows.

```bash
git clone https://github.com/JohnboscoE/maptle.git
cd maptle
npm install
npm start
```

`npm install` takes one to three minutes: it also installs the web page's build tools. `npm start` then scans mainnet (about 40 seconds), prints a report and overwrites `snapshots/latest.json` with the new scan, so `git status` shows that file changed. If the network fails it falls back to the bundled scan and says so.

| Command | What it does |
|---|---|
| `npm start` | Live mainnet scan and report |
| `SNAPSHOT_ONLY=1 npm start` | Report from the bundled scan, no network, nothing written. In PowerShell: `$env:SNAPSHOT_ONLY=1; npm start` |
| `npm test` | 135 tests, offline: they replay recorded mainnet and testnet responses |
| `npm run verify` | Check the attested scan against its testnet transaction |
| `npm run registry:verify` | Check every registry record against the scan file (about a minute: it reads 71 records from testnet) |
| `npm run web` | The web page, locally |
| `npm run web:build` | Build the web page into `apps/web/dist` (what Vercel runs) |
| `npm run registry:test` | The contract's tests (needs Rust) |

No account, key or API key is needed for any of these: mainnet reads go through public endpoints, and verifying reads testnet.

To publish your own attestation (`npm run attest`) or registry records (`npm run registry:deploy`, `registry:publish`), create a testnet key with `npm run attest:keygen`. It's funded by friendbot and written to `.env`, which git ignores. Building the contract (`npm run registry:build`) needs the `stellar` CLI, version 30 or later.

| Variable | Default | Purpose |
|---|---|---|
| `RPC_URL` | `https://mainnet.sorobanrpc.com` | Mainnet Stellar RPC (SDF runs no public mainnet RPC) |
| `HORIZON_URL` | `https://horizon.stellar.org` | Mainnet Horizon: order books and trades |
| `SNAPSHOT_ONLY` | unset | `1` reports from the bundled scan |
| `ATTEST_SECRET` | unset | Testnet key for publishing. **Secret: lives only in `.env`** |
| `ATTEST_HORIZON_URL` | `https://horizon-testnet.stellar.org` | Testnet Horizon |
| `REGISTRY_RPC_URL` | `https://soroban-testnet.stellar.org` | Testnet RPC for the registry |

`npm start` exits with code 3, and writes nothing, if a live configuration scores CRITICAL or HIGH (see [Responsible disclosure](#responsible-disclosure)).

## Repository

```
packages/model/      the risk model: pure functions, no I/O (cost-model.ts)
packages/reader/     reads pools, oracles and order books; scans; attests; publishes to the registry
packages/registry/   the Soroban risk registry contract (Rust)
apps/web/            the web page (React, Vite, Tailwind)
snapshots/           scan files, attested copies and their testnet transactions
scripts/             the day-one probe scripts that established how to read each contract
MAPTLE.md            design document: model, decisions, open questions, sources
AGENTS.md            notes for coding agents working on this repo
```

## What's real and what isn't

- **Real:** every pool, reserve, collateral factor, oracle setting, order book and price is read from Stellar mainnet at the stated ledger. The deployed oracle wrappers were checked against their published source: their wasm hashes match release builds of `yieldblox/oracle-aggregator` and `blend-capital/oracle-aggregator` v2.0.0 ([`MAPTLE.md` §12, Q7](MAPTLE.md#12-day-1-verification-checklist)).
- **What-if:** rows that assume a collateral factor of 0.9 and re-enabled borrowing. No pool has those settings.
- **Hypothetical:** the "anchored guard" column. No deployed wrapper anchors to an independent price; it's shown as the fix.
- **Illustrative:** the order-book ladder in the landing animation (the scale of the numbers is real, the drawn ladder isn't), and the model's unit-test fixtures. Both are labelled where they appear.

## Known limits

- **Fair price is an input.** It's Reflector's latest price, not issuer NAV or an independent feed (open question Q10). Every result names its source.
- **Fees are ignored**, which understates the cost of an attack. MAPTLE errs towards flagging too much.
- **Liquidation follows Blend's auction terms** (the floor `P·c·l` and the liquidator's premium), read from the deployed contract's source. Not modelled: the price moving during an auction, and several collaterals at once.
- **Empty oracle windows** are assumed to repeat the last price; not yet verified (Q6).
- **One collateral and one borrowed asset** per calculation. Cross-collateral positions aren't modelled.
- **Order books change.** Each result is a snapshot at its ledger.
- **AMM liquidity** isn't counted as defence until DEX-pool crossing is verified (Q8).
- **Coverage:** pools in Blend's reward zones and Blend's published pool list, each verified on chain with the factory's `is_pool`. Blend's factory keeps no list of pools, so this isn't every pool on Stellar. Blend V1 and Templar Precept aren't covered yet.

## Responsible disclosure

If a scan finds a live pool with real funds scoring CRITICAL or HIGH, MAPTLE writes nothing and exits. The inputs get checked by hand (a wrong decimal is likelier than a live vulnerability), the operator is contacted privately, and nothing about the pool is published until they've had time to act. The first full scan flagged 22 live configurations this way; all 22 turned out to be reader errors, fixed before anything was published ([`MAPTLE.md` §8](MAPTLE.md#8-what-works-what-is-unverified-what-fails)).

## Related work

[Stellar Oracle Shield](https://communityfund.stellar.org/submissions/recQ4g4OKMNXnHQX4) monitors oracle health and adds circuit breakers. [safe-oracle](https://docs.rs/crate/safe-oracle/latest) filters prices at read time. MAPTLE does neither: it sizes how much of an asset a pool can list, from live market depth. More in [`MAPTLE.md` §5](MAPTLE.md#5-related-work-and-positioning).

## Sources

Incident write-ups, protocol docs and data APIs are listed in [`MAPTLE.md` §21](MAPTLE.md#21-references).
