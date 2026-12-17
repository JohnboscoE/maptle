// The reader's only I/O boundary. Everything above this file is pure decoding.
//
// Chain and HorizonApi have a live implementation (mainnet) and a replay
// implementation (a recorded fixture). Recordings store raw XDR (base64) and raw
// Horizon JSON, so tests decode exactly what the chain returned.

import {
  rpc, xdr, Contract, TransactionBuilder, Account, Keypair, Networks, BASE_FEE,
} from '@stellar/stellar-sdk';
import { retry } from './retry.ts';

export interface CallResult { ledger: number; retval: xdr.ScVal }
export interface InstanceResult { ledger: number; entryXdr: string }   // LedgerEntryData, base64
export interface PersistentResult { ledger: number; val: xdr.ScVal }

export interface Chain {
  /** Read-only contract call by simulation. Throws on a simulation error. */
  call(contract: string, fn: string, args?: xdr.ScVal[]): Promise<CallResult>;
  /** The contract's instance ledger entry. */
  instance(contract: string): Promise<InstanceResult>;
  /** A persistent contract-data entry, or null if it does not exist. */
  persistent(contract: string, key: xdr.ScVal): Promise<PersistentResult | null>;
}

export interface HorizonApi {
  base: string;
  get(path: string): Promise<{ url: string; body: any }>;
}

// ---------------------------------------------------------------- live

export const DEFAULT_RPC = 'https://mainnet.sorobanrpc.com';
export const DEFAULT_HORIZON = 'https://horizon.stellar.org';

export function liveChain(rpcUrl = DEFAULT_RPC): Chain {
  const server = new rpc.Server(rpcUrl);
  // Simulation does not check the source account; a random unfunded key works
  // (verified on mainnet 2026-12-17). Nothing is ever signed or submitted.
  const source = Keypair.random().publicKey();
  return {
    async call(contract, fn, args = []) {
      const tx = new TransactionBuilder(new Account(source, '0'), { fee: BASE_FEE, networkPassphrase: Networks.PUBLIC })
        .addOperation(new Contract(contract).call(fn, ...args)).setTimeout(30).build();
      const sim = await retry(() => server.simulateTransaction(tx));
      if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(String((sim as any).error ?? 'simulation failed'));
      return { ledger: sim.latestLedger, retval: sim.result!.retval };
    },
    async instance(contract) {
      const r = await retry(() => server.getLedgerEntries(new Contract(contract).getFootprint()));
      if (!r.entries.length) throw new Error(`no instance entry for ${contract}`);
      return { ledger: r.latestLedger, entryXdr: (r.entries[0].val as any).toXDR('base64') };
    },
    async persistent(contract, key) {
      try {
        const e = await retry(() => server.getContractData(contract, key, rpc.Durability.Persistent), { attempts: 3 });
        return { ledger: e.lastModifiedLedgerSeq ?? 0, val: (e.val as any).contractData.val };
      } catch (err) {
        if (/not found/i.test(String((err as Error).message))) return null;
        throw err;
      }
    },
  };
}

export function liveHorizon(base = DEFAULT_HORIZON): HorizonApi {
  return {
    base,
    async get(path) {
      const url = base + path;
      const body = await retry(async () => {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Horizon ${res.status} for ${url}`);
        return res.json();
      });
      return { url, body };
    },
  };
}

// ---------------------------------------------------------------- recording

export interface Recording {
  label: string;
  recordedAt: string;
  rpc?: string;
  horizon?: string;
  calls: Record<string, { ledger: number; retval?: string; error?: string }>;
  instances: Record<string, InstanceResult>;
  persistent: Record<string, { ledger: number; val: string } | null>;
  horizonGets: Record<string, { url: string; body: any }>;
}

export const emptyRecording = (label: string): Recording =>
  ({ label, recordedAt: new Date().toISOString(), calls: {}, instances: {}, persistent: {}, horizonGets: {} });

const callKey = (contract: string, fn: string, args: xdr.ScVal[]) =>
  `${contract}.${fn}(${args.map(a => a.toXDR('base64')).join(',')})`;
const dataKey = (contract: string, key: xdr.ScVal) => `${contract}/${key.toXDR('base64')}`;

export function recordingChain(inner: Chain, rec: Recording): Chain {
  return {
    async call(contract, fn, args = []) {
      const k = callKey(contract, fn, args);
      try {
        const r = await inner.call(contract, fn, args);
        rec.calls[k] = { ledger: r.ledger, retval: r.retval.toXDR('base64') };
        return r;
      } catch (e) {
        rec.calls[k] = { ledger: 0, error: (e as Error).message };
        throw e;
      }
    },
    async instance(contract) {
      const r = await inner.instance(contract);
      rec.instances[contract] = r;
      return r;
    },
    async persistent(contract, key) {
      const r = await inner.persistent(contract, key);
      rec.persistent[dataKey(contract, key)] = r && { ledger: r.ledger, val: r.val.toXDR('base64') };
      return r;
    },
  };
}

export function replayChain(rec: Recording): Chain {
  const missing = (what: string) => new Error(`${what} not in recording "${rec.label}" — re-run the recorder`);
  return {
    async call(contract, fn, args = []) {
      const r = rec.calls[callKey(contract, fn, args)];
      if (!r) throw missing(`${contract}.${fn}`);
      if (r.error !== undefined) throw new Error(r.error);
      return { ledger: r.ledger, retval: xdr.ScVal.fromXDR(r.retval!, 'base64') };
    },
    async instance(contract) {
      const r = rec.instances[contract];
      if (!r) throw missing(`instance of ${contract}`);
      return r;
    },
    async persistent(contract, key) {
      const k = dataKey(contract, key);
      if (!(k in rec.persistent)) throw missing(`persistent ${k}`);
      const r = rec.persistent[k];
      return r && { ledger: r.ledger, val: xdr.ScVal.fromXDR(r.val, 'base64') };
    },
  };
}

export function recordingHorizon(inner: HorizonApi, rec: Recording): HorizonApi {
  return {
    base: inner.base,
    async get(path) {
      const r = await inner.get(path);
      rec.horizonGets[path] = r;
      return r;
    },
  };
}

export function replayHorizon(rec: Recording): HorizonApi {
  return {
    base: rec.horizon ?? DEFAULT_HORIZON,
    async get(path) {
      const r = rec.horizonGets[path];
      if (!r) throw new Error(`Horizon ${path} not in recording "${rec.label}" — re-run the recorder`);
      return r;
    },
  };
}
