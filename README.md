# MAPTLE

**How much collateral can a Stellar lending pool safely accept?**

MAPTLE reads Blend and Templar Precept lending pools on Stellar mainnet, the oracles that price them and the order books behind those oracles. For each collateral it works out what it would cost to push the oracle price up, what a borrower could take from the pool if they did, and the largest listing the market can safely back.

It is for pool operators and curators choosing a collateral factor or supply cap, and for asset issuers asking how much of their token a pool can take. They already know what a collateral factor and an oracle are. MAPTLE is a read-only calculator: it doesn't monitor prices, block trades or move funds.

**What it found:** suppose `YieldBloxV2`, the pool hit in February, listed CETES at a 0.9 collateral factor, re-enabled borrowing and kept its current oracle guard. Then a price push costing about $269 would let a borrower take all $14,806 of its lendable USDC. Anchor the same 10% check to an independent price and about $282,175 becomes safe, with the bids, not the oracle, setting the limit. These are what-if rows from the attested scan of mainnet ledger 66,064,738 ([details below](#what-the-latest-scan-found)).

- **Live site:** https://maptle.vercel.app (shows the latest attested scan)
- **Demo video (1 min 58 s):** https://youtu.be/mhTtaP5kr6s
- **Registry contract (testnet):** [`CDMJSWB23NAJWWGO4NF7RDOW4YDCUTHOKVUGMVJJI4AN45ADXWNHNKE4`](https://stellar.expert/explorer/testnet/contract/CDMJSWB23NAJWWGO4NF7RDOW4YDCUTHOKVUGMVJJI4AN45ADXWNHNKE4)
- **Attestation (testnet):** tx [`45696485a3675dff806aae41d8ff296effb3f913abb4bd3dc070ad27da29b9bc`](https://stellar.expert/explorer/testnet/tx/45696485a3675dff806aae41d8ff296effb3f913abb4bd3dc070ad27da29b9bc) (latest scan)

Built for [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit) (Dec 2026).

---

## Not another oracle guard

Oracle guards and monitors protect the price while a pool runs. Guards filter prices at read time (for example [safe-oracle](https://docs.rs/crate/safe-oracle/latest)), and monitors trip circuit breakers (for example [Stellar Oracle Shield](https://communityfund.stellar.org/submissions/recQ4g4OKMNXnHQX4)). MAPTLE answers the question that comes before them, when an asset is being listed: **how much of it can a pool safely accept, and does the oracle or the market set that limit?**

| | Oracle guards | Oracle monitors | MAPTLE |
|---|---|---|---|
| When it runs | On every price read | Continuously | On demand: before listing an asset or changing a collateral factor |
| What it answers | Is this price acceptable? | Is something going wrong now? | How big can this listing be, and what limits it? |
| What it outputs | Accept or reject the price | An alert or a pause | A safe listing size, the limit that binds (asks or bids), and the widest safe cap for an anchored guard |

They work together. A sound guard moves the limit from the oracle to market depth, and MAPTLE measures what that depth can back. For anyone building a guard, the safe anchored cap, `1/(c·l) − 1`, is the widest deviation cap under which manipulation can't pay for a given collateral.

In the hackathon's list of ideas, this is *Put tokenized assets to work*, one step earlier: before a pool lends against tokenized treasuries, it has to decide how much of them it can safely accept.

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

The scan of **mainnet ledger 66,064,738** (closed 2026-12-18 17:30 UTC) covers eight pools and produced 146 results:

- three Blend pools: the v2.1 reward-zone pool, `YieldBloxV2` (the February pool) and `FixedV2`;
- the five active pools in [Templar Precept's deployment registry](https://github.com/Templar-Protocol/precept), each confirmed by its own factory.

**No live configuration scores CRITICAL or HIGH.**

- No Blend pool accepts a real-world asset as collateral today: `YieldBloxV2` still lists USTRY and CETES, but with a collateral factor of 0, and it and `FixedV2` are On-Ice, which disables borrowing.
- So the main output for those assets is a **what-if**: if a pool listed this asset at a collateral factor of 0.9 and re-enabled borrowing, how much could it safely accept? These rows are hypothetical and labelled as such everywhere.

For example, CETES as collateral against USDC in `YieldBloxV2`, as a what-if:

| Guard | Tier | Result |
|---|---|---|
| Today's guard: 10%, compared with the previous price | CRITICAL | About **$269** of manipulation takes all **$14,806** of lendable USDC. Safe listing: **$0** |
| The same 10%, anchored to an independent price (hypothetical fix) | OK | Safe listing: about **$282,175**, limited by the bids, not by manipulation |

The second row is the finding behind MAPTLE: with a sound guard the limit becomes market depth. A perfect oracle still can't make a thin market back a large listing. The first number moves with the order book: on Dec 17 the same attack cost about $754.

### A live real-world asset: USPC on Templar

Templar's USPC / USDC pool accepts USPC as collateral at a collateral factor of 0.9 today. Its oracle prices USPC from a single off-chain source (a Chainlink adapter, `CDMDXJ…`), so DEX trades can't move it and MAPTLE doesn't score it for manipulation (tier n/a). RedStone has no USPC price, so MAPTLE has no independent price to check that feed against.

What MAPTLE can measure is the other limit: when a USPC loan goes bad, can a liquidator sell the seized USPC? On the Stellar DEX, no. At this ledger the USPC / USDC order book has no bids at all, so the liquidation limit from DEX depth is **$0**. Liquidators may have other exits (redeeming with the issuer, other venues), which MAPTLE doesn't see. This is a measurement of DEX depth, not a finding of a vulnerability.

One caveat on the "anchored" reading: it keeps each asset's own `max_dev`. Where the oracle has no deviation check at all (XLM and AQUA in `YieldBloxV2`), there is nothing to anchor: the pool would first need to add a check. The web page shows those rows as "No check to anchor"; the registry stores the same reading under both guards.

## Check the numbers yourself

### Claims you can check

We ran every check below live on Dec 21, 2026, against mainnet, testnet and the deployed site. The commands and their output are in [`docs/live-checks.md`](docs/live-checks.md).

| Claim | How to check it |
|---|---|
| The scan file is the one published on testnet | No install: **Verify in your browser** on [the live site](https://maptle.vercel.app/#verify) hashes the file in your browser and checks it against the transaction on Horizon testnet. From a clone: `npm run verify` recomputes its SHA-256 and compares it with the memo of tx [`45696485…`](https://stellar.expert/explorer/testnet/tx/45696485a3675dff806aae41d8ff296effb3f913abb4bd3dc070ad27da29b9bc) |
| No pool's results were changed after publishing | Either of the above: the transaction holds one hash per pool, and each is recomputed |
| The registry contract holds the same readings | `npm run registry:verify` reads all 73 records back and compares them with the scan file |
| No live pool scores CRITICAL or HIGH | `npm start` exits with code 3 and writes no scan file if one does. Offline: the `disclosure gate` test in [`replay-2026-12-18.test.ts`](packages/reader/test/replay-2026-12-18.test.ts) |
| CETES what-if: about $269 takes $14,806; anchored, about $282,175 is safe | `SNAPSHOT_ONLY=1 npm start` prints the row from the attested scan; the row is also in [`snapshots/attested/66064738.json`](snapshots/attested/66064738.json) |
| USPC is accepted at 0.9 and its DEX book has no bids | The USPC row in the same file: `cFactor` 0.9, `bidLevels` 0, and the Horizon order-book URL it read in `provenance.orderBook` |
| The oracle code is the published code | Each row records the deployed wasm hash (`provenance.oracleWrapperWasm`, `reflectorWasm`); the verified hashes and their sources are in [`known.ts`](packages/reader/src/known.ts) and [`MAPTLE.md` §12](MAPTLE.md#12-day-1-verification-checklist) (Q6, Q7) |
| The Templar pools are real Templar pools | Each is confirmed by its own factory's `is_pool` on chain: the `discovery` test in [`replay-2026-12-18.test.ts`](packages/reader/test/replay-2026-12-18.test.ts) |
| The tests need no network | `npm test`: 152 tests replay recorded mainnet and testnet responses |

### How a scan is published

Each scan is published on Stellar testnet twice:

1. **Attestation.** One transaction per scan. Its memo is the SHA-256 of the scan file, byte for byte, and its data entries hold one hash per pool. `npm run verify` recomputes every hash and compares it with the transaction. Change one number in a pool's results and that pool's hash fails, and no other.
2. **Risk registry.** A Soroban contract ([`packages/registry`](packages/registry)) holds one record per pool, collateral, borrowed asset and scenario: the tier, safe size and binding limit under today's guard and under the anchored fix, the safe anchored cap, the collateral factor and whether the DEX prices the asset. Each record is stamped with the mainnet ledger and the same SHA-256. Other contracts and apps read it with `get_current(key)`; `latest()` says which scan is current. The contract has no upgrade function. `npm run registry:verify` reads every record back and compares it with the scan file. One key, the registry's admin, publishes every record (handing it over needs both the old and the new key), so a record on its own proves only that this key wrote it. Checking it against the attested scan is what ties it to the data.

| What | Testnet ID |
|---|---|
| Registry contract | [`CDMJSWB23NAJWWGO4NF7RDOW4YDCUTHOKVUGMVJJI4AN45ADXWNHNKE4`](https://stellar.expert/explorer/testnet/contract/CDMJSWB23NAJWWGO4NF7RDOW4YDCUTHOKVUGMVJJI4AN45ADXWNHNKE4) |
| Registry wasm hash | `a58305a09e3cf0b3085f98894d52126c283da33f25052e3989631dff365e300c` (copy in [`packages/registry/deployed/`](packages/registry/deployed)) |
| Attestation of the latest scan | [`45696485a3675dff806aae41d8ff296effb3f913abb4bd3dc070ad27da29b9bc`](https://stellar.expert/explorer/testnet/tx/45696485a3675dff806aae41d8ff296effb3f913abb4bd3dc070ad27da29b9bc) |
| Scan file and its SHA-256 | [`snapshots/attested/66064738.json`](snapshots/attested/66064738.json), `6edb4c3a701d7f6747ad4225c0d5e532dba0616261364380d07019c5eb0f6f3e` |
| Registry upload and creation | [`a884d0bc…`](https://stellar.expert/explorer/testnet/tx/a884d0bc568dee9d07fbca6c80e9d377569b89f64f359e1a28fef2d638e0a3b3), [`81b18d3a…`](https://stellar.expert/explorer/testnet/tx/81b18d3ae400469867fd7987c0735f327c70f5ff6adcaf84d4c304c42776012e) |
| Registry publication of the latest scan (73 records) | [`c043b516…`](https://stellar.expert/explorer/testnet/tx/c043b51664cb40f23306d1d2122dbfdb602a6c4a8f6419448a01699143e70363), [`c13471da…`](https://stellar.expert/explorer/testnet/tx/c13471da38e4924c41793a84982570e6f3d928d01d60843c8b35bf1fd9c778cf), [`6e816d07…`](https://stellar.expert/explorer/testnet/tx/6e816d07f953663144f0c4f680ffe2c869206fbe8aafa887cee2a0093cc91d30), [`cfe264f4…`](https://stellar.expert/explorer/testnet/tx/cfe264f48c82fa8566612b321082183aeda29ac461d3f56923d4e40f2523c7a2) |
| Earlier scan (ledger 66,041,085, Dec 17) | attestation [`0d135a15…`](https://stellar.expert/explorer/testnet/tx/0d135a15febb3293f893461461ba57c621e18ec85b328a3f1fd0d33a90b6ec2a); file [`snapshots/attested/66041085.json`](snapshots/attested/66041085.json) |

Every transaction is also recorded in [`snapshots/attestations.json`](snapshots/attestations.json) and [`snapshots/registry.json`](snapshots/registry.json). Testnet is reset from time to time; the scan files and hashes stay in this repository, and a reset only means publishing again.

The mainnet pools, oracles and assets MAPTLE reads, with where each ID came from, are listed in [`MAPTLE.md` §6](MAPTLE.md#known-contract-ids-mainnet).

## How to run

Needs Node 22.6 or later and a POSIX shell (Linux, macOS, WSL or Git Bash). Tested from a fresh clone in Git Bash on Windows (Dec 21: clone to first live report in 3 min 53 s, of which `npm install` took 2 min 11 s; see [`docs/live-checks.md`](docs/live-checks.md#9-fresh-clone-of-the-public-repo)).

```bash
git clone https://github.com/JohnboscoE/maptle.git
cd maptle
npm install
npm start
```

`npm install` takes one to three minutes: it also installs the web page's build tools. `npm start` then scans mainnet (about a minute: 8 pools), prints a report and overwrites `snapshots/latest.json` with the new scan, so `git status` shows that file changed. If the network fails it falls back to the bundled scan and says so.

| Command | What it does |
|---|---|
| `npm start` | Live mainnet scan and report |
| `SNAPSHOT_ONLY=1 npm start` | Report from the bundled scan, no network, nothing written. In PowerShell: `$env:SNAPSHOT_ONLY=1; npm start` |
| `npm test` | 152 tests, offline: they replay recorded mainnet and testnet responses |
| `npm run verify` | Check the attested scan against its testnet transaction |
| `npm run registry:verify` | Check every registry record against the scan file (about a minute: it reads 73 records from testnet) |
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

## Remove a Stellar piece and it stops

| Piece | What MAPTLE uses it for | Code |
|---|---|---|
| Soroban RPC (mainnet) | Pool settings and reserves, oracle wrapper settings, deployed wasm hashes, factory `is_pool` checks | [`source.ts`](packages/reader/src/source.ts), [`pool.ts`](packages/reader/src/pool.ts), [`oracle.ts`](packages/reader/src/oracle.ts) |
| Horizon (mainnet) | Full-depth order books (`/offers`, paged) and ledger close time | [`book.ts`](packages/reader/src/book.ts), [`orderbook.ts`](packages/reader/src/orderbook.ts) |
| Stellar DEX | The market being measured: asks set the cost of manipulation, bids set how much a liquidation can sell | [`cost-model.ts`](packages/model/cost-model.ts) |
| Reflector (SEP-40) | The oracle under assessment for DEX-priced assets; its build is checked by wasm hash | [`oracle.ts`](packages/reader/src/oracle.ts), [`known.ts`](packages/reader/src/known.ts) |
| RedStone (SEP-40) | The fair price each result is measured against | `chooseFairPrice` in [`oracle.ts`](packages/reader/src/oracle.ts) |
| Blend V2 and v2.1 | Three pools: collateral factors, pool status, the liquidation auction's terms | [`pool.ts`](packages/reader/src/pool.ts), `liquidationPremium` in [`cost-model.ts`](packages/model/cost-model.ts) |
| Templar Precept | Five more pools, with oracle adapters that point at off-chain feeds | [`pool.ts`](packages/reader/src/pool.ts), `readTemplarAdapter` in [`oracle.ts`](packages/reader/src/oracle.ts) |
| Stellar testnet transactions | The attestation: memo and data entries hold the scan's hashes | [`attest.ts`](packages/reader/src/attest.ts) |
| Soroban contract (testnet) | The risk registry other contracts can read | [`packages/registry`](packages/registry) |

## Repository

```
packages/model/      the risk model: pure functions, no I/O (cost-model.ts)
packages/reader/     reads pools, oracles and order books; scans; attests; publishes to the registry
packages/registry/   the Soroban risk registry contract (Rust)
apps/web/            the web page (React, Vite, Tailwind)
snapshots/           scan files, attested copies and their testnet transactions
scripts/             the day-one probe scripts that established how to read each contract
docs/                live checks with their output, and the demo video's shot list
JUDGING.md           where to find the evidence for each judging criterion
MAPTLE.md            design document: model, decisions, open questions, sources
AGENTS.md            notes for coding agents working on this repo
```

## What's real and what isn't

| Status | What |
|---|---|
| **Real** | Every pool, reserve, collateral factor, oracle setting, order book and price, read from Stellar mainnet at the stated ledger. The attestation transactions and the registry contract on testnet |
| **Recorded** | The test fixtures ([`packages/reader/fixtures/`](packages/reader/fixtures)): raw mainnet and testnet responses from Dec 17 and 18, replayed by the tests through the real code |
| **What-if** | Rows that assume a collateral factor of 0.9 and re-enabled borrowing. No pool has those settings |
| **Hypothetical** | The "anchored guard" column. No deployed oracle wrapper anchors to an independent price; it's shown as the fix |
| **Illustrative** | The drawn order-book ladder in the landing animation (its numbers are real), and the model's unit-test fixtures |
| **Not built** | Monitoring and alerts (out of scope on purpose); Blend V1 pools; the effect of AMM reserves on Reflector's price (Q15); cross-collateral positions; the price moving during an auction; a mainnet registry (testnet only) |

Details:

- **Real:** every pool, reserve, collateral factor, oracle setting, order book and price is read from Stellar mainnet at the stated ledger. The deployed oracle wrappers were checked against their published source: their wasm hashes match release builds of `yieldblox/oracle-aggregator` and `blend-capital/oracle-aggregator` v2.0.0 ([`MAPTLE.md` §12, Q7](MAPTLE.md#12-day-1-verification-checklist)).
- **What-if:** rows that assume a collateral factor of 0.9 and re-enabled borrowing. No pool has those settings.
- **Hypothetical:** the "anchored guard" column. No deployed wrapper anchors to an independent price; it's shown as the fix.
- **Illustrative:** the order-book ladder in the landing animation (the scale of the numbers is real, the drawn ladder isn't), and the model's unit-test fixtures. Both are labelled where they appear.

## Known limits

- **Fair price** comes from RedStone's Stellar feed where it has a fresh price (under 13 hours old). RedStone's only source for USTRY and CETES is the issuer's own price API, so for those it's independent of the DEX but not of the issuer. Where RedStone has no price (AQUA, for one), MAPTLE falls back to the pool's own oracle and says so on the row: that fallback isn't an independent check.
- **Fees are ignored**, which understates the cost of an attack. MAPTLE errs towards flagging too much.
- **Liquidation follows Blend's auction terms** (the floor `P·c·l` and the liquidator's premium), read from the deployed contract's source. Not modelled: the price moving during an auction, and several collaterals at once.
- **Empty oracle windows** don't repeat the last price in the deployed Reflector build (v7.1.0, checked by wasm hash), so a manipulated price has to appear in two rounds. An unrecognised build falls back to the cheaper assumption.
- **Reflector also reads AMM pools.** Its price for some assets moves with AMM pool reserves, not only with DEX trades. MAPTLE models the order book only, so for those assets the cost of manipulation may be overstated or understated (open question Q15).
- **One collateral and one borrowed asset** per calculation. Cross-collateral positions aren't modelled.
- **Order books change.** Each result is a snapshot at its ledger.
- **AMM liquidity** isn't counted as defence until DEX-pool crossing is verified (Q8).
- **Coverage:** Blend pools in Blend's reward zones and published pool list, and Templar Precept pools in Templar's deployment registry, each verified on chain with its factory's `is_pool`. Neither protocol's factory keeps a list of pools, so this isn't every pool on Stellar. Blend V1 isn't covered.
- **Custom Soroban tokens** (earnUSDC, deJAAA on Templar) have no DEX order book, so neither limit is measured; they're listed as skipped with that reason.
- **Off-chain-priced collateral** (USPC, and XLM in the Templar pool) gets the liquidation limit only.

## Responsible disclosure

If a scan finds a live pool with real funds scoring CRITICAL or HIGH, MAPTLE writes nothing and exits. The inputs get checked by hand (a wrong decimal is likelier than a live vulnerability), the operator is contacted privately, and nothing about the pool is published until they've had time to act. The first full scan flagged 22 live configurations this way; all 22 turned out to be reader errors, fixed before anything was published ([`MAPTLE.md` §8](MAPTLE.md#8-what-works-what-is-unverified-what-fails)).

## Results we corrected

- **Dec 17: 22 false alarms.** The first full scan flagged 22 live configurations as CRITICAL or HIGH. All 22 were reader errors (an unpriced asset read as unguarded, a non-DEX oracle modelled as DEX-priced, borrowing-disabled pools treated as open), fixed before anything was published ([`MAPTLE.md` §8](MAPTLE.md#8-what-works-what-is-unverified-what-fails)).
- **Dec 18: a CRITICAL row with a non-zero safe listing.** In the Dec 17 scan, AQUA's what-if row scores CRITICAL yet shows a $14,125 safe listing. The rule for max safe liquidity only looked at the cost of clearing every ask, and AQUA's book has a huge ask far above the rest. Fixed; the Dec 18 scan shows $0, and a test now checks that every CRITICAL row under an uncapped guard has a $0 safe listing. The Dec 17 file is attested, so it stays as published.

## Related work

Two projects work close to MAPTLE, and the overlap is worth stating:

- [Stellar Oracle Shield](https://communityfund.stellar.org/submissions/recQ4g4OKMNXnHQX4) (Sun Zu Lab, funded in SCF #43) monitors oracle health in real time and adds circuit breakers. Its readiness score draws on some of the same inputs as MAPTLE, including SDEX order-book depth, and scores each trading pair: is this price safe to act on now?
- [safe-oracle](https://docs.rs/crate/safe-oracle/latest) wraps Reflector calls with guardrails at read time and reads liquidity snapshots from an on-chain registry. It accepts or rejects each price.

MAPTLE reads the same kind of market data for a different output. It starts from one pool's own settings (collateral factor, liquidation factor, what its guard compares against, how much it can lend) and gives the largest listing that pool can safely accept, and whether the asks or the bids set that limit. Theirs work per pair or per price read, while a pool runs; MAPTLE works per pool, before a listing. More in [`MAPTLE.md` §5](MAPTLE.md#5-related-work-and-positioning).

## Licence

[MIT](LICENSE).

## Sources

Incident write-ups, protocol docs and data APIs are listed in [`MAPTLE.md` §21](MAPTLE.md#21-references).
