// Public Stellar RPC and Horizon drop connections intermittently ("fetch failed",
// seen repeatedly on 2026-12-17). Every network call goes through this.

export interface RetryOptions {
  attempts?: number;                       // total tries, including the first
  delayMs?: number;                        // wait before retry i is delayMs × i
  sleep?: (ms: number) => Promise<void>;
}

const realSleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

export async function retry<T>(fn: () => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const { attempts = 5, delayMs = 1500, sleep = realSleep } = opts;
  let lastError: unknown;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      lastError = e;
      if (i < attempts) await sleep(delayMs * i);
    }
  }
  throw lastError;
}
