// Oracle reads: a Blend oracle wrapper's configuration, and a Reflector (SEP-40) price.

import { xdr, Address, scValToNative } from '@stellar/stellar-sdk';
import type { Chain } from './source.ts';
import { decodeOracleWrapper, type OracleWrapper } from './decode.ts';

export interface OracleWrapperRead extends OracleWrapper { id: string; ledger: number; wasmHash: string | null }

/** Reads the wrapper's instance storage. Throws if the contract is not a Blend oracle wrapper. */
export async function readOracleWrapper(chain: Chain, id: string): Promise<OracleWrapperRead> {
  const { ledger, entryXdr } = await chain.instance(id);
  const inst = (xdr.LedgerEntryData.fromXDR(entryXdr, 'base64') as any).contractData.val.instance;
  const storage: [unknown, unknown][] = (inst.storage ?? []).map((e: any) => [scValToNative(e.key), scValToNative(e.val)]);
  // stellar-sdk v17 decodes XDR to plain objects: ContractExecutableWasm { wasmHash: Hash { value } }.
  const wasm: Uint8Array | undefined = inst.executable?.wasmHash?.value;
  return { ...decodeOracleWrapper(storage), id, ledger, wasmHash: wasm ? Buffer.from(wasm).toString('hex') : null };
}

export interface OraclePrice { price: number; timestamp: number; decimals: number; ledger: number; oracle: string }

/** SEP-40 lastprice for a Stellar asset (by SAC address). Price is in the oracle's base asset. */
export async function reflectorPrice(chain: Chain, oracle: string, sac: string): Promise<OraclePrice> {
  const decimals = Number(scValToNative((await chain.call(oracle, 'decimals')).retval));
  const arg = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Stellar'), new Address(sac).toScVal()]);
  const r = await chain.call(oracle, 'lastprice', [arg]);
  const v = scValToNative(r.retval) as { price: bigint; timestamp: bigint } | undefined;
  if (!v) throw new Error(`oracle ${oracle} has no price for ${sac}`);
  return { price: Number(v.price) / 10 ** decimals, timestamp: Number(v.timestamp), decimals, ledger: r.ledger, oracle };
}
