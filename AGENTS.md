# AGENTS.md — MAPTLE

Instructions for coding agents working on this repo. Read this first, then `MAPTLE.md` (the source of truth for design, decisions, roadmap and references).

## What this project is

MAPTLE reads Stellar mainnet lending pools (Blend V2/v2.1 and Templar Precept) and live SDEX order books, and computes for each collateral reserve:
- the cost to manipulate its oracle price vs what the pool would lose,
- how its oracle guard is anchored (none / previous window / independent price),
- a **safe listing size** and whether the binding limit is manipulation (asks) or liquidation (bids).

Hackathon: Stellar Hacks: Full Orbit. Deadline Dec 29 2026; **target submission Dec 28**. Solo builder: John.

## Current state

| Path | State |
|---|---|
| `packages/model/cost-model.ts` | Done. Pure functions, no I/O, no deps. Two bugs found on live data fixed Dec 17 (`MAPTLE.md` §8) |
| `packages/model/cost-model.test.ts` | 22 tests passing. All fixtures are **illustrative** (F/F2 mimic shapes seen in the live book) |
| `scripts/lib.mjs` | Read helpers: contract instance storage, read-only simulation with retry |
| `scripts/explore2-4.mjs` | Day-1 probe, run Dec 17. Answers in `MAPTLE.md` §8 and §12 |
| `scripts/e2e-one-reserve.ts` | One real mainnet reserve scored end to end (live calls, not a test) |
| `scripts/probe-stellar.mjs` | **Superseded.** Broken on `@stellar/stellar-sdk` 17; do not use or extend |
| `packages/reader` | Done Dec 17: `source.ts` (only I/O; live + record/replay), `pool.ts` (discovery, pool reads), `oracle.ts` (wrapper, Reflector), `orderbook.ts` + `book.ts` (full depth via `/offers`), `decode.ts`, `assess.ts` (model input, price source, pool status, provenance, assumptions), `scanall.ts` (every pool + disclosure gate), `report.ts`, `cli.ts` (`npm start`), `attest.ts` + `attest-cli.ts` (testnet attestations). All tests offline |
| `snapshots/attested/`, `snapshots/attestations.json` | Each attested snapshot, byte for byte, and its testnet transaction. Never edit an attested file: `npm run verify` would fail |
| `snapshots/latest.json` | Last clean live scan (offline fallback for judges). Written only when the disclosure gate is clear |
| `packages/reader/fixtures/mainnet-2026-12-17.json`, `mainnet-2026-12-18.json` | Recorded mainnet snapshots (raw XDR + Horizon JSON). The Dec 17 one predates Templar and RedStone: its tests pass `{ sources: [BLEND] }`. Re-record: `cd packages/reader && npm run record` |
| `packages/registry` | Soroban risk registry (soroban-sdk 30). `npm run registry:test` (= `cargo test --lib`; plain `cargo test` hangs linking the DLL on windows-gnu). Building the wasm needs stellar-cli ≥ 30 (`npm run registry:build`; on Windows GNU install with `--no-default-features`). **Deployed Dec 17** on testnet: `CDMJSWB23NAJWWGO4NF7RDOW4YDCUTHOKVUGMVJJI4AN45ADXWNHNKE4`, 71 records verified. Deploy/publish/verify: `npm run registry:deploy|publish|verify` (record in `snapshots/registry.json`) |
| `apps/web` | Started Dec 17: React + Vite + Tailwind 4, shadcn structure (`src/components/ui`, `@` = `src`). Shows the latest attested snapshot. `npm run web`. Landing = `src/components/attack-sequence.tsx`: the attack MAPTLE prices, animated on the best-ratio critical USDC pair from the attested snapshot (book shape illustrative). Sidebar = `liquid-glass-expandable-sidebar.tsx`. `cymatic-particle-hero.tsx` (Slider Revolution embed) is kept but unused |

**Frontend rule (John, Dec 17):** every frontend opens with a landing animation of what the product really does, driven by real data, with a static end state under reduced motion.

## Environment

- John develops on **Windows with WSL or Git Bash**. Prefer WSL for anything Node/Rust.
- Node **≥ 22.6** (TypeScript type stripping). Check with `node --version`.
- From the repo root: `npm install`, then `npm start` (live scan, about a minute; `SNAPSHOT_ONLY=1` for offline) and `npm test` (150 tests, no network). After a clean scan: `npm run attest` (testnet, needs `ATTEST_SECRET` in `.env`; `npm run attest:keygen` makes one) and `npm run verify`.
- **The Windows clock on John's machine was ~3 h behind (Dec 17).** Never date anything from the local clock: use the ledger close time (`ledgerClosedAt`) or Horizon's time.
- Reader tests replay `packages/reader/fixtures/`. Never call the network from a test: add data by re-recording (`npm run record` in `packages/reader`).
- TypeScript runs by type stripping: use `import type` for types, `.ts` extensions in imports, no enums or parameter properties.
- Mainnet RPC: SDF runs no public mainnet RPC. Keyless endpoints that worked Dec 17: `https://mainnet.sorobanrpc.com` (default) and `https://soroban-rpc.mainnet.stellar.gateway.fm`. Override with `RPC_URL`. Horizon defaults to `https://horizon.stellar.org`.
- Run the probe scripts: `cd scripts && npm install && node explore2.mjs` (see `MAPTLE.md` §13 for the rest).

## What the probe established (details in `MAPTLE.md` §6, §8, §12)

- **SDK 17 hashes are Uint8Array:** `tx.hash().toString('hex')` gives "1,2,3…". Use `txHashHex(tx)` (attest.ts).
- **SDK 17 XDR shape:** ledger entries are plain fields (`entry.val.contractData.val.instance`), and enums are properties, not functions. Old `.contractData()`-style code fails. `new Contract(id).getFootprint()` gives the instance key.
- **Reads need no funded account.** Simulate with `new Account(Keypair.random().publicKey(), '0')`.
- **Pool reads:** `get_config`, `get_reserve_list`, `get_reserve(asset)`, `get_admin`. Factors (`c_factor`, `l_factor`, `max_util`) are 7-decimal; `b_rate` / `d_rate` are 12-decimal; supplies are in token base units.
- **Discovery:** the factory keeps no pool list. Use backstop persistent key `RZ` (reward zone) plus `blend-utils/mainnet.contracts.json`, and verify each with `factory.is_pool`. Cover Blend **V2 and v2.1**; V1 pools use another interface.
- **Assets:** identify by issuer or SAC address, never by code (many copycat issuers). SAC `name()` returns `CODE:ISSUER`.
- **Network is flaky:** RPC and Horizon both fail intermittently with "fetch failed". Every network call goes through retry with backoff.
- **Order books:** drop zero-price levels before converting bid quote amounts to units. Expect dust asks at the maximum price.
- **No pool lists an RWA as live collateral** (YieldBloxV2 has USTRY and CETES at `c_factor` 0). The main output is a what-if listing size; label what-if inputs as such.
- **Check where the oracle gets its price before modelling SDEX manipulation.** Only `Stellar` assets over Reflector `CALI2B…` are SDEX-priced. `Other` symbols (Reflector external `CAFJZQ…`) are not; those rows get the liquidation limit only.
- **An asset missing from the pool's oracle wrapper is unpriced**, not unguarded. Skip it.
- **Pool status above 1 disables borrowing** (Blend `pool.rs` `require_action_allowed`; 3 = On-Ice). Nothing is extractable from such a pool today.
- **Disclosure gate:** `liveFindings()` must be empty before any snapshot or result is committed or pushed. The first full scan produced 22 false positives that the three rules above fixed; check any new CRITICAL/HIGH by hand first.

## Task order (follow MAPTLE.md §11 and §12)

1. ~~Run the probe~~ — **done Dec 17.** One real reserve already scored by `scripts/e2e-one-reserve.ts`.
2. ~~Build `packages/reader`~~ — **core done Dec 17** (`assessOne` scores one target end to end; live run matches the replay).
3. ~~`scanAll` + `npm start`~~ — **done Dec 17.**
4. ~~Close Q7~~ — **done Dec 17.** Both deployed wrappers compare the latest Reflector price with the previous one (`VERIFIED_WRAPPERS` in `known.ts`); guard = `self`, `windows: 2`.
5. ~~Testnet attestations~~ — **done Dec 17.** First tx `0d135a15…` (MAPTLE.md §10). Re-attest after each committed rescan.
6. ~~Registry contract~~ — **done Dec 17** (decided early; MAPTLE.md §10). Re-publish after each attested rescan.
6a. ~~README~~ — **done Dec 18** (`README.md`: contract ID, every tx hash, how to run, limits). Live site: https://maptle.vercel.app (Vercel project `diatonomis-projects/maptle`; pushes to `main` redeploy it). Keep the README's numbers in step with the latest attested scan.
6b. **Next:** UI polish from John's review of the live site.
7. UI, then README and docs (put the transaction hashes in the README), then the fresh-clone test.
8. ~~Q6, Q9, Q10, Q11~~ — **closed Dec 18** (Reflector build verified; Blend auction premium; RedStone fair price; Templar Precept pools). Still open: Q8 (DEX offers crossing AMM pools) and Q15 (does Reflector's price include AMM reserves).

## Hard rules

1. **Never invent on-chain identifiers.** No made-up contract IDs, issuer addresses, asset codes, function names or decimals. Every identifier comes from the chain or official docs, and its source is written down next to it.
2. **Every output number must be traceable**: contract ID read, Horizon URL fetched, ledger sequence. If an input is assumed, the output says so.
3. **Keep `cost-model.ts` pure.** All network I/O lives in `packages/reader`. The model takes plain numbers.
4. **Tests pass before every commit.** New reader code gets tests against recorded JSON fixtures, not live calls.
5. **Label illustrative data.** Anything invented or reconstructed is marked "illustrative" in code, README and UI.
6. **No secrets in the repo.** `.env` is git-ignored. Only `ATTEST_SECRET` (testnet key) is secret.
7. **Responsible disclosure.** If a *live* pool with real funds scores CRITICAL or HIGH: stop, do not publish the pool or its numbers anywhere (README, UI, commits, logs pushed to GitHub), and tell John. See `MAPTLE.md` §14.
8. **Scope.** Do not add monitoring/alerting, x402 payments or a watchtower. These were deliberately ruled out (`MAPTLE.md` §16).
9. **Don't overclaim.** Do not write "every live pool" unless pool enumeration is verified. Do not claim MAPTLE fixes the February incident.
10. **Commit small and often.** Only work done during the hackathon is scored, and judges see the history.

## Cut order if behind schedule

1. February replay demo → 2. registry contract (keep attestations) → 3. Templar Precept → 4. issuer-view polish.
Never cut: one real reserve scored end to end, the on-chain artifact, the fresh-clone test.

## Definition of done

- Fresh clone runs with one command (`npm start`) in under five minutes, on WSL.
- At least one real mainnet reserve scored, inputs traceable.
- All tests pass.
- Contract ID and/or transaction hashes in the README.
- Illustrative or mocked parts labelled.
