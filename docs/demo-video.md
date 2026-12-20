# MAPTLE — demo video shot list (3:00)

Target: Stellar Hacks: Full Orbit judges. Every number below is from the attested scan of **mainnet ledger 66,064,738** (Dec 18, 17:30 UTC), so the video matches the README and the on-chain hash.
Rewrite every "Say" line in your own words before recording.

## Before recording

Verified on Dec 19: 150/150 tests pass from a fresh clone; the offline report runs; the web build passes; the attestation memo equals the scan file's SHA-256; no secrets in git history; no live pool scores CRITICAL or HIGH.

Still for you:

- [ ] Open https://maptle.vercel.app in a browser and click through it once.
- [ ] Record the terminal shots with `SNAPSHOT_ONLY=1 npm start`, so the numbers match the README and the attested hash. A live `npm start` gives a newer ledger and different numbers (the CETES attack cost was $754 on Dec 17 and $269 on Dec 18). If you want to show a live run, add it as a short extra clip and say the numbers move with the order book.
- [ ] Close any tab or file showing `.env`. `npm run attest:keygen` wrote a testnet secret there.
- [ ] Terminal font 18–20 pt; browser zoom 125%; OBS 1920×1080, 30 fps.

| Shot | Time | Length |
|---|---|---|
| 1. The gap | 0:00–0:20 | 20 s |
| 2. The incident | 0:20–0:45 | 25 s |
| 3. Eight live pools | 0:45–1:40 | 55 s |
| 4. The finding | 1:40–2:15 | 35 s |
| 5. Check it yourself | 2:15–2:45 | 30 s |
| 6. Close | 2:45–3:00 | 15 s |

## Shot 1 — The gap (0:00–0:20)

**Screen:** maptle.vercel.app, top of the page.
**Say:** "Stellar passed five billion dollars of tokenized real-world assets this year. Earlier in the year, RWA lending pools held under two million of them. A price feed makes an asset eligible as collateral. It doesn't say how much of it is safe to accept. MAPTLE works that out from live order books."
**Sources on screen:** hackathon announcement; RedStone via crypto.news.

## Shot 2 — The incident (0:20–0:45)

**Screen:** the landing animation of the attack (its drawn ladder is labelled illustrative on the page; keep that label in frame).
**Say:** "In February, one small trade in a market with under a dollar of hourly volume pushed USTRY to about a hundred and six dollars. The pool had a ten-percent price check, but it compared each price with the previous one, so it saw no change. About ten to eleven million dollars was borrowed against it. No contract had a bug."
**Sources on screen:** rekt.news, Blockaid.

## Shot 3 — Eight live pools (0:45–1:40)

**Screen:** terminal, `SNAPSHOT_ONLY=1 npm start`. Pause on the header (ledger 66,064,738, 8 pools), then the `YieldBloxV2` block. Then the same pool on the website.
**Say:**
- "This is the attested scan of mainnet ledger 66,064,738: three Blend pools and five Templar Precept pools, each confirmed by its factory."
- "For every collateral: what it costs to push the oracle price, what the pool would lose, what the oracle's guard compares against, and the most the pool can safely accept."
- "No live configuration scores critical or high today. The February pool still lists USTRY and CETES, at a collateral factor of zero, and it's on ice."
- "So for those assets MAPTLE asks a what-if: if a pool listed them at 0.9 and re-enabled borrowing, how much would be safe? Those rows are labelled what-if everywhere."

## Shot 4 — The finding (1:40–2:15)

**Screen:** the CETES what-if row (terminal or site), then the USPC row.
**Say:**
- "CETES as collateral, what-if. With today's guard, about two hundred and seventy dollars of manipulation would take all fourteen thousand eight hundred dollars of lendable USDC. Safe listing: zero."
- "Same ten percent, anchored to an independent price: about two hundred and eighty-two thousand dollars is safe, and the limit is no longer the oracle, it's the buy orders. A perfect oracle still can't make a thin market back a large listing."
- "And a live one: Templar's USPC pool accepts USPC at 0.9 today. On the Stellar DEX its book has no bids at all, so DEX depth can't absorb a liquidation. That's a measurement of depth, not a vulnerability: liquidators may have other exits."

## Shot 5 — Check it yourself (2:15–2:45)

**Screen:** stellar.expert, attestation tx `45696485…b9bc` (show the hash memo) → terminal `npm run verify` → `npm test` (152 pass) → registry contract page `CDMJSW…NKE4`.
**Say:** "Every scan is published on Stellar testnet. The transaction's memo is the SHA-256 of the scan file, and `npm run verify` recomputes it. The risk registry holds one record per pool and collateral that other contracts can read. A hundred and fifty-two tests run offline against recorded responses."
(`npm run registry:verify` takes about a minute; cut it, or skip it.)

## Shot 6 — Close (2:45–3:00)

**Screen:** README "What's real and what isn't", then the one-line pitch.
**Say:** "Real: every pool, oracle and order book, read from mainnet at a stated ledger. What-if and hypothetical rows are labelled. MAPTLE: how much of an asset a Stellar lending pool can safely accept, and whether the limit is the oracle or the market."

## After recording

- Watch it once at full screen: every number readable, no secrets visible.
- Upload to YouTube as **Unlisted**. Add the link to the README's top links and to the DoraHacks BUIDL page.
- On the DoraHacks page include: repo URL, live site, registry contract ID, attestation tx hash, and the video link.
