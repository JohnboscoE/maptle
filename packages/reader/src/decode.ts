// Pure decoders: contract return values (as scValToNative gives them) → plain numbers.
// Fixed-point formats verified on mainnet 2026-12-17 (MAPTLE.md §8):
//   c_factor, l_factor, max_util, util, bstop_rate : 7 decimals (7500000 = 0.75)
//   b_rate, d_rate                                 : 12 decimals
//   b_supply, d_supply, supply_cap                 : token base units (config.decimals)

const SCALAR_7 = 10_000_000;
const RATE_SCALAR = 10n ** 12n;

const big = (v: unknown) => BigInt(v as bigint | number | string);
/** base units → token units without losing precision above 2^53 before the final division. */
const units = (baseUnits: bigint, decimals: number) => {
  const d = 10n ** BigInt(decimals);
  return Number(baseUnits / d) + Number(baseUnits % d) / Number(d);
};

export interface Reserve {
  asset: string;          // SAC contract address
  decimals: number;
  enabled: boolean;
  cFactor: number;
  lFactor: number;
  maxUtil: number;
  supplyCap: number;      // token units
  supplied: number;       // token units
  borrowed: number;       // token units
  available: number;      // token units that can still be borrowed: supplied × max_util − borrowed
}

export function decodeReserve(raw: any): Reserve {
  const { config: c, data: d } = raw;
  const dec = Number(c.decimals);
  const supplied = units(big(d.b_supply) * big(d.b_rate) / RATE_SCALAR, dec);
  const borrowed = units(big(d.d_supply) * big(d.d_rate) / RATE_SCALAR, dec);
  const maxUtil = Number(c.max_util) / SCALAR_7;
  return {
    asset: raw.asset,
    decimals: dec,
    enabled: Boolean(c.enabled),
    cFactor: Number(c.c_factor) / SCALAR_7,
    lFactor: Number(c.l_factor) / SCALAR_7,
    maxUtil,
    supplyCap: units(big(c.supply_cap), dec),
    supplied,
    borrowed,
    available: Math.max(0, supplied * maxUtil - borrowed),
  };
}

export interface PoolConfig {
  oracle: string;
  status: number;         // raw Blend status code; meaning not yet verified (MAPTLE.md §8)
  backstopRate: number;
  maxPositions: number;
  minCollateral: bigint;  // raw, in the oracle's base-asset decimals
}

export function decodePoolConfig(raw: any): PoolConfig {
  return {
    oracle: raw.oracle,
    status: Number(raw.status),
    backstopRate: Number(raw.bstop_rate) / SCALAR_7,
    maxPositions: Number(raw.max_positions),
    minCollateral: big(raw.min_collateral),
  };
}

export interface OracleWrapper {
  base: unknown;                                   // e.g. ['Stellar', <SAC>] or ['Other', 'USD']
  decimals: number;
  maxAgeSeconds: number;
  oracles: { address: string; decimals: number; resolution: number }[];
  assets: Map<string, { maxDev: number; oracleIndex: number; source: unknown }>;   // key: SAC address
}

/**
 * Instance storage of a Blend oracle wrapper. max_dev is a whole percent
 * (the February incident pool's max_dev = 10 was the 10% check). What max_dev
 * is compared AGAINST is not in storage — see Q7 in MAPTLE.md §12.
 */
export function decodeOracleWrapper(storage: [unknown, unknown][]): OracleWrapper {
  const s = new Map(storage.map(([k, v]) => [String(k), v as any]));
  for (const k of ['Assets', 'Oracles', 'Base', 'Decimals', 'MaxAge']) {
    if (!s.has(k)) throw new Error(`not a Blend oracle wrapper: missing "${k}" in instance storage`);
  }
  const assets = new Map<string, { maxDev: number; oracleIndex: number; source: unknown }>();
  for (const [key, v] of Object.entries(s.get('Assets') as Record<string, any>)) {
    const sac = key.split(',')[1];
    assets.set(sac, { maxDev: Number(v.max_dev) / 100, oracleIndex: Number(v.oracle_index), source: v.asset });
  }
  return {
    base: s.get('Base'),
    decimals: Number(s.get('Decimals')),
    maxAgeSeconds: Number(s.get('MaxAge')),
    oracles: (s.get('Oracles') as any[]).map(o => ({ address: o.address, decimals: Number(o.decimals), resolution: Number(o.resolution) })),
    assets,
  };
}
