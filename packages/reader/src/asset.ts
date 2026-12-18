// Classic Stellar assets, identified by code AND issuer. Never by code alone:
// Horizon lists 13 different issuers using the code USDY (2026-12-17).

export interface ClassicAsset {
  code: string;
  issuer: string | null;   // null = XLM, or a custom Soroban token (then soroban is true)
  /** A custom Soroban token, not a Stellar Asset Contract: it has no SDEX order book. code = its symbol(). */
  soroban?: true;
}

/** A Stellar Asset Contract's name() is "CODE:ISSUER", or "native" for XLM. */
export function parseSacName(name: string): ClassicAsset {
  if (name === 'native') return { code: 'XLM', issuer: null };
  const m = /^([A-Za-z0-9]{1,12}):(G[A-Z2-7]{55})$/.exec(name);
  if (!m) throw new Error(`"${name}" is not a Stellar Asset Contract name (CODE:ISSUER or native)`);
  return { code: m[1], issuer: m[2] };
}

/** Horizon query parameters for an asset under a given prefix (selling, buying, base, counter). */
export function assetParams(prefix: string, a: ClassicAsset): string {
  if (a.issuer === null) return `${prefix}_asset_type=native`;
  const type = a.code.length <= 4 ? 'credit_alphanum4' : 'credit_alphanum12';
  return `${prefix}_asset_type=${type}&${prefix}_asset_code=${a.code}&${prefix}_asset_issuer=${a.issuer}`;
}

/** Order book of `base` priced in `quote`: asks sell base, bids buy it. Horizon caps at 200 levels. */
export const orderBookPath = (base: ClassicAsset, quote: ClassicAsset) =>
  `/order_book?${assetParams('selling', base)}&${assetParams('buying', quote)}&limit=200`;
