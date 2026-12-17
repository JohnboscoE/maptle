import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSacName, assetParams, orderBookPath, type ClassicAsset } from '../src/asset.ts';

const USDC_ISSUER = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';
const RWA_ISSUER = 'GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC';

test('SAC name "CODE:ISSUER" parses to a classic asset', () => {
  assert.deepEqual(parseSacName(`USDC:${USDC_ISSUER}`), { code: 'USDC', issuer: USDC_ISSUER });
});

test('SAC name "native" is XLM', () => {
  assert.deepEqual(parseSacName('native'), { code: 'XLM', issuer: null });
});

test('a non-SAC token name is rejected rather than guessed', () => {
  assert.throws(() => parseSacName('Blend Token'), /not a Stellar Asset Contract name/);
});

test('Horizon params pick alphanum4 or alphanum12 from the code length', () => {
  assert.equal(assetParams('selling', { code: 'USDC', issuer: USDC_ISSUER }),
    `selling_asset_type=credit_alphanum4&selling_asset_code=USDC&selling_asset_issuer=${USDC_ISSUER}`);
  assert.equal(assetParams('buying', { code: 'USTRY', issuer: RWA_ISSUER }),
    `buying_asset_type=credit_alphanum12&buying_asset_code=USTRY&buying_asset_issuer=${RWA_ISSUER}`);
  assert.equal(assetParams('base', { code: 'XLM', issuer: null }), 'base_asset_type=native');
});

test('order book path sells the collateral for the quote asset, 200 levels', () => {
  const ustry: ClassicAsset = { code: 'USTRY', issuer: RWA_ISSUER };
  const usdc: ClassicAsset = { code: 'USDC', issuer: USDC_ISSUER };
  assert.equal(orderBookPath(ustry, usdc),
    `/order_book?${assetParams('selling', ustry)}&${assetParams('buying', usdc)}&limit=200`);
});
