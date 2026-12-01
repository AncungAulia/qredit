/** A call did not settle within its time limit. */
export class TimedOut extends Error {
  constructor() {
    super("timed out");
  }
}

/**
 * Rejects with `TimedOut` after `ms`, even if `work` never settles (a fetch can ignore its abort signal). A result or
 * error that comes later is ignored; `Promise.race` has handled it, so it is never an unhandled rejection.
 */
export function withTimeout<T>(work: () => Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimedOut()), ms);
  });
  return Promise.race([(async () => work())(), limit]).finally(() => clearTimeout(timer));
}

export type RetryOptions = {
  /** Attempts in total, the first one included. */
  attempts: number;
  /** Time limit of each attempt. */
  attemptMs: number;
  /** Wait between two attempts. */
  waitMs: number;
  /** Errors that another attempt cannot change return false; by default every error is tried again. */
  retryable?: (e: unknown) => boolean;
  /** Once aborted, no further attempt starts. */
  signal?: AbortSignal;
};

/** Runs `work` until it succeeds, its attempts are used up or an error is final; the last error is thrown. */
export async function withRetries<T>(work: () => Promise<T>, o: RetryOptions): Promise<T> {
  for (let n = 1; ; n++) {
    if (o.signal?.aborted) throw new TimedOut();
    try {
      return await withTimeout(work, o.attemptMs);
    } catch (e) {
      if (n >= o.attempts || o.retryable?.(e) === false) throw e;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, o.waitMs));
  }
}
