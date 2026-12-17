import { test } from 'node:test';
import assert from 'node:assert/strict';
import { retry } from '../src/retry.ts';

const noSleep = async () => {};

test('retry returns the first success after transient failures', async () => {
  let calls = 0;
  const value = await retry(async () => {
    calls++;
    if (calls < 3) throw new Error('fetch failed');
    return 'ok';
  }, { attempts: 5, sleep: noSleep });
  assert.equal(value, 'ok');
  assert.equal(calls, 3);
});

test('retry rethrows the last error once attempts run out', async () => {
  let calls = 0;
  await assert.rejects(
    retry(async () => { calls++; throw new Error(`fail ${calls}`); }, { attempts: 3, sleep: noSleep }),
    /fail 3/,
  );
  assert.equal(calls, 3);
});

test('retry backs off linearly between attempts', async () => {
  const waits: number[] = [];
  await assert.rejects(retry(async () => { throw new Error('x'); },
    { attempts: 3, delayMs: 100, sleep: async (ms) => { waits.push(ms); } }));
  assert.deepEqual(waits, [100, 200]);
});
