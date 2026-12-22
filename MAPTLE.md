# MAPTLE

**How much of a real-world asset can a Stellar lending pool safely accept as collateral — and is the limit the oracle or the market?**

MAPTLE reads live Stellar order books and lending-pool configurations and computes, for every collateral reserve, two numbers a pool operator or asset issuer can act on:

1. the **cost to manipulate** the collateral's oracle price versus what the pool would lose if it were manipulated, and
2. a **safe listing size**: the most collateral the pool can accept before either price manipulation pays or liquidations can't be sold.

> Stellar has more than $5B in tokenized real-world assets, but its lending pools hold only a small fraction of them as collateral (under $2M in RWA pools per a mid-2026 RedStone report). MAPTLE calculates, from live order books, how much of each asset a Blend or Templar pool can safely accept, and whether the limit is the oracle or the market.

| | |
|---|---|
| Hackathon | Stellar Hacks: Full Orbit (DoraHacks) |
| Builder | Solo |
| Submissions | Dec 14 – Dec 29, 2026 (target: submit Dec 28) |
| Network | Stellar mainnet (reads) · testnet (on-chain artifact) |
| Critical path language | TypeScript (Rust only for the optional registry contract) |
| Document status | Living design doc — last updated 2026-12-21 (status and rules tables brought up to date) |

> **How to use this file.** It is the master document for the build. Sections marked **[internal]** are planning notes and stay out of the public README. Everything else can be copied into the README as-is.

---

## Contents

1. [Status at a glance](#1-status-at-a-glance)
2. [The problem](#2-the-problem)
3. [What MAPTLE does](#3-what-maptle-does)
4. [What MAPTLE is not](#4-what-maptle-is-not)
5. [Related work and positioning](#5-related-work-and-positioning)
6. [Architecture](#6-architecture)
7. [The model](#7-the-model)
8. [What works, what is unverified, what fails](#8-what-works-what-is-unverified-what-fails)
9. [Known limits of the model](#9-known-limits-of-the-model)
10. [Hackathon rules compliance](#10-hackathon-rules-compliance)
11. [Roadmap (Dec 16 → Dec 29)](#11-roadmap-dec-16--dec-29)
12. [Day-1 verification checklist](#12-day-1-verification-checklist)
13. [Repository layout and how to run](#13-repository-layout-and-how-to-run)
14. [Responsible disclosure](#14-responsible-disclosure)
15. [Where this is heading](#15-where-this-is-heading)
16. [Decisions log [internal]](#16-decisions-log-internal)
17. [Risk register [internal]](#17-risk-register-internal)
18. [Judging criteria self-check [internal]](#18-judging-criteria-self-check-internal)
19. [Demo script](#19-demo-script)
20. [Glossary](#20-glossary)
21. [References](#21-references)

---

## 1. Status at a glance

| Component | State |
|---|---|
| Risk model (`cost-model.ts`) | ✅ Written, 22 unit tests passing, zero dependencies. Two bugs found on real data and fixed Dec 17 (§8) |
| Day-1 probe | ✅ Run Dec 17 against mainnet (§12). The original `probe-stellar.mjs` does not run on `@stellar/stellar-sdk` 17; superseded by `scripts/explore2-4.mjs` |
| Pool discovery | ✅ `packages/reader` (`discoverPools`): backstop reward zones + Blend's published list, each verified with `is_pool`. Finds 3 V2/v2.1 pools. Factory storage can't enumerate pools (Q2). Plus 5 Templar Precept pools (Dec 18) |
| Pool / reserve / oracle reader | ✅ `packages/reader`: pool config and reserves, oracle wrapper config, Reflector prices. 50 tests against a recorded mainnet snapshot |
| Order book reader (asks + bids) | ✅ `packages/reader` (`decodeOrderBook`): drops zero-price dust, converts bids to units |
| End-to-end scoring | ✅ `npm start` scans every discovered pool (146 results from 8 pools, about a minute), prints a report and writes `snapshots/latest.json`. Full-depth books via `/offers` paging. Disclosure gate blocks the snapshot on any live CRITICAL/HIGH |
| On-chain artifact (attestation or registry contract) | ✅ Floor shipped Dec 17: `npm run attest` publishes a testnet attestation of the snapshot; `npm run verify` checks it. First: tx `0d135a15febb3293f893461461ba57c621e18ec85b328a3f1fd0d33a90b6ec2a` (snapshot of mainnet ledger 66,041,085). Latest (Dec 18, 8 pools incl. Templar): tx `45696485a3675dff806aae41d8ff296effb3f913abb4bd3dc070ad27da29b9bc` (ledger 66,064,738), 73 registry records. ✅ Registry contract deployed Dec 17: `CDMJSWB23NAJWWGO4NF7RDOW4YDCUTHOKVUGMVJJI4AN45ADXWNHNKE4` on testnet, 71 records of that snapshot, all verified (`npm run registry:verify`) |
| Web UI | ✅ Live at https://maptle.vercel.app (`apps/web`, React + Vite): landing animation of the attack on a real reserve, pool list and reserve cards from the attested scan, attestation checked in the browser |
| Real (non-illustrative) numbers | ✅ One reserve scored end to end from live data (`scripts/e2e-one-reserve.ts`, §8) |

**Honest summary (Dec 21):** every component is built. `npm test` passes 152 tests offline. The scan covers 8 mainnet pools (3 Blend, 5 Templar) and is attested on testnet, with its records in the registry contract. The web page is live. What's left: the demo video, outreach to issuers and curators, a final fresh-clone test (Dec 27) and submission (Dec 28).

---

## 2. The problem

### 2.1 Stellar's RWA-to-DeFi gap

Tokenized real-world assets on Stellar grew from roughly $785M in January 2026 to more than $3B by July (RedStone), close to $4B by late August (Stellar's Dune dashboard), and more than $5B by year end (hackathon announcement). Yet a RedStone report found total Stellar DeFi value of about $259M, with **RWA lending pools holding under $2M**. Most of the tokenized value is not usable as collateral.

The stated reason is pricing. Templar's CEO: listing a real-world asset as collateral "works best if we can price it reliably around the clock." RedStone: without a SEP-40 price feed an asset "can exist on the network but cannot function as collateral."

MAPTLE's position: a price feed makes an asset **eligible** to list. It does not say **how much** is safe to list. That second question depends on how deep the asset's market is, and nobody on Stellar currently computes it from live data.

### 2.2 The incident that shows why (YieldBlox, Feb 22 2026)

All figures below are from public post-incident write-ups (see [References](#21-references)). Loss figures vary between $10.2M and $10.97M depending on the source and what is counted.

- A community-managed lending pool on **Blend V2** (operated by YieldBlox DAO) accepted **USTRY**, a US Treasury–backed token worth about $1.05, as collateral, and lent USDC and XLM against it.
- The pool priced USTRY using **Reflector**, which computes a volume-weighted average price (VWAP) from trades on the Stellar DEX over **300-second windows**.
- The USTRY/USDC market had **less than $1 of hourly volume**. A single `manage_buy_offer` trade pushed USTRY to roughly 100× its normal price. With no other trades in the window, that one trade *was* the VWAP. The oracle reported about **$106.73**.
- Blend's oracle wrapper **did** have a deviation check (`max_dev = 10`, i.e. 10%). It compared each new price **only to the immediately preceding window**. The inflated price persisted across two consecutive windows, so the measured deviation was zero and the price passed.
- The attacker borrowed against the overvalued collateral (QuillAudits reports a supply of 13,003 USTRY and a borrow of 1,000,196.70 USDC in one leg) for a total loss of about **$10.97M** (rekt.news).
- Stellar Tier-1 validators quarantined about 48M XLM (~$7.3M). Script3 confirmed no bugs in Blend's contracts and announced full compensation for affected depositors.

**The lesson MAPTLE is built on:** every component worked as designed. The failure was economic and configurational: thin collateral, an oracle that trusts any trade, and a guard anchored to the wrong reference. Those conditions can be measured before anyone exploits them.

---

## 3. What MAPTLE does

For each `(pool, collateral reserve)` pair, MAPTLE produces:

| Output | Meaning | Who acts on it |
|---|---|---|
| **Tier** | CRITICAL / HIGH / WATCH / OK | Lenders choosing a pool |
| **Cost vs extractable** | "It costs $X to push this price far enough to take $Y" | Pool operators, auditors |
| **Guard classification** | None / compares to its own previous window / compares to an independent price | Pool operators |
| **Safe anchored cap** | Largest deviation cap, anchored to an independent price, under which manipulation can't pay: `1/(c·l) − 1` | Pool operators |
| **Safe listing size** | Most collateral (units and USD) the pool can accept, and whether the binding limit is **manipulation** or **liquidation** | Pool operators, RWA issuers |
| **Max safe pool liquidity** (unbounded oracles only) | The pool's lendable liquidity above which the collateral is drainable | Pool operators |

Every number is traceable to its inputs: the contract ID read, the Horizon URL fetched, the ledger it was read at.

### Coverage

- **Blend V2 and v2.1** pools on mainnet (primary). Both share the same pool read interface (verified Dec 17). Blend has three deployments; the February incident pool is a **V2** pool, so covering v2.1 alone would miss it.
- **Blend V1** pools use an older interface (`get_config` is missing). Out of scope unless time allows.
- **Templar Precept** pools (covered Dec 18, Q11): a fork of Blend v2 with one factory per pool. The 5 active pools in Templar's deployment registry are read, each confirmed by its own factory. Their oracles price from off-chain feeds, so their rows get the liquidation limit only. USPC / USDC is the first live RWA collateral MAPTLE has found (c_factor 0.9); its SDEX book had no bids on Dec 18.

### Current state of RWA collateral on Blend (read Dec 17)

Of the pools found (§12 Q2), **none accepts a real-world asset as live collateral**. `YieldBloxV2`, the February incident pool, still lists USTRY and CETES, but with `c_factor = 0`. The main v2.1 reward-zone pool holds only XLM, USDC and EURC. So MAPTLE's primary output today is a **what-if**: how much of an RWA a pool *could* safely accept, and at which guard setting. That is exactly the question an operator or issuer must answer before listing one.

---

## 4. What MAPTLE is not

- **Not a fix for the February incident.** That pool was compensated and the attacker's funds partly frozen. MAPTLE finds the *same class* of weakness in live pools before it is exploited.
- **Not an enforcement layer.** MAPTLE is read-only. It recommends parameters; only a pool's admin can change them.
- **Not a monitoring or alerting product.** Live price monitoring and circuit breakers already exist (see §5).
- **Not an oracle guard library.** Read-time guards already exist (see §5).
- **Not a statement that any specific live pool is unsafe** — until real data is read, verified, and disclosed responsibly (see §14).

---

## 5. Related work and positioning

| Project | What it does | Relationship to MAPTLE |
|---|---|---|
| **Stellar Oracle Shield** (Sun Zu Lab, SCF submission) | Oracle risk monitoring, circuit breakers, public dashboard of oracle health and SDEX liquidity | **Watches prices.** MAPTLE does not compete on monitoring. |
| **safe-oracle** (Rust crate) | Five read-time guardrails: deviation, staleness, cross-source, liquidity, thin sampling | **Filters prices.** MAPTLE can recommend it as the enforcement layer. |
| **Blockaid onchain monitoring** | Real-time detection of abnormal price moves and suspicious fund flows | Commercial monitoring. Different layer. |
| **Mono** (SDF Pro Hackathon, Istanbul) | Continuously tests live Stellar anchors and scores their reliability | Proven *pattern* on Stellar (probe live infrastructure, score it publicly); different target. |
| **Credio** (Untangled, SCF submission) | ML credit-risk scoring oracle for RWAs | Credit risk of the asset itself, not market/oracle risk. |
| **Neko Protocol** | RWA lending vaults on Stellar | A potential *user* of listing-size outputs. |

**Positioning line:** *Oracle Shield watches prices. safe-oracle filters them. MAPTLE sizes the listing.*

What is new here, as far as our search found (not exhaustive — re-check before submission):

1. Deriving **listing sizes** for Stellar lending reserves from live order-book depth, with both a manipulation limit (asks) and a liquidation limit (bids).
2. **Classifying guards by what they compare against**, which is the exact distinction that decided the February incident.
3. Expressing risk in **dollars with stated inputs**, not an opaque score.

---

## 6. Architecture

A stateless, read-only pipeline. Clone, install, run against mainnet, see real numbers.

```
┌─ 1. DISCOVERY ───────────────────────────────────────────────┐
│ Blend V2 + v2.1 + Templar Precept (Q11). Per probe Q2:       │
│   backstop persistent key "RZ" → reward-zone pools (on-chain)│
│   + blend-utils mainnet.contracts.json (stated seed list)    │
│   + factory.is_pool(id) to verify any pool from elsewhere    │
│ Factory storage holds no pool list; RPC events reach ~7 days.│
└───────────────┬──────────────────────────────────────────────┘
                ▼
┌─ 2. POOL READS (Stellar RPC simulateTransaction, read-only) ─┐
│ pool config · reserve list · per-reserve c_factor, l_factor, │
│ supply, liabilities, supply cap · oracle contract address    │
└───────────────┬──────────────────────────────────────────────┘
                ▼
┌─ 3. ORACLE CLASSIFICATION ───────────────────────────────────┐
│ raw Reflector │ wrapper vs previous window │ wrapper anchored │
│ to an independent source (RedStone / NAV)                    │
└───────────────┬──────────────────────────────────────────────┘
                ▼
┌─ 4. MARKET DEPTH (Horizon /order_book, keyless, ≤200 levels) ┐
│ asks → manipulation cost    bids → liquidation capacity      │
│ USD conversion · fair price from a stated reference          │
└───────────────┬──────────────────────────────────────────────┘
                ▼
┌─ 5. MODEL (cost-model.ts — pure, tested) ────────────────────┐
│ tier · cost vs extractable · safe anchored cap ·             │
│ safe listing size + binding constraint                       │
└───────────────┬──────────────────────────────────────────────┘
                ▼
┌─ 6. OUTPUTS ─────────────────────────────────────────────────┐
│ JSON snapshot (also the offline fallback for judges)         │
│ React UI: pool list → reserve card → issuer view             │
│ On-chain: attestation tx hashes and/or registry contract ID  │
└──────────────────────────────────────────────────────────────┘
```

### Data sources

| Source | Used for | Notes |
|---|---|---|
| Stellar RPC (`getLedgerEntries`, `getContractData`, `simulateTransaction`, `getHealth`) | Pool and reserve state | SDF does not run a public **mainnet** RPC. Keyless and working on Dec 17: `https://mainnet.sorobanrpc.com`, `https://soroban-rpc.mainnet.stellar.gateway.fm`. Retention 120,960 ledgers (~7 days). |
| Horizon (`/order_book`, `/trades`, `/assets`) | Depth, trade history, asset issuers | Public SDF Horizon, keyless. Order book capped at 200 levels per side. **Cannot** list a contract's operations (`/accounts/C…/operations` returns 400). |
| Reflector (SEP-40) | Oracle being assessed | VWAP from SDEX trades, 300-second windows. |
| RedStone (SEP-40) | Fair-price reference (Q10) | `CBMGLK…`; USTRY and CETES sourced only from the Etherfuse API. Not every asset has a feed (no AQUA, USDGLO, USPC) |
| `blend-utils/mainnet.contracts.json` | Seed list of Blend contracts and named pools | Published by Blend on GitHub. A stated seed list, not a full enumeration. |
| ~~Stellar Expert API~~ | — | Returns HTTP 402 Payment Required as of Dec 17. Not used. |

**Both public endpoints drop connections intermittently** ("fetch failed" several times on Dec 17, from RPC and Horizon). The reader must retry with backoff.

### Known contract IDs (mainnet)

"Chain" in the source column means the ID was read from mainnet storage or a contract call on Dec 17 (around ledger 66,034,800).

**Blend infrastructure**

| Contract | ID | Source |
|---|---|---|
| Blend v2.1 Pool Factory | `CACUXRNBUFV7BFPKUDLVJFQI6H7EHHNSJPOFJSCWJCYUUYMORM6C63AL` | Blend docs. Chain: instance `PoolMeta` holds only backstop, BLND and pool wasm hash `a41fc53d…350e` |
| Blend v2.1 Backstop | `CCS4AZ5ORM6VLLPJTJUFRNXWBMHOO3L5WHHRPL2ZMILE35ZDMQFHOQMJ` | Blend docs. Chain: also listed as the factory's `backstop` |
| Blend V2 Pool Factory | `CDSYOAVXFY7SM5S64IZPPPYB4GVGGLMQVFREPSQQEZVIWXX5R23G4QSU` | `blend-utils/mainnet.contracts.json` (`poolFactoryV2`) |
| Blend V2 Backstop | `CAQQR5SWBXKIGZKPBZDH3KM5GQ5GUTPKB7JAFCINLZBC5WXPJKRG3IM7` | `blend-utils` (`backstopV2`). Chain: reward zone is empty |
| Blend V1 Pool Factory | `CCZD6ESMOGMPWH2KRO4O7RGTAPGTUPFWFQBELQSS7ZUK63V3TZWETGAG` | `blend-utils` (`poolFactory`) |
| Blend V1 Backstop | `CAO3AGAMZVRMHITL36EJ2VZQWKYRPWMQAPDQD5YEOF3GIF7T44U4JAL3` | `blend-utils` (`backstop`). Chain: reward zone holds 5 V1 pools |
| Blend Emitter | `CCOQM6S7ICIUWA225O5PSJWUBEMXGFSSW2PQFO6FP4DQEKMS5DASRGRR` | Blend docs. Chain: in the v2.1 backstop's instance storage |
| BLND token (Soroban) | `CD25MNVTZDL4Y3XBCPCJXGXATV5WUHHOWMYFF4YBEGU5FCPGMYTVG5JY` | Blend docs. Chain: in factory `PoolMeta` |

**Pools (V2 / v2.1 interface)**

| Pool | ID | Source | Reserves (Dec 17) |
|---|---|---|---|
| v2.1 reward-zone pool | `CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO` | Chain: v2.1 backstop `RZ`; `is_pool` = true on the v2.1 factory | XLM, USDC, EURC. Status 0 |
| YieldBloxV2 (Feb incident pool) | `CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS` | `blend-utils` (`YieldBloxV2`) | XLM, USDC, EURC, AQUA, USDGLO, USTRY, CETES, PYUSD. **USTRY and CETES `c_factor` = 0.** Status 3 = **On-Ice: borrowing disabled** |
| FixedV2 | `CAJJZSGMMM3PD7N33TAPHGBUGTB43OC73HVIK2L2G6BNGGGYOSSYBXBD` | `blend-utils` (`FixedV2`) | XLM, USDC, EURC. Status 3 |

**Oracles**

| Contract | ID | Source |
|---|---|---|
| Reflector (Stellar assets) | `CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M` | **Verified on chain**: 14 decimals, resolution 300 s, base USDC, 52 assets, prices USTRY and CETES. Used under the YieldBloxV2 oracle wrapper |
| Reflector (external crypto) | `CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN` | **Verified on chain**: listed in the v2.1 pool's oracle wrapper storage (14 decimals, resolution 300) |
| Oracle wrapper of YieldBloxV2 | `CD74A3C54EKUVEGUC6WNTUPOTHB624WFKXN3IYTFJGX3EHXDXHCYMXXR` | Chain: pool `get_config`. Stores per-asset `max_dev` (10 for USTRY and CETES), `MaxAge` 900, base USDC |
| Oracle wrapper of v2.1 pool and FixedV2 | `CCVTVW2CVA7JLH4ROQGP3CU4T3EXVCK66AZGSM4MUQPXAI4QHCZPOATS` | Chain: pool `get_config`. `max_dev` 60 (XLM), 20 (USDC, EURC), `MaxAge` 900, base USD |

**Assets** (identify by issuer or contract, never by code: Horizon shows 13 issuers using the code `USDY`)

| Asset | Issuer / SAC | Source |
|---|---|---|
| USTRY | issuer `GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC`, SAC `CBLV4ATSIWU67CFSQU2NVRKINQIKUZ2ODSZBUJTJ43VJVRSBTZYOPNUR` | Chain: SAC `name()` of a YieldBloxV2 reserve |
| CETES | same issuer, SAC `CAL6ER2TI6CTRAY6BFXWNWA7WTYXUXTQCHUBCIBU5O6KM3HJFG6Z6VXV` | Chain: as above |
| USDC | issuer `GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN`, SAC `CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75` | Chain: as above |

| RedStone SEP-40 | `CBMGLKUQZVSAIL5CPDDAWSUY7MAKXISHMOZEVLMBUWBMFGHRJSR4WYRF` | RedStone monorepo deployments file; read on chain Dec 18 (decimals 8, resolution 43200) |
| USPC | issuer `GARSY67GO23LDNMWLB5CWW7E6AGHGPU5TCDZF4EYO5UMBV4V4R5FRBO2`, SAC `CCIMELDVXPSNVYLMZB3YA7X52IIETA63PLHBVQJGQW3WSGEKHUC3EAPC` | Chain: SAC `name()` of a Templar reserve |

**Templar Precept** (Q11): pool, factory and adapter IDs for the 5 pools are in `packages/reader/src/known.ts` (`TEMPLAR`), from `Templar-Protocol/precept` `registry/mainnet.jsonl` @f04c8654, each checked on chain.

---

## 7. The model

Implemented in `cost-model.ts`. All money in USD.

### Inputs per reserve

| Symbol | Meaning |
|---|---|
| `P` | Fair price of the collateral (stated reference: RedStone feed, issuer NAV, or long-run median) |
| asks / bids | Honest resting orders on the oracle's source market, in USD |
| `c` | Blend collateral factor of the reserve |
| `l` | Blend liability factor of the borrowed asset |
| `f = c·l` | Effective factor: inflated collateral value × `f` = what can be borrowed |
| `L` | Liquidity the pool can lend right now |
| `cap` | Remaining supply cap on the collateral (units) |
| `N` | Oracle windows the pool averages |
| guard | `none` · `self` (compares to previous window) · `anchored` (compares to an independent price) |

### Formulas

**Cost to print price `k·P`** (premium over fair value paid to clear honest asks, per window that needs a print):

```
CoM(k) = N_eff · max(0, Σ[asks with price ≤ k·P] amount × (price − P))

N_eff = max(N, guard.windows)   if guard is 'self' and empty windows do NOT repeat
      = N                       otherwise
```

**Value the pool loses at `k`:**

```
EV(k) = units · P · (k·f − 1)        if k·f > 1, else 0
units = min(cap, L / (k·P·f))
       → uncapped: EV(k) = L · (1 − 1/(k·f))
```

**Price ceiling:** only an *anchored* guard bounds the level: `k_max = 1 + maxDev`. A self-referential guard limits speed, not level, so `k_max` is unbounded.

**Search:** `CoM` is a step function that jumps at each ask level, while `EV` rises continuously. The optimum sits just below a step or at `k_max`, so the model evaluates exactly those points.

**Tiers:**

| Tier | Condition |
|---|---|
| CRITICAL | Profitable, and no guard caps the price level (guard is none or self-referential). Resting asks do not count as a cap: clearing them is already in the cost |
| HIGH | Profitable within an anchored bound |
| WATCH | Not profitable, but manipulation costs less than 10× what it extracts |
| OK | Manipulation costs 10× or more, or the reserve is not collateral |

**Not collateral:** if `c·l = 0` (for example a pool sets `c_factor` to 0 to disable an asset), deposits back no borrowing. The tier is OK, the safe listing reports binding `not-collateral`, and no cap is suggested.

**Safe anchored cap:** if `bound · c · l ≤ 1`, borrowing can never exceed the collateral's true value, so manipulation cannot pay at any size:

```
safe anchored cap = 1/(c·l) − 1
```

Valid only for a cap anchored to an **independent** price.

**Manipulation limit (units):**

- Anchored guard: `min over k ≤ k_max of CoM(k) / (P·(k·f − 1))`, skipping any `k` where even the liquidity-limited loss `L·(1 − 1/(k·f))` is below `CoM(k)`.
- No guard or self-referential guard: no supply cap helps (an attacker deposits a sliver at a huge `k`). The only safe lever is pool liquidity, and the attack must fail at every `k`: **max safe liquidity = min over k of CoM(k) / (1 − 1/(k·f))**, skipping any `k` where the supply cap alone keeps the loss below `CoM(k)`. (Until Dec 18 this was the cost to clear every ask, i.e. only `k = k_max`; see §8.)

**Liquidation limit (units):** sell seized collateral into bids from the top down. At the liquidation threshold, debt ≈ value × `f`, so the average sale price must stay ≥ `P·f`. Bids above that floor build a surplus that bids below it can draw down, but only up to Blend's auction price `P/premium`, with `premium = 1 + (1 − f)/2`: above it the liquidator keeps the difference, not the pool (Q9).

**Safe listing size** = `min(manipulation limit, liquidation limit)`, reported with whichever limit binds.

### Illustrative results (invented order books, real formulas)

| Setup | Tier | Headline |
|---|---|---|
| Thin book, no guard | CRITICAL | $5.20 moves $10.97M |
| Thin book, 10% check vs previous window (the real Feb setup) | CRITICAL | still ~$5.20 |
| Same, but empty windows don't repeat | CRITICAL | ~$10.40 (two prints) |
| Thin book, 10% anchored to an independent price | OK | nothing extractable |
| Thin book, +200% anchored | HIGH | $5.20 moves $6.69M |
| Deep ladder, no guard | OK | $100.5M to extract $2.0M |
| Medium ladder, no guard | WATCH | $5.0M to extract $2.0M |
| Thin book + thin bids, 10% vs previous window | — | **Safe listing: $0.** Pool liquidity above $5.20 is drainable |
| Thin book + thin bids, 10% anchored | — | **Safe listing: ~$181**, limited by liquidation depth |

The last row is the core finding: **even with a perfect oracle, a thin market can only back a tiny amount of collateral.** Fixing the oracle does not close the RWA gap by itself; market depth does.

---

## 8. What works, what is unverified, what fails

### ✅ Works (tested locally)

- `cost-model.ts`: tiering, cost vs extractable, guard classification, safe anchored cap, manipulation limit, liquidation limit, safe listing size.
- 22 unit tests pass (`node --experimental-strip-types --test cost-model.test.ts`, Node ≥ 22.6).
- Reproduction of the real February guard configuration: a 10% check against the previous window still scores CRITICAL at ~$5.

### ✅ Works against mainnet (Dec 17, scripts in `scripts/`)

- Keyless RPC reads: `getHealth`, `getLedgerEntries`, `getContractData`, `simulateTransaction`.
- **Read-only simulation works with a random, unfunded source account.** No funded key is needed to read pools.
- Pool reads: `get_config` → `{bstop_rate, max_positions, min_collateral, oracle, status}`; `get_reserve_list` → reserve SAC addresses; `get_reserve(asset)` → `{config, data, scalar}`; `get_admin`. (`get_pool_config` does not exist.)
- Factor semantics: `c_factor`, `l_factor`, `max_util`, `util` are 7-decimal fixed point (7500000 = 0.75). `b_rate`, `d_rate` are 12-decimal. `b_supply`, `d_supply`, `supply_cap` are in token base units (`config.decimals`, 7 for all assets seen). Supplied = `b_supply·b_rate/1e12`, borrowed = `d_supply·d_rate/1e12`.
- Asset identity: SAC `name()` returns `CODE:ISSUER` (or `native`).
- Oracle wrappers can be read from instance storage: per-asset `max_dev`, `MaxAge`, base asset, and the underlying Reflector contract and resolution.
- Reflector `lastprice(Stellar(SAC))` returns a 14-decimal price.
- Horizon order books and trade history for USTRY, CETES and TESOURO against USDC and XLM. Trades are served back to 2025-11-06.
- **The February replay has real data.** Horizon still serves the attack trade: `2026-02-22T00:10:21Z`, 0.0501003 USTRY bought for 5.3475699 USDC at **$106.7373** (operation `263454423513071617`). It is the only USTRY/USDC trade above $2 between Feb 21 and 23, among 24,600 trades scanned.
- **First real number:** `scripts/e2e-one-reserve.ts` scores USTRY in YieldBloxV2 end to end (below).

#### First real reserve (Dec 17, ledger ~66,034,928)

Inputs: USTRY/USDC book from Horizon (12 asks, ~$271k; 17 bids, ~$259k), `c_factor`, USDC `l_factor` 0.95, supply cap and USDC liquidity from `get_reserve` (lendable L ≈ $14,806 after `max_util`), fair price P = Reflector `lastprice` ($1.0817).
Assumed: USDC = $1, P = Reflector (not NAV or RedStone), guard = self-referential 10% (Q7 then open; since closed: it compares with the previous window, so the reader now uses 2 windows), N = 1.

| Scenario | Tier | Result |
|---|---|---|
| Actual config (`c_factor` 0) | OK | Not collateral. Nothing extractable |
| **What-if** `c_factor` 0.90, current 10% previous-window guard | CRITICAL | $1,003 of manipulation extracts all $14,806 of lendable USDC. **Safe listing: $0.** Pool liquidity above ~$1,003 is drainable |
| **What-if** `c_factor` 0.90, 10% guard **anchored** to an independent price | OK | **Safe listing: ~$303k**, limited by liquidation depth (bids) |

The what-if rows are hypothetical (the pool does not have `c_factor` 0.90) and are not a live vulnerability. They are the question MAPTLE answers for an operator considering re-enabling the asset. The USTRY/USDC market is far deeper than in February, so manipulation now costs ~$1,000 rather than ~$5. That still isn't enough without an anchored guard.

#### First full scan: 22 false positives, caught before publishing (Dec 17)

The first `scanAll` run scored 22 actual, live configurations CRITICAL or HIGH. Per §14 nothing was written, committed or pushed. All 22 were reader errors, not exposure:

1. **Oracle source.** The v2.1 pool and FixedV2 price XLM and EURC from Reflector's external feed, not SDEX. The scan had modelled SDEX manipulation of an oracle that never reads SDEX. Now: `priceSource` per reserve; non-SDEX rows report only the liquidation limit, status `not-applicable`.
2. **Unpriced collateral.** PYUSD and USDGLO are YieldBloxV2 reserves but are absent from its oracle wrapper. The reader read "absent" as "no guard"; it means the pool cannot value them. Now: skipped with that reason.
3. **Pool status.** Status 3 is On-Ice, and Blend disables borrowing above status 1 (Q13). Now: nothing is extractable from a non-lending pool; what-ifs state that they assume borrowing is re-enabled.
4. **Disclosure gate.** `liveFindings` (actual-config CRITICAL/HIGH, inconclusive included) now blocks the snapshot and prints a disclosure warning; `npm start` exits with code 3. A regression test pins today's 22 as fixed.

Also fixed: order books truncated at Horizon's 200 levels (XLM/USDC asks stopped at +37%) are now read in full by paging `/offers` (3,183 XLM ask levels). Books that still can't be read in full mark CRITICAL/HIGH as `inconclusive`.

After the fixes, a live scan (ledger 66,035,356) gives **no live CRITICAL or HIGH**. The remaining CRITICALs are labelled what-ifs on YieldBloxV2 (e.g. USTRY or CETES re-enabled at `c_factor` 0.9 under a previous-window guard: safe listing $0).

#### Model bugs found on real data (fixed Dec 17, with tests F, F2, G, G2, L4)

1. **Dust ask downgraded CRITICAL to HIGH.** The live book has an ask at the maximum price (2,147,483,647 USDC for 0.0000004 USTRY). The old rule required the best `k` to be above every ask, so this one dust order turned CRITICAL into HIGH. Fixed: any profitable point under a non-anchored guard is CRITICAL.
2. **`c_factor` 0 produced "+Infinity%" and an "unbounded" listing.** Fixed: `Score.notCollateral`, a guard note saying the reserve is not collateral, and `Listing.binding = 'not-collateral'`.
3. **(Found Dec 18) CRITICAL with a positive safe listing.** AQUA's what-if row scored CRITICAL (the attack pays at k ≈ 2.6) yet showed a $14,125 safe listing, because max safe liquidity used only the cost to clear every ask, and AQUA's book has a huge ask far above. Fixed with the min-over-k rule in §7; invariant test: every CRITICAL row under an uncapped guard has a $0 safe listing.

Also seen in the live book: a resting ask at exactly **$106.7372828**, the February attack price, for 1.17 USTRY. Bids include dust at price 0.0000000; the reader must drop zero-price levels before converting quote amounts to units.

### 🟡 Confirmed from documentation, not yet tested live

- Reflector is SEP-40, VWAP from SDEX trades, 300-second windows. (Resolution 300 is confirmed on chain; the VWAP method is from docs.)
- At the time of the incident, Blend's oracle wrapper compared each price to the preceding window.

### ❓ Unverified — still open (see §12)

- What `max_dev` compares against in the **current** wrapper versions (wasm `8cf43882…` on YieldBloxV2, `41df0489…` on the v2.1 pool). Its value is read from chain; its comparison target is not.
- Pools outside the reward zones and the `blend-utils` list.
- Whether DEX offers cross liquidity pools (CAP-38), which decides whether AMM reserves count as defence.
- Whether Reflector's price includes AMM pool reserves (Q15).

### ❌ Fails or ruled out

| Item | Why |
|---|---|
| Historical pool discovery via RPC events | Outside the ~7-day retention window. The v2.1 factory emitted no events in the last 7 days (Dec 17). |
| Pool discovery from factory storage | **Confirmed fails (Q2).** Factory instance storage holds only `PoolMeta`. |
| Pool discovery from Horizon | Horizon does not index contract operations (`/accounts/C…/operations` → 400). |
| Pool discovery from Stellar Expert | API returns HTTP 402 Payment Required. |
| Claiming "every live pool" | Q2 failed. Say "Blend's reward-zone pools and its published pool list". |
| Original `probe-stellar.mjs` | Broken on `@stellar/stellar-sdk` 17 (XDR enums and entry fields changed shape) and its storage-key guesses were wrong. Superseded by `scripts/explore2-4.mjs`. |
| "A +17% cap would have stopped it" | **Retracted.** The pool had a tighter 10% check; it failed because it compared against the wrong reference. |
| Positioning as an oracle risk dashboard | Oracle Shield (funded) and safe-oracle already cover monitoring and guarding. |
| Live watchtower / alerting | Cut. Scope risk with little scoring benefit. |
| x402 paid access | Ruled out. Adds working-product risk for speculative market-fit gain. |

---

## 9. Known limits of the model

State these in the README. A stated limit is more credible than one a judge finds.

- **Fair price is a judgment input.** The source is shown per asset.
- **Fees are ignored**, which understates attack cost. This errs towards flagging too much.
- **Holding time and timing risk** between oracle windows are not modelled.
- **Liquidation** uses Blend's auction terms (Q9): the floor `P·f`, and the liquidator's premium `1 + (1 − f)/2` at block 200 of the auction. Not modelled: the oracle price moving during an auction (up to 400 blocks), liquidator margin, and several collaterals at once. The liquidator's sale into SDEX is a separate transaction from the auction fill.
- **Single collateral, single borrowed asset** per calculation. Cross-collateral positions are not modelled.
- **Order book snapshot.** Depth changes; every output carries the ledger it was read at.
- **AMM reserves** are excluded from cost until CAP-38 behaviour is verified.
- **Pool liquidity** is taken as `supplied × max_util − borrowed` for the borrowed asset. Utilisation limits in Blend may bind differently; to be checked.
- **Search ceiling.** With no anchored guard, the price multiple is searched up to `k = 10⁶`. Asks above that are ignored, which only affects dust such as the 2,147,483,647 ask seen live.
- **The safe anchored cap** holds only within this model and only for a cap anchored to an independent price.

---

## 10. Hackathon rules compliance

| Requirement | Plan | Status |
|---|---|---|
| Public repo with full source and clear README | GitHub, public from day 1 so commit history shows work done during the hackathon | ✅ https://github.com/JohnboscoE/maptle; `README.md` written Dec 18 |
| README: what it does, who it is for, how to run, what is mocked | This document, trimmed | ✅ Dec 18 (`README.md`; live site https://maptle.vercel.app) |
| **Runs on Stellar, with contract IDs or transaction hashes** | Reads mainnet **and** publishes an on-chain artifact (see below) | ✅ Registry contract and attestation on testnet, both in the README |
| "How to run" section or `AGENTS.md`: setup, env vars (no secrets), one start command | `AGENTS.md` + README section; `npm start` | ✅ README "How to run" and `AGENTS.md`; `npm install` then `npm start`; no key needed to run or verify |
| Demo video | Optional; planned anyway (§19) | ⬜ Shot list in `docs/demo-video.md`; not recorded yet |
| Only hackathon-period work is scored | All code written from Dec 14; illustrative fixtures labelled | ✅ |
| Anything judges can't confirm counts as not done | Every number shows its inputs; offline snapshot fallback | ✅ Every row carries its ledger, contracts and Horizon URLs; live checks with their output in `docs/live-checks.md` (Dec 21) |

### The on-chain artifact (decision gate: Dec 22)

A read-only scanner has no contract IDs or transaction hashes of its own. To meet the rule unambiguously:

- **Floor (no Rust, ~½ day):** each scan publishes an attestation on testnet — `manage_data` entries keyed by pool, holding a hash of the scan report. Gives verifiable transaction hashes; anyone can check a published report was not altered. **✅ Done Dec 17** (`packages/reader/src/attest.ts`, `attest-cli.ts`):
  - One transaction per snapshot. Memo (hash) = sha256 of the snapshot file, byte for byte, so `sha256sum` reproduces it. Data entries: `maptle:snapshot` (same 32 bytes), `maptle:ledger` (mainnet ledger, as text), and one per pool, named by the pool contract ID and holding the sha256 of that pool's section (`poolSection`: compact JSON of ledger, pool, its results and skips).
  - `npm run attest` refuses while `liveFindings()` is non-empty, copies the file to `snapshots/attested/<ledger>.json` and appends the transaction to `snapshots/attestations.json`. Time bounds and timestamps come from Horizon, not the local clock (a machine clock 3 h behind caused `tx_too_late`).
  - `npm run verify` recomputes every hash and compares it with the transaction on testnet Horizon. Altering one number in a snapshot fails the memo, `maptle:snapshot` and that pool's entry, and no other pool's.
  - First attestation: tx [`0d135a15febb3293f893461461ba57c621e18ec85b328a3f1fd0d33a90b6ec2a`](https://stellar.expert/explorer/testnet/tx/0d135a15febb3293f893461461ba57c621e18ec85b328a3f1fd0d33a90b6ec2a), testnet ledger 6,294,628, account `GABD5JDSO6AGG5DOITPYJJKGNDULC5AHABHIEZ4V3KYL6TPNTERHRHXV`, snapshot sha256 `635d2c5c…`.
  - Risk: testnet is reset from time to time, which erases these transactions. Re-attest after a reset; the snapshot copies and the hashes in `attestations.json` stay in the repo.
- **Target (small Rust contract, ~1½ days):** a Soroban **risk registry** storing each reserve's tier, safe anchored cap and safe listing size, readable by other contracts and front ends. Gives a contract ID and makes the outputs composable. **✅ Done Dec 17** (`packages/registry`, soroban-sdk 30):
  - Contract [`CDMJSWB23NAJWWGO4NF7RDOW4YDCUTHOKVUGMVJJI4AN45ADXWNHNKE4`](https://stellar.expert/explorer/testnet/contract/CDMJSWB23NAJWWGO4NF7RDOW4YDCUTHOKVUGMVJJI4AN45ADXWNHNKE4) on testnet; wasm `a58305a0…` (14 KB, copy in `packages/registry/deployed/`), admin = the attestation account. No upgrade function.
  - One record per (pool, collateral, debt, scenario): tier, safe size, binding limit and max safe liquidity under the deployed guard and under the anchored fix, the safe anchored cap, the c_factor and whether SDEX prices it. Stamped with the mainnet ledger and the snapshot sha256 (= the attestation memo). Read with `get(key)` or `get_current(key)` (only records of the latest publication); `latest()` names the publication.
  - Records are stored under sha256 of the key: three addresses make a 288-byte key, over the 250-byte limit.
  - Only an attested snapshot is published (`npm run registry:publish`); `npm run registry:verify` reads every record back and compares it byte for byte. First publication: 71 records in 4 transactions, recorded in `snapshots/registry.json`.
  - Build needs `stellar` ≥ 30 (`npm run registry:build`). On Windows GNU, install it with `cargo install --locked stellar-cli --no-default-features`: the default `wasm-opt` feature fails to link.

---

## 11. Roadmap (Dec 16 → Dec 29)

Deadline is Dec 29. Submit on **Dec 28**. Do not touch the 29th.

| Day | Date | Work | Exit condition |
|---|---|---|---|
| 1 | Wed Dec 16 | This document · repo created (public) · run probe Q1–Q5 · day-1 checks (§12) | Q2 and Q5 answered — **probe done Dec 17**, plus one reserve scored end to end (day 5's exit condition). Repo not yet created |
| 2 | Thu Dec 17 | Pool discovery (Blend); Templar Precept if interface matches | List of live pools with IDs |
| 3 | Fri Dec 18 | Pool and reserve reads; confirm factor semantics, decimals, liquidity scaling | One reserve's config read correctly |
| 4 | Sat Dec 19 | Order book reader (asks + bids); USD conversion; fair-price sources | Depth for one real asset |
| 5 | Sun Dec 20 | Wire the model end to end on **one real reserve** | **First real number.** If it looks wrong, stop and fix semantics |
| 6 | Mon Dec 21 | All pools; JSON snapshot export; guard classification from oracle address · **start outreach** to issuers and curators | Full scan runs |
| 7 | Tue Dec 22 | **Decision gate:** attestation (floor) vs registry contract (target). Ship the floor regardless | Transaction hashes exist |
| 8 | Wed Dec 23 | Registry contract on testnet (if go) — otherwise start the UI | Contract ID, or UI skeleton |
| 9 | Thu Dec 24 | React UI: pool list, reserve card (tier, cost vs extractable, guard note, safe listing, binding limit) | Usable UI on real data |
| 10 | Fri Dec 25 | Light day. Issuer view; February replay if Q5 passed | — |
| 11 | Sat Dec 26 | README, `AGENTS.md`, How to run, limits, contract IDs / tx hashes, related work | Docs complete |
| 12 | Sun Dec 27 | **Fresh-clone test** on a clean machine (WSL) · demo video · buffer | Clean clone runs with one command |
| 13 | Mon Dec 28 | **Submit** | Submitted |

### Cut order (if behind)

1. February replay demo
2. Registry contract (fall back to attestations — never cut those)
3. Templar Precept coverage
4. Issuer view polish

Never cut: one real reserve scored end to end, the on-chain artifact, the fresh-clone test.

### Definition of done

- A fresh clone runs with one command in under five minutes.
- At least one real mainnet reserve is scored, with every input traceable to a contract ID, Horizon URL and ledger.
- All tests pass.
- Contract ID and/or transaction hashes are in the README.
- Everything illustrative or mocked is labelled as such.

---

## 12. Day-1 verification checklist

Run Dec 17 against mainnet (ledgers ~66,034,760 to ~66,034,930).

| # | Question | Result (Dec 17) | What it changes |
|---|---|---|---|
| Q1 | How far back can the chosen RPC provider see? | ✅ 120,960 ledgers (~7 days) on both `mainnet.sorobanrpc.com` and `gateway.fm`. Both keyless. Intermittent "fetch failed" from RPC and Horizon | All history goes through Horizon. Reader needs retry |
| Q2 | Can pools be enumerated from Pool Factory storage? | ❌ No. Factory instance storage holds only `PoolMeta`. 🟡 Backstop persistent key `RZ` lists reward-zone pools (v1: 5, V2: 0, v2.1: 1). `blend-utils/mainnet.contracts.json` names V2 pools. `factory.is_pool(id)` verifies any candidate. No factory events in the last 7 days | Discovery = reward zones + Blend's published list, verified on chain. No "every pool" claim |
| Q3 | Pool read function names; factor semantics and decimals | ✅ `get_config`, `get_reserve_list`, `get_reserve`, `get_admin`. Factors 7-decimal, rates 12-decimal (details in §8). Simulation needs no funded account | Reader design settled |
| Q4 | Order book depth for a thin RWA pair | ✅ USTRY/USDC: ~$271k asks, ~$259k bids, spread ~0.05%. CETES/USDC ~$172k asks / ~$263k bids; TESOURO/USDC ~$50k / ~$53k. XLM pairs far thinner (USTRY/XLM ~3,277 XLM of asks) | RWA/USDC markets are no longer dead; model gives non-trivial numbers |
| Q5 | Does Horizon still serve Feb 2026 USTRY trades? | ✅ Yes, from 2025-11-06. The $106.7373 attack trade at 2026-02-22T00:10:21Z is there | The replay demo uses real data |
| Q6 | Does Reflector repeat the last price in an empty window? | ✅ Closed Dec 18. No. Reflector `CALI2B…` runs wasm `25fc3060…1439` = `reflector-network/reflector-contract` v7.1.0 (pulse): a round with no price stores nothing, so the 2-window average needs the manipulated price in 2 rounds. On Feb 22 the off-chain node repeated prices; that was removed in `reflector-node` 46be219 (2026-02-24). Keyed on the wasm hash (`VERIFIED_REFLECTOR` in `known.ts`): an unknown build keeps the cheaper assumption | `emptyWindowsRepeat` = false |
| Q7 | Did Blend's oracle wrapper change after Feb 22? What does `max_dev` compare against? | ✅ Closed from source. Both deployed wrappers are verified builds: wasm `8cf43882…` = `yieldblox/oracle-aggregator` v2.0.0 (YieldBloxV2), wasm `41df0489…` = `blend-capital/oracle-aggregator` v2.0.0 (v2.1 pool, FixedV2). The release wasm's sha256 equals the on-chain hash, `contractmeta` `source_repo` agrees, and neither exports an upgrade function, so the code has not changed. Both compare the latest Reflector price with the **previous** one (YieldBlox: `prices(asset, 4)`, first vs second; Blend: previous available round). The guard is self-referential: a manipulated price must hold for **2 consecutive windows**. YieldBloxV2 still has `max_dev` 10 for USTRY and CETES | Guard = `self`, `windows: 2` for known builds; an unknown wasm is labelled unverified. The anchored guard is shown only as a hypothetical fix |
| Q8 | Do DEX offers cross liquidity pools (CAP-38)? | ⬜ Open | Whether AMM depth counts |
| Q9 | How do Blend liquidation auctions price collateral? | ✅ Closed Dec 18 from source. Both pools run pool wasm `a41fc53d…`, the `blend-contracts-v2` v2.0.0 release (commit `c19abee`), so V2 and v2.1 auctions are identical. An auction is allowed once liabilities/l exceed collateral·c (`user_liquidation_auction.rs:49-52`). The lot is worth premium × the debt at the oracle price, premium = 1 + (1 − c·l)/2 (`:107-125`). Dutch schedule (`auction.rs:209-226`): the lot grows 0.5% per block to block 200, then the bid falls 0.5% per block to 0 at block 400. Bad debt goes to the backstop, then to lenders. Liquidations still work in an On-Ice pool | `liquidationLimit` caps each bid's contribution at `P/premium`: the surplus above it is the liquidator's. CETES→USDC anchored what-if: about −6.5% (estimate on the Dec 18 book; exact figure in the next attested scan) |
| Q10 | Fair-price source per asset | ✅ Closed Dec 18. RedStone SEP-40 `CBMGLKUQZVSAIL5CPDDAWSUY7MAKXISHMOZEVLMBUWBMFGHRJSR4WYRF` (ID from RedStone's monorepo deployments file; read on chain: decimals 8, resolution 43200, base USD). Used when under resolution + 1 h old (against ledger close time), converted to USDC with RedStone's USDC price. USTRY and CETES feeds come only from the Etherfuse API: independent of SDEX, not of the issuer. No feed (AQUA, USDGLO, USPC): falls back to the pool's own oracle, stated on the row. Build not source-verified; contract upgradable | `P` |
| Q11 | Templar Precept factory address and interface | ✅ Closed Dec 18. Blend v2 fork (pool wasm `acf7a128…`), one factory per pool, empty reward zone; pools from `Templar-Protocol/precept` `registry/mainnet.jsonl` @f04c8654, each confirmed by its own factory's `is_pool` (Blend's factory says false). Oracle adapter (wasm `c5e1f210…`) → runtime `get_proxy` lists off-chain sources (Pyth Lazer, RedStone, a Chainlink adapter); none price from SDEX | Second protocol, liquidation limit only |
| Q12 | Do any Blend pools list RWAs as live collateral? *(new)* | ❌ None found. YieldBloxV2 has USTRY and CETES at `c_factor` 0 | Output is a what-if listing calculator (§3) |
| Q13 | What do pool status codes mean? *(new)* | ✅ Blend source `pool/src/pool/status.rs`: 0 Admin Active, 1 Active, 2 Admin On-Ice, 3 On-Ice, 4 Admin Frozen, 5 Frozen, 6 Setup. `pool.rs` `require_action_allowed`: **any status above 1 disables borrowing** | YieldBloxV2 and FixedV2 (status 3) lend nothing today |
| Q14 | Which pools' oracles price from SDEX? *(new)* | ✅ Only YieldBloxV2's wrapper (`Stellar` assets over Reflector `CALI2B…`). The v2.1 pool and FixedV2 use Reflector's **external** feed (`Other` symbols over `CAFJZQ…`), which SDEX trades don't move | Manipulation model applies to YieldBloxV2 only; others get the liquidation limit only |
| Q15 | Does Reflector's SDEX price include AMM pool reserves? *(new, Dec 18)* | ⬜ Open. Reflector's USTRY price matches the ratio of the Aqua USTRY/USDC pool, not only order-book trades. If AMM reserves feed the price, an attacker can move it through the pool (constant-product cost), and the order-book cost alone may misstate the attack | Manipulation cost for SDEX-priced assets |

---

## 13. Repository layout and how to run

### Planned layout

```
maptle/
├── README.md                 public summary (from this document)
├── AGENTS.md                 setup, env vars, one start command
├── MAPTLE.md                 this design document
├── packages/
│   ├── model/                cost-model.ts + tests (done)
│   ├── reader/               discovery, pool reads, order books
│   └── registry/             optional Soroban contract (Rust)
├── apps/web/                 React + Vite UI
├── scripts/                  day-1 probe scripts (lib.mjs, explore2-4.mjs, e2e-one-reserve.ts)
└── snapshots/                last scan as JSON (offline fallback for judges)
```

### Running today

```bash
# Node ≥ 22.6 (type stripping). Works in Git Bash or WSL.
npm install
npm start                    # live mainnet scan (about a minute) → report → snapshots/latest.json
SNAPSHOT_ONLY=1 npm start    # report from the bundled snapshot, no network
npm test                     # 152 tests, offline (recorded mainnet and testnet fixtures)
cd packages/reader && npm run record   # re-record the fixture from mainnet
```

Exit codes for `npm start`: 0 ok · 1 no network and no snapshot · 3 a live configuration scored CRITICAL/HIGH (snapshot not written; see §14). If the live scan fails it falls back to the bundled snapshot and says so.

```bash
# Day-1 probe scripts (superseded by packages/reader, kept for the record)

cd scripts && npm install
node explore2.mjs                                       # pools from reward zones + blend-utils list, with reserves
node explore3.mjs                                       # YieldBloxV2 oracle wrapper, RWA order books, trade range
node explore4.mjs                                       # finds the Feb 22 attack trade; Reflector checks
node --experimental-strip-types e2e-one-reserve.ts      # one real reserve scored end to end
```

### Environment variables

| Variable | Purpose | Secret? |
|---|---|---|
| `RPC_URL` | Mainnet Stellar RPC. Default `https://mainnet.sorobanrpc.com` (implemented) | No |
| `HORIZON_URL` | Default `https://horizon.stellar.org` (implemented) | No |
| `SNAPSHOT_ONLY` | `1` = report from the bundled snapshot without network (implemented) | No |
| `ATTEST_SECRET` | Testnet key for publishing attestations. `npm run attest:keygen` creates and funds one (friendbot) and writes it to `.env` | **Yes — never committed** |
| `ATTEST_HORIZON_URL` | Testnet Horizon for attest/verify. Default `https://horizon-testnet.stellar.org` | No |

---

## 14. Responsible disclosure

If a scan finds a **live** pool with real funds scoring CRITICAL or HIGH:

1. Verify the inputs by hand. A wrong decimal is more likely than a live vulnerability.
2. Contact the pool operator privately (pool admin, Script3 via Blend's Discord, or the operator's stated security contact) with the inputs and the calculation.
3. Do not publish the pool's identity, the numbers, or a demo of it until the operator has had reasonable time to act.
4. In the submission, show such findings only in anonymised or post-fix form.

This is the same standard as bug bounty reporting, and the submission should say it follows it.

---

## 15. Where this is heading

Direction after the hackathon, stated as intent, not commitment:

- **A risk-parameter feed for Stellar lending.** The registry contract publishes, per reserve, the safe anchored cap and safe listing size, so pools, curators and wallets can read them on-chain.
- **Issuer reports.** For an RWA issuer: "to make $1M of your token safely listable, the binding limit is X; you need Y of bids within Z% of NAV."
- **More protocols.** Any SEP-40 lending market on Stellar.
- **Funding path.** If the hackathon result and user feedback support it, a Stellar Community Fund application.

---

## 16. Decisions log [internal]

| Date | Decision | Why |
|---|---|---|
| Dec 16 | Chose the RWA collateral lane over agent payments | StellarPay already won a cross-protocol payments router; x402 tooling is crowded; the RWA gap is documented and quantified |
| Dec 16 | Pure TypeScript on the critical path; Rust only for the optional registry | 13 days over the holidays; core skills are TS/Solidity |
| Dec 16 | Corrected the cost model from "clear the book" to "print a trade in the VWAP window" | Reflector prices off trades, not depth |
| Dec 16 | Retracted "a +17% cap would have stopped it" | The pool had a 10% check anchored to the previous window; added guard classification |
| Dec 16 | Pivoted from risk dashboard to listing-size calculator | Oracle Shield (funded) and safe-oracle already cover monitoring and guarding |
| Dec 16 | Added the liquidation limit (bids) | Explains the RWA gap: even a perfect oracle leaves thin assets unlistable |
| Dec 16 | No x402 add-on | Risk to working product outweighs speculative market-fit gain |
| Dec 16 | Named the project MAPTLE | Note: one letter from "Maple", an established DeFi lending protocol; risk of misreading |
| Dec 17 | Cover Blend V2 and v2.1, not v2.1 only | Three Blend deployments exist; the incident pool and most named pools are V2 |
| Dec 17 | Discovery = backstop reward zones + `blend-utils` list, each verified with `is_pool` | Factory storage, Horizon and RPC events can't enumerate pools; Stellar Expert is paid |
| Dec 17 | Lead with the what-if listing calculator | No pool lists an RWA as live collateral today, so live tiers alone would show nothing |
| Dec 17 | CRITICAL = profitable under any non-anchored guard; added a `not-collateral` outcome | Live data: a dust ask downgraded CRITICAL to HIGH, and `c_factor` 0 printed "+Infinity%" |
| Dec 17 | Keep the replay demo | The real attack trade is still on Horizon |

---

## 17. Risk register [internal]

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Fails "runs on Stellar" requirement | Medium | Disqualification or low score | Attestations shipped by Dec 22, no matter what |
| Pools can't be enumerated (Q2) | **Happened** | "Every pool" claim lost | Reward zones + `blend-utils` list, stated as such |
| No live RWA collateral to score | **Happened** | Live tiers look uneventful | Lead with what-if listing sizes; the gap itself supports the problem statement |
| Wrong factor semantics or decimals | Low (was medium) | Every number wrong | Decimals read from chain Dec 17; still hand-verify each new reserve |
| Judge's RPC rate-limited or flaky | Medium | Demo fails on clone | Retry with backoff, two working public defaults, offline snapshot |
| Feb 2026 history gone (Q5) | Low (was medium) | No replay demo | Trade confirmed on Horizon Dec 17; record it as a fixture now in case retention changes |
| Competitor ships the same idea | Low–medium | Innovation score | Re-run prior-art search on Dec 26 |
| Live pool found exposed | Low | Ethical and legal exposure if mishandled | §14 disclosure process |
| Scope creep / burnout | High | Late or broken submission | Cut order in §11; submit Dec 28 |

---

## 18. Judging criteria self-check [internal]

Projected estimates, not predictions. Re-score on Dec 26.

| Criterion | Max | Projected | What would raise it |
|---|---|---|---|
| Working product | 30 | ~21 | Real reserve scored; foolproof clone-and-run; snapshot fallback |
| Innovation | 25 | ~18 | Registry contract; liquidation limit shown on real data |
| Market fit | 25 | ~19 | One real reply from an issuer or curator saying they'd use it |
| Code quality | 20 | ~15 | Verified semantics; tests for the reader; clear module boundaries |
| **Total** | 100 | **~73** | Range ~55 (Q2/Q5 fail, no artifact) to ~76 (everything lands) |

Ties go to the higher working-product score, so working product comes first whenever a trade-off arises.

---

## 19. Demo script

Two to three minutes. Optional per the rules, but it carries the story.

1. **(0:00–0:25) The gap.** More than $5B of tokenized RWAs on Stellar; a tiny fraction usable as collateral. Why: nobody knows how much is safe to accept.
2. **(0:25–0:55) The incident.** Feb 22: a ~$5 trade, a 10% check that compared the price against itself, ~$10.97M borrowed. Show the guard classification on the reconstructed setup.
3. **(0:55–1:45) MAPTLE on real data.** Live scan; open one reserve: cost vs extractable, guard type, safe anchored cap, safe listing size and which limit binds.
4. **(1:45–2:15) The finding.** Same asset with a perfect oracle: still only a small safe listing, because the bids aren't there. The RWA gap in one number.
5. **(2:15–2:40) Verifiability.** Contract ID / transaction hashes; one command to run; every number traceable.

---

## 20. Glossary

| Term | Meaning |
|---|---|
| SDEX | Stellar's built-in order-book exchange |
| VWAP | Volume-weighted average price over a time window |
| SEP-40 | Stellar's standard oracle interface (`lastprice`, `price`, `prices`) |
| Reflector | A SEP-40 oracle on Stellar that derives prices from SDEX trades |
| RedStone | A SEP-40 oracle provider with RWA feeds on Stellar |
| Blend | Stellar's isolated-pool lending protocol |
| `c_factor` | Share of a collateral's value that counts towards borrowing |
| `l_factor` | Liability factor applied to borrowed assets |
| Anchored guard | A price check against an independent reference |
| Self-referential guard | A price check against the same feed's previous value |
| Safe listing size | Most collateral a pool can accept before manipulation pays or liquidations can't be sold |

---

## 21. References

### Hackathon

- Stellar Hacks: Full Orbit — https://dorahacks.io/hackathon/stellar-hacks-full-orbit
- Official rules — https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules
- Ideas tab — https://dorahacks.io/hackathon/stellar-hacks-full-orbit/ideas
- Stellar Hacks Telegram — https://t.me/+xbR70co9lYU1YmQx
- Stellar Dev Discord — https://discord.gg/stellardev
- ⚠️ The team never DMs first asking for keys, seed phrases or payment.

### The incident (Feb 22, 2026)

- Blockaid — containment and the `max_dev = 10` wrapper detail — https://blockaid.io/blog/73-quarantined-how-blockaid-and-stellar-validators-contained-a-10m-price-manipulation-attack
- rekt.news — https://rekt.news/yieldblox-rekt
- QuillAudits — https://quillaudits.com/blog/hack-analysis/yeildblox-10m-hack-explained
- BlockSec — https://blocksec.com/blog/yieldblox-dao-incident-on-stellar-oracle-misconfiguration-enabled-a-10m-drain
- Halborn — https://www.halborn.com/blog/post/explained-the-yieldblox-hack-february-2026
- Oracle poisoning analysis (dev.to) — https://dev.to/ohmygod/the-yieldblox-10m-oracle-poisoning-how-one-trade-in-a-dead-market-drained-an-entire-lending-pool-2k5d
- Defensive patterns after the incident (dev.to) — https://dev.to/ohmygod/oracle-security-design-patterns-5-defensive-layers-every-defi-protocol-needs-after-the-10m-8nb

### The RWA gap

- crypto.news — "Stellar's $3B RWA market faces a $2M DeFi gap" — https://crypto.news/stellars-3b-rwa-market-faces-a-2m-defi-gap/
- KuCoin summary of the RedStone report — https://www.kucoin.com/news/flash/stellar-s-3b-rwa-market-stalls-in-defi-as-pricing-and-oracles-remain-key-bottlenecks
- Cointelegraph — RWA market nears $4B — https://cointelegraph.com/news/stellar-tokenized-rwa-market-nears-4b-after-fourfold-2026-growth
- RedStone — data standard for Stellar RWAs (feed list) — https://blog.redstone.finance/2026/06/04/reliability-at-scale-redstone-and-the-data-standard-for-stellars-rwa-moment/
- RedStone — USDY and SEP-40 — https://blog.redstone.finance/2026/08/05/redstone-brings-ondos-usdy-to-stellar-defi-with-sep-40-integration/

### Protocols and contracts

- Blend docs — https://docs.blend.capital
- Blend v2.1 mainnet deployments — https://docs.blend.capital/mainnet-deployments
- Blend V1/V2 contract and pool IDs (`blend-utils`) — https://github.com/blend-capital/blend-utils/blob/main/mainnet.contracts.json
- Blend app — https://mainnet.blend.capital
- `blend-contract-sdk` — https://docs.rs/crate/blend-contract-sdk/latest
- Templar Precept (Blend v2 fork) — https://defillama.com/protocol/templar-precept
- Reflector interface docs — https://reflector.network/docs/interface
- Stellar oracle providers — https://developers.stellar.org/docs/data/oracles/oracle-providers
- SEP-40 spec — https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0040.md
- `sep-40-oracle` crate — https://docs.rs/sep-40-oracle/1.3.0/src/sep_40_oracle/lib.rs.html

### Stellar data APIs

- RPC `getEvents` and retention — https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getEvents
- Ingesting events — https://developers.stellar.org/docs/build/guides/events/ingest
- RPC providers — https://developers.stellar.org/docs/data/apis/rpc/providers
- Horizon order book — https://developers.stellar.org/docs/data/apis/horizon/api-reference/retrieve-an-order-book
- `@stellar/stellar-sdk` — https://www.npmjs.com/package/@stellar/stellar-sdk

### Building tools

- Stellar Skills — https://skills.stellar.org/ (index: https://skills.stellar.org/llms.txt)
- Raven MCP server — https://raven.stellar.org/docs
- Building with AI on Stellar (Docs MCP) — https://developers.stellar.org/docs/build/building-with-ai
- Scaffold Stellar — https://developers.stellar.org/docs/tools/scaffold-stellar
- Reflector MCP (community) — https://lobehub.com/mcp/bran18-reflector-mcp

### Related work

- Stellar Oracle Shield (SCF) — https://communityfund.stellar.org/submissions/recQ4g4OKMNXnHQX4
- safe-oracle — https://docs.rs/crate/safe-oracle/latest
- Credio / Untangled (SCF) — https://communityfund.stellar.org/submissions/rec5hF8af5tfhSlT2
- Neko Protocol — https://github.com/Neko-Protocol
- Stellar Builder Summit (São Paulo) winners — https://developers.stellar.org/meetings/2026/08/13

### Project files

- `packages/model/cost-model.ts` — the model
- `packages/model/cost-model.test.ts` — 22 tests
- `scripts/lib.mjs` — read helpers (instance storage, simulation with retry)
- `scripts/explore2.mjs`, `explore3.mjs`, `explore4.mjs` — day-1 probe (Dec 17)
- `scripts/e2e-one-reserve.ts` — first real reserve scored end to end
- `scripts/probe-stellar.mjs` — original probe, superseded (broken on SDK 17)
