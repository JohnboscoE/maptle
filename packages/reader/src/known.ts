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
export const REFLECTOR_STELLAR = 'CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M';

// Chain: SAC name() of a reserve in YieldBloxV2.
export const USDC: ClassicAsset = { code: 'USDC', issuer: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN' };
export const USTRY: ClassicAsset = { code: 'USTRY', issuer: 'GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC' };

// Horizon: the February 22 attack trade (MAPTLE.md §8). Operation 263454423513071617.
export const ATTACK_TRADE_CURSOR = '263454423513071616-0';
