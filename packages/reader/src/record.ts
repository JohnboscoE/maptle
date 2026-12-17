// Records a mainnet snapshot of everything the reader reads, as raw XDR + Horizon
// JSON, into fixtures/. Tests replay it; nothing in the test suite touches the network.
//   cd packages/reader && npm run record
//   RPC_URL=... HORIZON_URL=... npm run record     (optional overrides)

import { writeFileSync } from 'node:fs';
import { xdr, Address } from '@stellar/stellar-sdk';
import { liveChain, liveHorizon, recordingChain, recordingHorizon, emptyRecording, DEFAULT_RPC, DEFAULT_HORIZON } from './source.ts';
import { discoverPools, readPool } from './pool.ts';
import { orderBookPath, assetParams } from './asset.ts';
import { BLEND, REFLECTOR_STELLAR, USDC, USTRY, ATTACK_TRADE_CURSOR } from './known.ts';

const rpcUrl = process.env.RPC_URL || DEFAULT_RPC;
const horizonUrl = process.env.HORIZON_URL || DEFAULT_HORIZON;
const rec = { ...emptyRecording('mainnet'), rpc: rpcUrl, horizon: horizonUrl };
const chain = recordingChain(liveChain(rpcUrl), rec);
const horizon = recordingHorizon(liveHorizon(horizonUrl), rec);

const pools = await discoverPools(chain, BLEND);
console.log(`discovered ${pools.length} pools`);
const oracles = new Set<string>();
const assets = new Map<string, { sac: string; classic: { code: string; issuer: string | null } }>();
for (const p of pools) {
  const pool = await readPool(chain, p.id);
  console.log(`  ${p.id} (${p.version}) ledger ${pool.ledger}: ${pool.reserves.map(r => r.classic.code).join(', ')}`);
  oracles.add(pool.config.oracle);
  for (const r of pool.reserves) assets.set(r.asset, { sac: r.asset, classic: r.classic });
}

for (const o of oracles) await chain.instance(o);
await chain.call(REFLECTOR_STELLAR, 'decimals');
for (const { sac, classic } of assets.values()) {
  const arg = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Stellar'), new Address(sac).toScVal()]);
  await chain.call(REFLECTOR_STELLAR, 'lastprice', [arg]).catch(() => null);   // a recorded miss is still useful
  if (classic.issuer !== USDC.issuer || classic.code !== USDC.code) await horizon.get(orderBookPath(classic, USDC));
}

await horizon.get(`/trades?${assetParams('base', USTRY)}&${assetParams('counter', USDC)}&order=asc&limit=3&cursor=${ATTACK_TRADE_CURSOR}`);

const ledger = Math.max(...Object.values(rec.calls).map(c => c.ledger));
const file = new URL(`../fixtures/mainnet-${rec.recordedAt.slice(0, 10)}.json`, import.meta.url);
writeFileSync(file, JSON.stringify({ ...rec, ledger }, null, 1));
console.log(`recorded ${Object.keys(rec.calls).length} calls, ${Object.keys(rec.instances).length} instances, ` +
  `${Object.keys(rec.horizonGets).length} Horizon responses at ledger ~${ledger} → ${file.pathname}`);
