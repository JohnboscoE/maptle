import { test } from 'node:test';
import assert from 'node:assert/strict';
import { xdr, nativeToScVal, scValToNative } from '@stellar/stellar-sdk';
import { recordingChain, replayChain, recordingHorizon, replayHorizon, emptyRecording, type Chain } from '../src/source.ts';

const C = 'CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS';

// A stand-in chain that answers from memory. Only used to feed the recorder.
const fake: Chain = {
  async call(contract, fn, args = []) {
    if (fn === 'boom') throw new Error('HostError: Error(WasmVm, MissingValue)');
    return { ledger: 7, retval: nativeToScVal(`${contract.slice(0, 4)}.${fn}.${args.length}`) };
  },
  async instance() { return { ledger: 8, entryXdr: 'AAAA' }; },
  async persistent(_c, key) { return scValToNative(key) === 'RZ' ? { ledger: 9, val: nativeToScVal(['P1'], { type: 'symbol' }) } : null; },
};

test('a recorded chain replays the same values, keyed by contract, function and args', async () => {
  const rec = emptyRecording('test');
  const live = recordingChain(fake, rec);
  const a = await live.call(C, 'get_reserve', [nativeToScVal(1)]);
  const b = await live.call(C, 'get_reserve', [nativeToScVal(2)]);

  const replay = replayChain(JSON.parse(JSON.stringify(rec)));
  assert.equal((await replay.call(C, 'get_reserve', [nativeToScVal(1)])).retval.toXDR('base64'), a.retval.toXDR('base64'));
  assert.equal((await replay.call(C, 'get_reserve', [nativeToScVal(2)])).retval.toXDR('base64'), b.retval.toXDR('base64'));
  assert.equal((await replay.call(C, 'get_reserve', [nativeToScVal(1)])).ledger, 7);
});

test('a recorded simulation error replays as the same error', async () => {
  const rec = emptyRecording('test');
  await assert.rejects(recordingChain(fake, rec).call(C, 'boom'), /MissingValue/);
  await assert.rejects(replayChain(rec).call(C, 'boom'), /MissingValue/);
});

test('replay refuses calls that were never recorded', async () => {
  await assert.rejects(replayChain(emptyRecording('test')).call(C, 'get_config'), /not in recording/);
});

test('persistent entries replay, including recorded misses', async () => {
  const rec = emptyRecording('test');
  const live = recordingChain(fake, rec);
  const sym = (s: string) => xdr.ScVal.scvSymbol(s);
  await live.persistent(C, sym('RZ'));
  await live.persistent(C, sym('Nope'));
  const replay = replayChain(rec);
  assert.equal((await replay.persistent(C, sym('RZ')))?.ledger, 9);
  assert.equal(await replay.persistent(C, sym('Nope')), null);
});

test('horizon responses replay by path', async () => {
  const rec = emptyRecording('test');
  const live = recordingHorizon({ base: 'https://h', async get(path) { return { url: 'https://h' + path, body: { path } }; } }, rec);
  await live.get('/order_book?x=1');
  const r = await replayHorizon(rec).get('/order_book?x=1');
  assert.deepEqual(r.body, { path: '/order_book?x=1' });
  assert.equal(r.url, 'https://h/order_book?x=1');
});
