// chooseFairPrice (Q10). All prices and timestamps here are ILLUSTRATIVE, shaped like the
// RedStone / Reflector reads of 2026-12-18 (MAPTLE.md §12 Q10).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseFairPrice, type OraclePrice } from '../src/oracle.ts';

const RS = 'CBMGLKUQZVSAIL5CPDDAWSUY7MAKXISHMOZEVLMBUWBMFGHRJSR4WYRF';
const RF = 'CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M';
const p = (price: number, timestamp: number, oracle: string): OraclePrice => ({ price, timestamp, decimals: 8, ledger: 1, oracle });
const now = 1_000_000;
const base = {
  redstone: p(1.08, now - 3600, RS), usdcUsd: p(0.9998, now - 60, RS),
  fallback: p(1.0816, now - 100, RF), fallbackBase: 'USDC' as const,
  fallbackLabel: 'Reflector CALI2B… (the oracle being assessed)', now, maxAgeSecs: 13 * 3600,
};

test('fresh RedStone price wins, converted from USD into USDC', () => {
  const f = chooseFairPrice(base)!;
  assert.equal(f.source, 'redstone');
  assert.ok(Math.abs(f.price - 1.08 / 0.9998) < 1e-12);
  assert.equal(f.ageSecs, 3600);
  assert.match(f.detail, /RedStone SEP-40 .* 1\.0 h old, converted to USDC/);
});

test('stale RedStone price falls back, and says why', () => {
  const f = chooseFairPrice({ ...base, redstone: p(1.08, now - 14 * 3600, RS) })!;
  assert.equal(f.source, 'fallback');
  assert.equal(f.price, 1.0816);   // Reflector is already in USDC: no conversion
  assert.match(f.detail, /14\.0 h old, over the 13\.0 h limit, so not an independent price/);
});

test('missing RedStone price falls back; a USD fallback is converted', () => {
  const f = chooseFairPrice({ ...base, redstone: null, fallbackBase: 'USD', fallback: p(1.0416, now, 'CBZ6MH') })!;
  assert.equal(f.source, 'fallback');
  assert.ok(Math.abs(f.price - 1.0416 / 0.9998) < 1e-12);
  assert.match(f.detail, /no RedStone price/);
});

test('no price at all: null, so the row is skipped', () => {
  assert.equal(chooseFairPrice({ ...base, redstone: null, fallback: null }), null);
});

test('no RedStone USDC price: USDC is taken as $1, and the line says so', () => {
  const f = chooseFairPrice({ ...base, usdcUsd: null })!;
  assert.equal(f.price, 1.08);
  assert.match(f.detail, /USDC taken as \$1/);
});

test('no chain time: RedStone is used, with its age marked unchecked', () => {
  const f = chooseFairPrice({ ...base, now: null })!;
  assert.equal(f.source, 'redstone');
  assert.equal(f.ageSecs, null);
  assert.match(f.detail, /age not checked/);
});

test('an issuer-sourced feed carries the caveat', () => {
  assert.match(chooseFairPrice({ ...base, issuer: 'Etherfuse' })!.detail, /issuer's \(Etherfuse\) price API: independent of SDEX, not of the issuer/);
});
