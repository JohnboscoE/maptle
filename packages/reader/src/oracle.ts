// Oracle reads: a Blend oracle wrapper's configuration, and a Reflector (SEP-40) price.

import { xdr, Address, scValToNative } from '@stellar/stellar-sdk';
import type { Chain } from './source.ts';
import { decodeOracleWrapper, type OracleWrapper } from './decode.ts';

export interface OracleWrapperRead extends OracleWrapper { id: string; ledger: number; wasmHash: string | null }

/** Reads the wrapper's instance storage. Throws if the contract is not a Blend oracle wrapper. */
export async function readOracleWrapper(chain: Chain, id: string): Promise<OracleWrapperRead> {
  const { ledger, entryXdr } = await chain.instance(id);
  const inst = (xdr.LedgerEntryData.fromXDR(entryXdr, 'base64') as any).contractData.val.instance;
  const storage: [unknown, unknown][] = (inst.storage ?? []).map((e: any) => [scValToNative(e.key), scValToNative(e.val)]);
  // stellar-sdk v17 decodes XDR to plain objects: ContractExecutableWasm { wasmHash: Hash { value } }.
  const wasm: Uint8Array | undefined = inst.executable?.wasmHash?.value;
  return { ...decodeOracleWrapper(storage), id, ledger, wasmHash: wasm ? Buffer.from(wasm).toString('hex') : null };
}

export interface OraclePrice { price: number; timestamp: number; decimals: number; ledger: number; oracle: string }

/** SEP-40 lastprice for a Stellar asset (by SAC address). Price is in the oracle's base asset. */
export async function reflectorPrice(chain: Chain, oracle: string, sac: string): Promise<OraclePrice> {
  const decimals = Number(scValToNative((await chain.call(oracle, 'decimals')).retval));
  const arg = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Stellar'), new Address(sac).toScVal()]);
  const r = await chain.call(oracle, 'lastprice', [arg]);
  const v = scValToNative(r.retval) as { price: bigint; timestamp: bigint } | undefined;
  if (!v) throw new Error(`oracle ${oracle} has no price for ${sac}`);
  return { price: Number(v.price) / 10 ** decimals, timestamp: Number(v.timestamp), decimals, ledger: r.ledger, oracle };
}

/** A contract's wasm hash (hex), from its instance entry, or null for a built-in contract (SAC). */
export async function readWasmHash(chain: Chain, id: string): Promise<string | null> {
  const inst = (xdr.LedgerEntryData.fromXDR((await chain.instance(id)).entryXdr, 'base64') as any).contractData.val.instance;
  const wasm: Uint8Array | undefined = inst.executable?.wasmHash?.value;
  return wasm ? Buffer.from(wasm).toString('hex') : null;
}

// ---------------------------------------------------------------- fair price (Q10)

/** The fair price P used by the model, in USDC (the quote asset of every order book and the usual debt). */
export interface FairPrice extends OraclePrice {
  source: 'redstone' | 'fallback';
  /** Seconds between the price and chain time; null when chain time was not read. */
  ageSecs: number | null;
  /** The assumption line: which source, its age, conversion, and why a fallback was used. */
  detail: string;
}

export interface FairPriceInput {
  redstone: OraclePrice | null;          // RedStone SEP-40, base USD
  usdcUsd: OraclePrice | null;           // RedStone's USDC price, for converting USD into USDC
  fallback: OraclePrice | null;          // the pool's own or Reflector's price
  fallbackBase: 'USD' | 'USDC';
  fallbackLabel: string;                 // e.g. "Reflector CALI2B… (the oracle being assessed)"
  now: number | null;                    // chain time (ledger close), seconds
  maxAgeSecs: number;                    // RedStone older than this is stale
  issuer?: string;                       // set when RedStone's only source for this asset is its issuer
}

const short = (id: string) => `${id.slice(0, 6)}…`;
const hours = (s: number) => `${(s / 3600).toFixed(1)} h`;

/**
 * Picks P. RedStone first: it prices off-chain, so SDEX trades don't move it, unlike Reflector's
 * Stellar feed, which is the oracle being assessed. USD prices are converted into USDC with RedStone's
 * own USDC price when it is available; otherwise USDC is taken as $1, and the line says so.
 * Pure: every price and the clock are inputs.
 */
export function chooseFairPrice(i: FairPriceInput): FairPrice | null {
  const usdc = i.usdcUsd && i.usdcUsd.price > 0 ? i.usdcUsd.price : null;
  const toUsdc = (usd: number) => usd / (usdc ?? 1);
  const conv = usdc ? `converted to USDC at RedStone's USDC price ${usdc}` : 'USDC taken as $1 (no RedStone USDC price)';
  const age = (p: OraclePrice) => (i.now === null ? null : Math.max(0, i.now - p.timestamp));

  const rsAge = i.redstone ? age(i.redstone) : null;
  const stale = rsAge !== null && rsAge > i.maxAgeSecs;
  if (i.redstone && !stale) {
    const ageText = rsAge === null ? 'age not checked (no chain time)' : `${hours(rsAge)} old`;
    const caveat = i.issuer
      ? `; RedStone's only source for this asset is the issuer's (${i.issuer}) price API: independent of SDEX, not of the issuer`
      : '';
    return { ...i.redstone, price: toUsdc(i.redstone.price), source: 'redstone', ageSecs: rsAge,
      detail: `RedStone SEP-40 ${short(i.redstone.oracle)} lastprice in USD, ${ageText}, ${conv}${caveat} (Q10)` };
  }
  if (!i.fallback) return null;
  const reason = !i.redstone ? 'no RedStone price' : `RedStone price ${hours(rsAge!)} old, over the ${hours(i.maxAgeSecs)} limit`;
  const price = i.fallbackBase === 'USD' ? toUsdc(i.fallback.price) : i.fallback.price;
  return { ...i.fallback, price, source: 'fallback', ageSecs: age(i.fallback),
    detail: `${i.fallbackLabel} lastprice${i.fallbackBase === 'USD' ? `, ${conv}` : ''}: ${reason}, so not an independent price (Q10)` };
}

// ---------------------------------------------------------------- Templar oracle adapter (Q11)

export interface TemplarAsset { sources: { oracle: string; asset: unknown }[]; minSources: number; maxAgeSecs: number }
export interface TemplarAdapterRead {
  id: string; ledger: number; wasmHash: string | null;
  runtime: string; base: unknown; decimals: number;
  assets: Map<string, TemplarAsset>;   // key: reserve contract address
}

/**
 * Reads a Templar Precept pool oracle adapter: its CONFIG (parent runtime, base, decimals), then the
 * runtime's source list for each reserve. Throws if the contract is not such an adapter.
 */
export async function readTemplarAdapter(chain: Chain, id: string, reserves: string[]): Promise<TemplarAdapterRead> {
  const { ledger, entryXdr } = await chain.instance(id);
  const inst = (xdr.LedgerEntryData.fromXDR(entryXdr, 'base64') as any).contractData.val.instance;
  const storage = new Map((inst.storage ?? []).map((e: any) => [String(scValToNative(e.key)), scValToNative(e.val)])) as Map<string, any>;
  const cfg = storage.get('CONFIG');
  if (!cfg?.parent_oracle) throw new Error(`not a Templar oracle adapter: no CONFIG.parent_oracle in ${id}`);
  const wasm: Uint8Array | undefined = inst.executable?.wasmHash?.value;
  const assets = new Map<string, TemplarAsset>();
  for (const sac of reserves) {
    const arg = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Stellar'), new Address(sac).toScVal()]);
    const p = scValToNative((await chain.call(cfg.parent_oracle, 'get_proxy', [arg])).retval) as any;
    if (!p) continue;
    assets.set(sac, {
      sources: (p.sources ?? []).map((s: any) => ({ oracle: String(s.oracle), asset: s.asset })),
      minSources: Number(p.min_sources), maxAgeSecs: Number(p.max_age_secs),
    });
  }
  return { id, ledger, wasmHash: wasm ? Buffer.from(wasm).toString('hex') : null,
    runtime: String(cfg.parent_oracle), base: cfg.base, decimals: Number(cfg.decimals), assets };
}
