// Records a mainnet snapshot of everything a full scan reads, as raw XDR + Horizon
// JSON, into fixtures/. Tests replay it; nothing in the test suite touches the network.
//   cd packages/reader && npm run record
//   RPC_URL=... HORIZON_URL=... npm run record     (optional overrides)

import { writeFileSync } from 'node:fs';
import { liveChain, liveHorizon, recordingChain, recordingHorizon, emptyRecording, DEFAULT_RPC, DEFAULT_HORIZON } from './source.ts';
import { scanAll } from './scanall.ts';
import { assetParams } from './asset.ts';
import { USDC, USTRY, ATTACK_TRADE_CURSOR } from './known.ts';

const rpcUrl = process.env.RPC_URL || DEFAULT_RPC;
const horizonUrl = process.env.HORIZON_URL || DEFAULT_HORIZON;
const rec = { ...emptyRecording('mainnet'), rpc: rpcUrl, horizon: horizonUrl };
const chain = recordingChain(liveChain(rpcUrl), rec);
const horizon = recordingHorizon(liveHorizon(horizonUrl), rec);

const snap = await scanAll(chain, horizon);
console.log(`scanned ${snap.pools.length} pools, ${snap.results.length} results`);

// The February 22 attack trade, for the replay demo (MAPTLE.md §8).
await horizon.get(`/trades?${assetParams('base', USTRY)}&${assetParams('counter', USDC)}&order=asc&limit=3&cursor=${ATTACK_TRADE_CURSOR}`);

const ledger = Math.max(...Object.values(rec.calls).map(c => c.ledger));
const file = new URL(`../fixtures/mainnet-${rec.recordedAt.slice(0, 10)}.json`, import.meta.url);
writeFileSync(file, JSON.stringify({ ...rec, ledger }));
console.log(`recorded ${Object.keys(rec.calls).length} calls, ${Object.keys(rec.instances).length} instances, ` +
  `${Object.keys(rec.horizonGets).length} Horizon responses at ledger ~${ledger} → ${file.pathname}`);
