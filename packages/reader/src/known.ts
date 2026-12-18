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

// ---------------------------------------------------------------- Templar Precept (Q11)
// A fork of Blend v2: same pool read interface (get_config, get_reserve_list, get_reserve), its own
// factory per pool, no reward zone (add_reward is disabled), and its own oracle adapter.
// Source: Templar's deployment registry, github.com/Templar-Protocol/precept registry/mainnet.jsonl
// at commit f04c8654bf0ebd0ec4bdbeca2bed55721f1f665a (2026-12-16), entries with status "active".
// The registry records "what exists, not what is official" (docs/official-markets.md: no official
// market is live yet). Chain (2026-12-18): every pool and factory wasm hash equals the registry's
// (pool acf7a128…, factory 47956ace…, release v0.1.1); each factory's is_pool confirms its own pool
// and Blend's factories reject them. Anyone can deploy a Precept factory, so this is not every pool.
const TEMPLAR_REGISTRY = 'Templar-Protocol/precept registry/mainnet.jsonl @f04c8654';
const TEMPLAR_VERSION = 'precept v0.1.1';
export const TEMPLAR: DiscoverySources = {
  factories: [],
  backstops: [],
  seeds: [
    { id: 'CAQUAPB65UWMBBXGLANN7PCJ5XI6W2RKNMP6EAD3BIWD2RYEU6G755NZ', name: 'uspc-usdc', source: TEMPLAR_REGISTRY,
      factory: 'CAERZVIBUBK4HCZDUZFWLW7T6YFQDGJS5CVCQ6BQT7R5VHOJMHPSVSE3', version: TEMPLAR_VERSION },
    { id: 'CB3EELUOCAXATRGECNKX4YBOMJ7G3GMDC6C2DFVJ6VLPFO35FHGBBULJ', name: 'earnusdc-usdc', source: TEMPLAR_REGISTRY,
      factory: 'CAIOHJQWDXT7X4TSM7I4A2S6UO34PXFUDCOZRIKWHQYKOGNVCKC3343L', version: TEMPLAR_VERSION },
    { id: 'CDOU4OEOBWACSNAH7T72IAR4JXJDNS4ZFVHT7TWILVKVBOR3DZT3VSK2', name: 'xlm-usdc-v2', source: TEMPLAR_REGISTRY,
      factory: 'CAKPC2RTFK44UMSFUPD2HOW55T36T3W2G6P5CFVSDGXH3RE7YOUMC3FI', version: TEMPLAR_VERSION },
    { id: 'CBH2ITLUBJ7H5A4ZZOWCUJ6LSXSDVN3LAMKVJ3JWIQ6TT5YCYVNA2LDH', name: 'dejaaa-usdc-v2', source: TEMPLAR_REGISTRY,
      factory: 'CDBYNJPEBONEV5XMGPD3UCY7HYIFIA5LPCYPJW4IOJIM77HC4BSFRDZD', version: TEMPLAR_VERSION },
    { id: 'CAVE7QQLFHUQ77J424SKM4DMFBAA3SQ3YP33YOO5KECYZCVXEGZF6MFP', name: 'savusd-usdc', source: TEMPLAR_REGISTRY,
      factory: 'CDR72AUGU7OWRD6I75KQA472YWACDHSQKLZ3Z3IR47XB6VZM7FZVV47H', version: TEMPLAR_VERSION },
  ],
};

// Templar's pool oracle adapter (wasm c5e1f210…, Precept v0.1.1; immutable per its source). Instance
// key CONFIG = { parent_oracle, base, decimals, resolution }; the parent "proxy runtime" answers
// get_proxy(asset) = { sources: [{ oracle, asset }], min_sources, max_age_secs } (chain, 2026-12-18).
export const TEMPLAR_ADAPTER_WASM = 'c5e1f21099f532b84d02571e24d196fbdb76e77286e973239dc47ed926f368c2';

// ---------------------------------------------------------------- fair price (Q10)
// RedStone SEP-40 contract on mainnet. Source: github.com/redstone-finance/redstone-oracles-monorepo
// packages/stellar-connector/deployments/stellarMultiFeed/redstone_sep_40-id.mainnet; also listed at
// developers.stellar.org/docs/data/oracles/oracle-providers. Chain (2026-12-18, ledger ~66,057,897):
// decimals 8, resolution 43200 s, base ["Other","USD"]; same calls as Reflector (lastprice(["Stellar", SAC])).
// lastprice returns None for data older than 30 h (redstone-sep-40/src/lib.rs). Upgradable, and its build
// is NOT source-verified (stellar-experimental/contract-verifications: "wasm meta missing source_rev").
// Prices off-chain: SDEX trades do not move it. Read decimals() on every scan.
export const REDSTONE_SEP40 = 'CBMGLKUQZVSAIL5CPDDAWSUY7MAKXISHMOZEVLMBUWBMFGHRJSR4WYRF';

// Assets whose RedStone price comes only from the issuer's own price API (RedStone data-service manifest,
// public dev copy: packages/node-remote-config/dev/manifests/data-services/primary.json —
// USTRY ["etherfuse-ustry-api"], CETES ["etherfuse-cetes-api"]). Independent of SDEX, not of the issuer.
export const ISSUER_SOURCED_ON_REDSTONE = new Map([
  ['CBLV4ATSIWU67CFSQU2NVRKINQIKUZ2ODSZBUJTJ43VJVRSBTZYOPNUR', 'Etherfuse'],   // USTRY
  ['CAL6ER2TI6CTRAY6BFXWNWA7WTYXUXTQCHUBCIBU5O6KM3HJFG6Z6VXV', 'Etherfuse'],   // CETES
]);

// Oracles that price from off-chain markets: SDEX order books do not move them.
// Pyth Lazer source and Chainlink adapter: listed as Templar runtime sources (chain, 2026-12-18).
export const KNOWN_OFFCHAIN_ORACLES = new Set([
  REDSTONE_SEP40,
  REFLECTOR_EXTERNAL,
  'CDXOHZDLLF6AMQ5NLZQOWRSBQIJBFPC4KWQ6SOLKQSQOP2EYDQC4E5IB',   // Pyth Lazer source (Templar runtime)
  'CDMDXJAYS5IJ3AZ7DOBWQBRUQAYB4UFCFWCMMUZRJLRMX4O5RS4ABRL5',   // Chainlink adapter (Templar uspc-usdc)
]);

// ---------------------------------------------------------------- Reflector builds (Q6)
// Does a 300 s round with no price for an asset repeat the last price? Keyed by Reflector's wasm hash.
// '25fc3060…' = reflector-network/reflector-contract v7.1.0 (pulse), tag
// v7.1.0_reflector-pulse-contract_cli28.1.0: the release asset's sha256 equals the on-chain hash.
// oracle/src/prices.rs:50-52 returns None for a round without the asset; both deployed wrappers then
// compare with the previous AVAILABLE round. Chain: 289 rounds Dec 17-18 with no repeat. (On Feb 22 the
// off-chain node still filled gaps with the last price; removed in reflector-node 46be219, 2026-02-24.)
// The contract is upgradable: an unknown build keeps the conservative "repeat".
export const VERIFIED_REFLECTOR: Record<string, { source: string; emptyWindowsRepeat: boolean }> = {
  '25fc306065cbb9b05461db78ec259802cb916053ba5b3ab911b0a72dd1a81439': {
    source: 'reflector-network/reflector-contract v7.1.0 (pulse)', emptyWindowsRepeat: false,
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
