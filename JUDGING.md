# MAPTLE: a map for judges

Where to find the evidence for each thing a judge is likely to check. Every link is a file in this repo, a transaction on Stellar testnet, or the live site. Numbers are from the attested scan of mainnet ledger 66,064,738 (Dec 18, 2026).

## Submission requirements

| Requirement | Where |
|---|---|
| Public repo with full source | https://github.com/JohnboscoE/maptle (MIT, [`LICENSE`](LICENSE)) |
| README: what it does, who it's for, how to run, what's mocked | [`README.md`](README.md): "Why", "How to run", "What's real and what isn't" |
| Runs on Stellar, with contract IDs or transaction hashes | Reads Stellar mainnet; publishes on testnet. Registry contract [`CDMJSWB2…NKE4`](https://stellar.expert/explorer/testnet/contract/CDMJSWB23NAJWWGO4NF7RDOW4YDCUTHOKVUGMVJJI4AN45ADXWNHNKE4); latest attestation tx [`45696485…`](https://stellar.expert/explorer/testnet/tx/45696485a3675dff806aae41d8ff296effb3f913abb4bd3dc070ad27da29b9bc); every other hash in [`README.md`](README.md#how-a-scan-is-published) |
| Setup, environment variables (no secrets), one start command | [`README.md`](README.md#how-to-run), [`AGENTS.md`](AGENTS.md); `npm install` then `npm start`. No key is needed to run or verify |
| Demo video | https://youtu.be/mhTtaP5kr6s (1 min 58 s); also at the top of the [`README.md`](README.md) |
| Mocked or illustrative parts labelled | [`README.md`](README.md#whats-real-and-what-isnt): Real / Recorded / What-if / Hypothetical / Illustrative / Not built |

## Working product

- **Try it without installing anything:** https://maptle.vercel.app shows the latest attested scan, all 8 pools. Its **Verify in your browser** button hashes the scan file in your browser and checks it, and each pool's hash, against the attestation transaction on Horizon testnet.
- **Run it:** `npm install && npm start` scans mainnet live in about a minute. `SNAPSHOT_ONLY=1 npm start` prints the attested scan with no network.
- **Fresh-clone test (Dec 21):** clone of the public repo to first live report in 3 min 53 s in Git Bash on Windows; every step passed ([`docs/live-checks.md`](docs/live-checks.md#9-fresh-clone-of-the-public-repo)).
- **Live checks (Dec 21):** a live mainnet scan, both testnet attestations (checked with our code and with only `sha256sum` and `curl`), all 73 registry records, and the deployed site's verifier. Every command and its output: [`docs/live-checks.md`](docs/live-checks.md).
- **Tests:** `npm test`, 152 tests, offline: they replay recorded mainnet responses through the real code.
- **Real data:** 3 Blend and 5 Templar Precept pools, 146 results, each with the ledger, contracts and Horizon URLs it was read from (the `provenance` and `assumptions` of each row in [`snapshots/attested/66064738.json`](snapshots/attested/66064738.json)).

## Innovation

- **Not another oracle guard.** Guards and monitors protect the price while a pool runs; MAPTLE sizes the listing before it happens and says which limit binds ([`README.md`](README.md#not-another-oracle-guard)).
- **Listing size, not just a price check.** For each collateral MAPTLE gives the largest amount a pool can safely accept, and which limit binds: the asks (manipulation) or the bids (liquidation). The model is in [`packages/model/cost-model.ts`](packages/model/cost-model.ts), with formulas in [`MAPTLE.md` §7](MAPTLE.md#7-the-model).
- **The finding:** with a sound, anchored oracle guard, the limit moves from the oracle to market depth. CETES what-if: about $269 of manipulation takes $14,806 today; anchored, about $282,175 is safe, and the bids are the limit.
- **Read from deployed code, not docs.** Oracle wrappers and the Reflector build are identified by wasm hash against their published releases; Blend's liquidation premium comes from the deployed contract's source ([`MAPTLE.md` §12](MAPTLE.md#12-day-1-verification-checklist): Q6, Q7, Q9).
- **On-chain outputs:** a testnet attestation per scan, and a Soroban risk registry that other contracts can query with `get_current(key)` ([`packages/registry`](packages/registry)).

## Market fit

- **Who it's for:** pool operators and curators deciding a supply cap, and asset issuers asking how much of their token a pool can take ([`README.md`](README.md#why)).
- **The problem is current:** Stellar has over $5B of tokenized real-world assets, but RWA lending pools held under $2M of them earlier in the year; the February YieldBlox incident lost about $10–11M through a thin market and a self-referential guard ([`README.md`](README.md#why)).
- **A live case:** Templar's USPC pool accepts USPC at 0.9, and its Stellar DEX book had no bids at the scanned ledger ([`README.md`](README.md#a-live-real-world-asset-uspc-on-templar)). We contacted Templar privately about this reading before submitting; no reply yet as of Dec 22.
- **Responsible by design:** a live CRITICAL or HIGH stops the scan from writing anything ([`README.md`](README.md#responsible-disclosure)).

## Code quality

- **Boundaries:** the model is pure functions with no I/O ([`packages/model`](packages/model)); all network reads go through one module that can record and replay ([`packages/reader/src/source.ts`](packages/reader/src/source.ts)).
- **Traceable numbers:** every result carries its inputs' sources, and every on-chain ID in the code has its source written next to it ([`packages/reader/src/known.ts`](packages/reader/src/known.ts)).
- **Honest record:** [`README.md`](README.md#results-we-corrected) lists the results we got wrong and fixed; [`MAPTLE.md` §8](MAPTLE.md#8-what-works-what-is-unverified-what-fails) lists what works, what's unverified and what failed.
- **Checks you can run:** `npm test`, `npm run verify`, `npm run registry:verify`, `npm run registry:test` (contract unit tests).
