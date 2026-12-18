// Blend pool discovery and reads (V2 / v2.1 interface, verified on mainnet 2026-12-17).

import { Address, xdr, scValToNative } from '@stellar/stellar-sdk';
import type { Chain } from './source.ts';
import { decodePoolConfig, decodeReserve, type PoolConfig, type Reserve } from './decode.ts';
import { parseSacName, type ClassicAsset } from './asset.ts';

const addr = (id: string) => new Address(id).toScVal();

export interface PoolReserve extends Reserve { classic: ClassicAsset }

export interface Pool {
  id: string;
  ledger: number;            // ledger the config was simulated against
  config: PoolConfig;
  reserves: PoolReserve[];
}

/**
 * A reserve's asset. Stellar Asset Contracts answer name() = "CODE:ISSUER" or "native"; a custom
 * Soroban token (seen in Templar pools: deJAAA, earnUSDC) answers its own name, and is identified
 * by its contract address with code = symbol().
 */
async function assetOf(chain: Chain, sac: string): Promise<ClassicAsset> {
  const name = scValToNative((await chain.call(sac, 'name')).retval) as string;
  try { return parseSacName(name); } catch {
    const symbol = scValToNative((await chain.call(sac, 'symbol')).retval) as string;
    return { code: symbol, issuer: null, soroban: true };
  }
}

export async function readPool(chain: Chain, id: string): Promise<Pool> {
  const cfg = await chain.call(id, 'get_config');
  const list = scValToNative((await chain.call(id, 'get_reserve_list')).retval) as string[];
  const reserves: PoolReserve[] = [];
  for (const sac of list) {
    const r = decodeReserve(scValToNative((await chain.call(id, 'get_reserve', [addr(sac)])).retval));
    const classic = await assetOf(chain, sac);
    reserves.push({ ...r, classic });
  }
  return { id, ledger: cfg.ledger, config: decodePoolConfig(scValToNative(cfg.retval)), reserves };
}

// ---------------------------------------------------------------- discovery
//
// The Pool Factory keeps no list of pools (only PoolMeta), RPC events reach ~7
// days back, and Horizon does not index contracts. So candidates come from each
// backstop's reward zone (persistent key "RZ") and a stated seed list, and each
// is kept only if a known factory's is_pool() confirms it.

export interface DiscoverySources {
  factories: { id: string; version: string }[];
  backstops: { id: string; version: string }[];
  /** A seed with a factory is checked against that factory only (Templar: one factory per pool). */
  seeds: { id: string; name: string; source: string; factory?: string; version?: string }[];
}

export interface DiscoveredPool { id: string; version: string; factory: string; foundVia: string[] }

export async function discoverPools(chain: Chain, src: DiscoverySources): Promise<DiscoveredPool[]> {
  const candidates = new Map<string, string[]>();
  const add = (id: string, via: string) => candidates.set(id, [...(candidates.get(id) ?? []), via]);

  for (const b of src.backstops) {
    const rz = await chain.persistent(b.id, xdr.ScVal.scvSymbol('RZ'));
    for (const id of rz ? (scValToNative(rz.val) as string[]) : []) add(id, `reward-zone ${b.version}`);
  }
  for (const s of src.seeds) add(s.id, `seed ${s.name} (${s.source})`);

  const pools: DiscoveredPool[] = [];
  for (const [id, foundVia] of candidates) {
    const seed = src.seeds.find(s => s.id === id && s.factory);
    const factories = seed ? [{ id: seed.factory!, version: seed.version ?? 'unknown' }] : src.factories;
    for (const f of factories) {
      if (scValToNative((await chain.call(f.id, 'is_pool', [addr(id)])).retval) === true) {
        pools.push({ id, version: f.version, factory: f.id, foundVia });
        break;
      }
    }
  }
  return pools;
}
