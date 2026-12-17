// Mainnet identifiers. Every one has a stated source (AGENTS.md hard rule 1).
// "chain" = confirmed by a mainnet read on 2026-12-17 (MAPTLE.md §6).

import type { DiscoverySources } from './pool.ts';
import type { ClassicAsset } from './asset.ts';

export const BLEND: DiscoverySources = {
  factories: [
    // docs.blend.capital/mainnet-deployments; chain: PoolMeta holds the v2.1 backstop
    { id: 'CACUXRNBUFV7BFPKUDLVJFQI6H7EHHNSJPOFJSCWJCYUUYMORM6C63AL', version: 'v2.1' },
    // blend-utils/mainnet.contracts.json "poolFactoryV2"; chain: is_pool(YieldBloxV2) = true
    { id: 'CDSYOAVXFY7SM5S64IZPPPYB4GVGGLMQVFREPSQQEZVIWXX5R23G4QSU', version: 'v2' },
  ],
  backstops: [
    { id: 'CCS4AZ5ORM6VLLPJTJUFRNXWBMHOO3L5WHHRPL2ZMILE35ZDMQFHOQMJ', version: 'v2.1' },  // Blend docs
    { id: 'CAQQR5SWBXKIGZKPBZDH3KM5GQ5GUTPKB7JAFCINLZBC5WXPJKRG3IM7', version: 'v2' },    // blend-utils "backstopV2"
  ],
  seeds: [
    { id: 'CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS', name: 'YieldBloxV2', source: 'blend-utils' },
    { id: 'CAJJZSGMMM3PD7N33TAPHGBUGTB43OC73HVIK2L2G6BNGGGYOSSYBXBD', name: 'FixedV2', source: 'blend-utils' },
  ],
};

// Chain: listed as the underlying oracle in YieldBloxV2's wrapper; decimals 14, resolution 300, base USDC.
// Prices Stellar assets from SDEX trades (Reflector docs: VWAP over 300 s windows).
export const REFLECTOR_STELLAR = 'CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M';

// Chain: listed as the underlying oracle of the v2.1 pool's wrapper, assets keyed ["Other", symbol].
// Reflector's external feed: prices come from off-chain markets, not SDEX order books.
export const REFLECTOR_EXTERNAL = 'CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN';

/** Oracles known to price Stellar assets from SDEX trades — the only case the manipulation model covers. */
export const SDEX_PRICED_ORACLES = new Set([REFLECTOR_STELLAR]);

// Oracle wrapper builds whose source was matched to the deployed wasm (MAPTLE.md §12 Q7).
// Evidence: sha256 of the release wasm == on-chain wasm hash; contractmeta source_repo agrees;
// neither build exports an upgrade function, so the deployed code cannot have changed.
// Both compare the latest Reflector price with the previous one: a self-referential check.
export const VERIFIED_WRAPPERS: Record<string, { source: string; compares: string }> = {
  // github.com/yieldblox/oracle-aggregator release v2.0.0 (2025-04-16), src/price_data.rs:
  // prices(asset, 4), accept if |p0 − p1| < p1 × max_dev / 100. Used by YieldBloxV2.
  '8cf43882ff2e6757bef1900973ab26efb1b42b832a640a320a9b881fa501cf76': {
    source: 'yieldblox/oracle-aggregator v2.0.0',
    compares: 'the latest Reflector price with the previous one (prices(asset, 4), first vs second)',
  },
  // github.com/blend-capital/oracle-aggregator release v2.0.0 (2025-04-11), src/price_data.rs:
  // walks back to the previous available price, rejects if |p − p_old| > p_old × max_dev / 100.
  // Used by the v2.1 reward-zone pool and FixedV2.
  '41df04894bf2d8291492326f7a6ab9c90a90cc9828e31990ce8aeeab42680bfd': {
    source: 'blend-capital/oracle-aggregator v2.0.0',
    compares: 'the latest Reflector price with the previous one (previous available round)',
  },
};

// Blend V2 pool status codes (blend-contracts-v2 pool/src/pool/status.rs). Borrowing is
// disabled for any status above 1 (pool/src/pool/pool.rs, require_action_allowed).
export const POOL_STATUS: Record<number, string> = {
  0: 'Admin Active', 1: 'Active', 2: 'Admin On-Ice', 3: 'On-Ice', 4: 'Admin Frozen', 5: 'Frozen', 6: 'Setup',
};
export const borrowingAllowed = (status: number) => status <= 1;

// Chain: SAC name() of a reserve in YieldBloxV2.
export const USDC: ClassicAsset = { code: 'USDC', issuer: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN' };
export const USTRY: ClassicAsset = { code: 'USTRY', issuer: 'GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC' };

// Horizon: the February 22 attack trade (MAPTLE.md §8). Operation 263454423513071617.
export const ATTACK_TRADE_CURSOR = '263454423513071616-0';
