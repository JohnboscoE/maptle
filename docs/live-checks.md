# Live checks: proof that MAPTLE works

The test suite (`npm test`) runs offline: it replays recorded mainnet responses through the real code. Those tests show the code is correct, but not that it works against the real chains today. This page records checks run **live** against Stellar mainnet, Stellar testnet and the deployed web page. Each section lists:

- what the check does
- the command to run it yourself
- the output we got

**Run on:** Dec 21, 2026, about 20:25–20:35 UTC. Times come from the ledgers, not from a local clock.
**Machine:** Windows 10, Git Bash, Node 22.17.0. None of the checks below needs a key or a `.env` file. They only read.
**Commit:** the commit that added this page, on top of `89a58db`.

## Summary

| # | Check | Against | Result |
|---|---|---|---|
| 1 | Offline test suite | Recorded mainnet data | ✅ 152 of 152 pass |
| 2 | Live scan of every lending pool | Stellar mainnet, ledger 66,118,699 | ✅ 8 pools found, 16 rows scored, no fallback to the bundled scan, no live setting CRITICAL or HIGH |
| 3 | Two scan numbers checked by hand | Stellar mainnet Horizon | ✅ USPC / USDC book has no bids; CETES / USDC book is live |
| 4 | Attestation check with our code | Stellar testnet | ✅ Both attestations match their scan files |
| 5 | Attestation check without our code | Stellar testnet Horizon + `sha256sum` | ✅ Both memos equal the files' SHA-256 |
| 6 | Registry contract check | Soroban contract on testnet | ✅ 73 of 73 records match the attested scan |
| 7 | The web page's "Verify in your browser" | https://maptle.vercel.app + testnet | ✅ 5 of 5 checks pass on the file the live site serves |
| 8 | Contract unit tests | Soroban test environment | ✅ 11 of 11 pass |
| 9 | Fresh clone of the public repo, README steps only | GitHub + mainnet + testnet | ✅ Every step passed; 3 min 53 s from clone to first live report |

Checks 1 and 8 run offline. Check 9 repeats the main steps from a clean clone. All the other checks read live chains or the deployed site.

---

## 1. Offline test suite

**What it does:** runs every unit test for the model, the reader, the attestation code and the web page's verifier. The reader tests feed recorded mainnet responses (contract storage, Horizon order books, oracle prices) through the same code `npm start` uses. No network is needed.

```sh
npm test
```

```
# tests 152
# pass 152
# fail 0
# duration_ms 30955
```

## 2. Live scan of Stellar mainnet

**What it does:** `npm start` runs these steps in order:

1. **Finds the pools.** It reads Blend's backstop reward zone and Blend's published pool list, and asks each pool's factory to confirm the pool is real (`is_pool`). Templar Precept pools come from Templar's published list, and each is confirmed by its factory the same way.
2. **Reads each pool** from Soroban contract storage: reserves, collateral factors, pool status (active, on ice or frozen) and the oracle address.
3. **Reads each oracle:** the wrapper's deviation check and window settings, and Reflector's price. The deployed builds are identified by wasm hash.
4. **Reads every Stellar DEX order book** at full depth, by paging Horizon's `/offers`. Asks set the cost of pushing the price up. Bids set how much seized collateral a liquidator could sell.
5. **Scores every reserve** with the model in `packages/model/cost-model.ts`:
   - the cost of moving the price
   - the value a borrower could then take out
   - the risk tier
   - the safe listing size, and which limit binds (manipulation or liquidation)
6. **Applies the disclosure gate.** If any live setting scores CRITICAL or HIGH, it refuses to write the snapshot (MAPTLE.md §14).
7. **Writes `snapshots/latest.json`.** Every row records its contract IDs, Horizon URLs and the ledger it was read at.

If the network fails, the scan falls back to the bundled scan and says so. In this run it did not fall back.

```sh
npm start
```

Header and summary of the output (full per-pool rows in [the appendix](#appendix-full-live-scan-output)):

```
Scanning Stellar mainnet (RPC https://mainnet.sorobanrpc.com, Horizon https://horizon.stellar.org). Takes about a minute...

MAPTLE scan — ledger 66118699, closed 2026-12-21T20:28:06Z
Pools found: 8 (backstop reward zones + Blend's published list, each verified by its factory)
...
No live configuration scores CRITICAL or HIGH.

Snapshot written: ...\snapshots\latest.json
```

**What the result shows:**

- **All 8 pools were found:** 3 Blend and 5 Templar Precept. That's the same set as the attested Dec 18 scan, read three days later from a newer ledger.
- **Pool status is read from the chain.** YieldBloxV2 and FixedV2 are status 3 (on ice: borrowing disabled). Templar's USPC pool is status 2 (on ice, set by the admin).
- **The numbers move with the market.** For CETES listed at a 0.9 collateral factor (a what-if row), an attack costing **$599** would move the price enough to take out **$14,805**. On Dec 18 the same attack cost $269. Thin order books make the attack cheap, so the scan sizes the listing at $0 under today's oracle check. With an anchored check (one that compares against an independent price), the limit becomes $281,341, set by liquidation depth.
- **The model labels what it cannot measure.** The scan skips earnUSDC and deJAAA as custom Soroban tokens with no DEX book, and says so. USDGLO and PYUSD are skipped because the pool's oracle doesn't price them.

> Running `npm start` overwrites `snapshots/latest.json` with the new scan. To keep the attested file the README and the video use, run `git checkout -- snapshots/latest.json` afterwards. `SNAPSHOT_ONLY=1 npm start` prints the bundled scan without the network.

## 3. Two scan numbers checked by hand against Horizon

**What it does:** checks two rows of the live scan straight from mainnet Horizon with `curl`, so the result doesn't depend on MAPTLE's reader.

```sh
USDC=GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN
# USPC / USDC (USPC is collateral at 0.9 in Templar's uspc-usdc pool)
curl -s "https://horizon.stellar.org/order_book?selling_asset_type=credit_alphanum4&selling_asset_code=USPC&selling_asset_issuer=GARSY67GO23LDNMWLB5CWW7E6AGHGPU5TCDZF4EYO5UMBV4V4R5FRBO2&buying_asset_type=credit_alphanum4&buying_asset_code=USDC&buying_asset_issuer=$USDC&limit=200"
# CETES / USDC (5-letter code, so credit_alphanum12)
curl -s "https://horizon.stellar.org/order_book?selling_asset_type=credit_alphanum12&selling_asset_code=CETES&selling_asset_issuer=GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC&buying_asset_type=credit_alphanum4&buying_asset_code=USDC&buying_asset_issuer=$USDC&limit=200"
```

Result at mainnet ledger ~66,118,745 (20:31:56 UTC):

| Book | Bids | Asks | Best bid | Best ask | MAPTLE's live scan said |
|---|---|---|---|---|---|
| USPC / USDC | **0** | 0 | — | — | `safe (bids only): $0` |
| CETES / USDC | 20 | 13 | 0.0601298 | 0.0601599 | Scored from these levels; liquidation limit $281,341 |

The USPC row is the live case in the README. Templar's pool accepts USPC at a 0.9 collateral factor, but the DEX book has no bids, so a liquidator has nothing on the DEX to sell seized USPC into. That's still true three days after the attested scan. (Liquidators may have other exits that MAPTLE doesn't see, such as redeeming with the issuer. This measures DEX depth. It isn't a claim that the pool is vulnerable.)

## 4. Attestation check with our code

**What it does:** each published scan is attested on testnet by one transaction from account `GABD5JDS…HRHXV`. In that transaction:

- the memo is the SHA-256 of the scan file, byte for byte
- a `manage_data` entry records the mainnet ledger
- one `manage_data` entry per pool holds the hash of that pool's section of the file

`npm run verify` checks every attestation in `snapshots/attestations.json`. It does five things:

1. Hashes the file in `snapshots/attested/`.
2. Fetches the transaction and its operations from Horizon testnet.
3. Checks that the transaction succeeded and came from the attestation account.
4. Checks that the memo equals the file's hash.
5. Checks that every data entry matches.

```sh
npm run verify
```

```
OK    ledger 66041085  snapshots/attested/66041085.json  https://stellar.expert/explorer/testnet/tx/0d135a15febb3293f893461461ba57c621e18ec85b328a3f1fd0d33a90b6ec2a
OK    ledger 66064738  snapshots/attested/66064738.json  https://stellar.expert/explorer/testnet/tx/45696485a3675dff806aae41d8ff296effb3f913abb4bd3dc070ad27da29b9bc
```

## 5. Attestation check without our code

**What it does:** checks the same thing with only standard tools, so you don't have to trust our verifier.

```sh
sha256sum snapshots/attested/66041085.json snapshots/attested/66064738.json
curl -s https://horizon-testnet.stellar.org/transactions/0d135a15febb3293f893461461ba57c621e18ec85b328a3f1fd0d33a90b6ec2a
curl -s https://horizon-testnet.stellar.org/transactions/45696485a3675dff806aae41d8ff296effb3f913abb4bd3dc070ad27da29b9bc
# The memo field is base64: echo '<memo>' | base64 -d | xxd -p -c 32
```

| Scan file | `sha256sum` | Transaction | Memo (hex) | Succeeded | Testnet ledger, time |
|---|---|---|---|---|---|
| `66041085.json` (Dec 17, 3 pools) | `635d2c5c…95cac3fd` | `0d135a15…` | `635d2c5c…95cac3fd` | true | 6,294,628 · 2026-12-17 08:39:54Z |
| `66064738.json` (Dec 18, 8 pools) | `6edb4c3a…eb0f6f3e` | `45696485…` | `6edb4c3a…eb0f6f3e` | true | 6,318,293 · 2026-12-18 17:32:00Z |

Full hashes: `635d2c5cc7aeb0a18e7593117833b080f544ee22fdfb6118a01bc7fd95cac3fd` and `6edb4c3a701d7f6747ad4225c0d5e532dba0616261364380d07019c5eb0f6f3e`. Both transactions were sent by `GABD5JDSO6AGG5DOITPYJJKGNDULC5AHABHIEZ4V3KYL6TPNTERHRHXV`.

## 6. Registry contract check

**What it does:** the attested Dec 18 scan was also written into a Soroban contract on testnet, `CDMJSWB23NAJWWGO4NF7RDOW4YDCUTHOKVUGMVJJI4AN45ADXWNHNKE4`. It holds one record per pool, collateral, debt and scenario. `npm run registry:verify` does two things:

1. Calls `latest()` and checks that the snapshot hash, the mainnet ledger and the record count equal the attested scan.
2. Calls `get_current` for every row in the scan and checks that the stored risk record equals the scan's, field for field.

```sh
npm run registry:verify
```

```
OK    73 records of snapshot 6edb4c3a… (mainnet ledger 66064738) in CDMJSWB23NAJWWGO4NF7RDOW4YDCUTHOKVUGMVJJI4AN45ADXWNHNKE4
```

The snapshot hash `6edb4c3a…` is the one attested in check 4. So the contract's records, the testnet transaction and the JSON file in the repo all describe the same scan.

## 7. The web page's "Verify in your browser"

**What it does:** the button on https://maptle.vercel.app runs `apps/web/src/lib/verify.ts`, a dependency-free copy of check 4, in the visitor's browser. It:

1. Fetches the scan file the site serves.
2. Hashes it with WebCrypto.
3. Fetches the transaction from Horizon testnet.
4. Compares the memo, the sender and the per-pool hashes.

The same file runs in Node. We pointed it at the file the **deployed** site serves (found through the site's JavaScript bundle). This tests what a visitor sees, not our local copy.

```sh
curl -s https://maptle.vercel.app/assets/66064738-BXyg6NQ_.json | sha256sum
# 6edb4c3a701d7f6747ad4225c0d5e532dba0616261364380d07019c5eb0f6f3e
```

Output of the verifier:

```
OK   Scan file hash matches the published SHA-256 — Computed 6edb4c3a…eb0f6f3e from 459,222 bytes.
OK   Transaction succeeded and its memo equals the computed hash — successful: true. memo type: hash.
OK   Transaction was sent by the attestation account — Source account GABD5JDSO6AGG5DOITPYJJKGNDULC5AHABHIEZ4V3KYL6TPNTERHRHXV.
OK   8 of 8 pool hashes match — Each pool's section of the file equals the manage_data entry named after the pool.
OK   Mainnet ledger of the scan matches the transaction — File says mainnet ledger 66064738.
```

The site returned HTTP 200 after the Dec 21 redeploy. The asset filename changes with each build. To find the current one, look for `66064738-` in the site's main JavaScript file, or just click the button on the page.

## 8. Registry contract unit tests

**What it does:** runs the Soroban contract's own unit tests in the SDK's test environment:

- only the admin can publish, and handing over the admin needs both keys
- the batches of one scan add up
- an older scan, or a different scan for the same ledger, is refused
- a record missing from a newer scan is marked stale
- values round-trip unchanged, including unbounded and missing ones
- publishing emits an event
- records are kept alive for the maximum time-to-live (TTL)
- a publish with no authorisation fails

It needs Rust. Building the contract itself (not needed for the tests) needs `stellar` CLI 30 or later.

```sh
npm run registry:test
```

```
Finished `test` profile [unoptimized + debuginfo] target(s) in 2m 20s
     Running unittests src\lib.rs (target\debug\deps\maptle_registry-6b75c9ba5281c7da.exe)

running 11 tests
test test::constructor_sets_the_admin ... ok
test test::an_older_scan_or_a_conflicting_snapshot_is_refused ... ok
test test::publish_emits_an_event ... ok
test test::publish_requires_the_admin ... ok
test test::batches_of_one_snapshot_accumulate ... ok
test test::a_record_missing_from_a_newer_scan_is_stale ... ok
test test::publish_then_read_a_record ... ok
test test::set_admin_needs_both_keys_and_hands_over ... ok
test test::records_are_kept_alive_for_the_maximum_ttl ... ok
test test::unbounded_and_missing_values_round_trip ... ok
test test::publish_without_auth_fails - should panic ... ok

test result: ok. 11 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.31s
```

## 9. Fresh clone of the public repo

**What it does:** checks that a judge can run MAPTLE from the README alone. In a new, empty folder, with no `.env` and nothing from the working copy, it:

1. clones the public repo (`c870cb4`, the commit before this section was added)
2. runs `npm install`
3. runs the tests
4. prints the offline report
5. runs a live scan
6. verifies the attestations
7. builds the web page

```sh
git clone https://github.com/JohnboscoE/maptle.git && cd maptle
npm install
npm test
SNAPSHOT_ONLY=1 npm start
npm start
npm run verify
npm run web:build
```

| Step | Result |
|---|---|
| `npm install` | 91 packages, 2 min 11 s |
| `npm test` | 152 of 152 pass |
| `SNAPSHOT_ONLY=1 npm start` | Prints the attested scan: ledger 66,064,738, 8 pools, no live CRITICAL or HIGH |
| `npm start` (live) | Mainnet ledger 66,120,073, closed 2026-12-21 22:22:37 UTC: 8 pools, no live CRITICAL or HIGH |
| Clone to first live report | 3 min 53 s |
| `npm run verify` | Both attestations OK |
| `npm run web:build` | Builds, exit code 0 |

---

## What these checks do not prove

- **The attestations and the registry are on testnet, not mainnet.** They prove which scan we published and when. They don't make the scan itself correct. The reader tests and the hand checks in section 3 are the evidence for that.
- **The scan reads the Stellar DEX only.** AMM pools, other venues and issuer redemption aren't counted (README, "Limits").
- **Numbers change every ledger.** A live run gives different figures from the attested scan. That's expected, and it's why the attested file is kept in the repo.

## Appendix: full live scan output

Mainnet ledger 66,118,699, closed 2026-12-21 20:28:06 UTC.

```
MAPTLE scan — ledger 66118699, closed 2026-12-21T20:28:06Z
Pools found: 8 (backstop reward zones + Blend's published list, each verified by its factory)

reward-zone v2.1  CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO  v2.1  status 0 (Admin Active)
  XLM     actual c=0.75    vs USDC  n/a (oracle not SDEX-priced)                safe (bids only): $336,235
  EURC    actual c=0.95    vs USDC  n/a (oracle not SDEX-priced)                safe (bids only): $55,237
  USDC    skipped: quote asset of every order book (USDC); not scored as collateral

YieldBloxV2  CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS  v2  status 3 (On-Ice)
  XLM     actual c=0.75    vs USDC  guard vs prev window: OK       anchored: OK        safe: $336,235 / $336,235 (liquidation)
  EURC    actual c=0       vs USDC  guard vs prev window: OK       anchored: OK        safe: unbounded / unbounded (not-collateral)
  EURC    WHAT-IF c=0.9    vs USDC  guard vs prev window: CRITICAL anchored: OK        safe: $0 / $57,058 (liquidation)  [$4,766 moves $14,567]
  AQUA    actual c=0       vs USDC  guard vs prev window: OK       anchored: OK        safe: unbounded / unbounded (not-collateral)
  AQUA    WHAT-IF c=0.9    vs USDC  guard vs prev window: CRITICAL anchored: CRITICAL  safe: $0 / $0 (manipulation)  [$2,810 moves $8,459]
  USTRY   actual c=0       vs USDC  guard vs prev window: OK       anchored: OK        safe: unbounded / unbounded (not-collateral)
  USTRY   WHAT-IF c=0.9    vs USDC  guard vs prev window: CRITICAL anchored: OK        safe: $0 / $290,363 (liquidation)  [$575 moves $14,629]
  CETES   actual c=0       vs USDC  guard vs prev window: OK       anchored: OK        safe: unbounded / unbounded (not-collateral)
  CETES   WHAT-IF c=0.9    vs USDC  guard vs prev window: CRITICAL anchored: OK        safe: $0 / $281,341 (liquidation)  [$599 moves $14,805]
  USDC    skipped: quote asset of every order book (USDC); not scored as collateral
  USDGLO  skipped: collateral is not priced by the pool's oracle CD74A3C54EKUVEGUC6WNTUPOTHB624WFKXN3IYTFJGX3EHXDXHCYMXXR: the pool cannot value it
  PYUSD   skipped: collateral is not priced by the pool's oracle CD74A3C54EKUVEGUC6WNTUPOTHB624WFKXN3IYTFJGX3EHXDXHCYMXXR: the pool cannot value it

FixedV2  CAJJZSGMMM3PD7N33TAPHGBUGTB43OC73HVIK2L2G6BNGGGYOSSYBXBD  v2  status 3 (On-Ice)
  XLM     actual c=0.75    vs USDC  n/a (oracle not SDEX-priced)                safe (bids only): $336,235
  EURC    actual c=0.95    vs USDC  n/a (oracle not SDEX-priced)                safe (bids only): $55,237
  USDC    skipped: quote asset of every order book (USDC); not scored as collateral

uspc-usdc  CAQUAPB65UWMBBXGLANN7PCJ5XI6W2RKNMP6EAD3BIWD2RYEU6G755NZ  precept v0.1.1  status 2 (Admin On-Ice)
  USPC    actual c=0.9     vs USDC  n/a (oracle not SDEX-priced)                safe (bids only): $0
  USDC    skipped: quote asset of every order book (USDC); not scored as collateral

earnusdc-usdc  CB3EELUOCAXATRGECNKX4YBOMJ7G3GMDC6C2DFVJ6VLPFO35FHGBBULJ  precept v0.1.1  status 4 (Admin Frozen)
  USDC    skipped: quote asset of every order book (USDC); not scored as collateral
  earnUSDC skipped: custom Soroban token CCL3WITWFFXIHV2I52ECV5DPIEOFSTU3PBPR53ILPLF2IP5KHECXRUTY, not a Stellar asset: it has no SDEX order book, so neither manipulation cost nor liquidation depth is measured

xlm-usdc-v2  CDOU4OEOBWACSNAH7T72IAR4JXJDNS4ZFVHT7TWILVKVBOR3DZT3VSK2  precept v0.1.1  status 0 (Admin Active)
  XLM     actual c=0.8     vs USDC  n/a (oracle not SDEX-priced)                safe (bids only): $282,168
  USDC    skipped: quote asset of every order book (USDC); not scored as collateral

dejaaa-usdc-v2  CBH2ITLUBJ7H5A4ZZOWCUJ6LSXSDVN3LAMKVJ3JWIQ6TT5YCYVNA2LDH  precept v0.1.1  status 0 (Admin Active)
  USDC    skipped: quote asset of every order book (USDC); not scored as collateral
  deJAAA  skipped: custom Soroban token CC64WBDGS6QQP22QTTIACYIXT3WF7BBQEYOQPLTP7GTKYY7PZ74QYGSL, not a Stellar asset: it has no SDEX order book, so neither manipulation cost nor liquidation depth is measured

savusd-usdc  CAVE7QQLFHUQ77J424SKM4DMFBAA3SQ3YP33YOO5KECYZCVXEGZF6MFP  precept v0.1.1  status 6 (Setup)
  USDC    skipped: quote asset of every order book (USDC); not scored as collateral

Notes:
  - "safe" = most collateral the pool can accept: under a guard compared to the previous window / anchored to an independent price.
    Deployed wrappers compare with the previous window (verified from source, MAPTLE.md §12 Q7); the anchored column is a hypothetical fix.
  - WHAT-IF rows are hypothetical: the pool does not list the asset at that factor today.
  - Full assumptions and sources (contract IDs, ledgers, Horizon URLs) for every row are in the snapshot JSON.
  - Other debt assets per pair are in the JSON; this table shows USDC debt where the pool lends it.

No live configuration scores CRITICAL or HIGH.
```
