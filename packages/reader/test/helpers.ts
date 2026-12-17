// Test-only: an in-memory Chain answering from a table of native values.
// Key: "CONTRACT.fn" or "CONTRACT.fn(arg1,arg2)" with args as scValToNative strings.
import { nativeToScVal, scValToNative, type xdr } from '@stellar/stellar-sdk';
import type { Chain } from '../src/source.ts';

export function tableChain(table: Record<string, unknown>, persistent: Record<string, unknown> = {}, ledger = 100): Chain {
  const argStr = (args: xdr.ScVal[]) => args.length ? `(${args.map(a => String(scValToNative(a))).join(',')})` : '';
  return {
    async call(contract, fn, args = []) {
      const k = `${contract}.${fn}${argStr(args)}`;
      if (!(k in table)) throw new Error(`HostError: Error(WasmVm, MissingValue) [no fake for ${k}]`);
      const v = table[k];
      if (v instanceof Error) throw v;
      return { ledger, retval: nativeToScVal(v) };
    },
    async instance(contract) { throw new Error(`no fake instance for ${contract}`); },
    async persistent(contract, key) {
      const k = `${contract}/${scValToNative(key)}`;
      return k in persistent ? { ledger, val: nativeToScVal(persistent[k], { type: 'symbol' }) } : null;
    },
  };
}
