// Time limits for reads and code loads that may never end. Nothing heavy is imported here, so any module may use it.

/** Loading code may never end (a stalled chunk request), so the wait for it is limited. */
export const LOAD_LIMIT_MS = 15_000;

/**
 * Waits for `read`, for at most `ms`. A read that ends later is ignored: the race has already settled, and a late
 * failure of `read` is handled by the race, so it cannot become an unhandled rejection.
 */
export function withLimit<T>(read: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error("This took too long.")), ms);
  });
  return Promise.race([read, limit]).finally(() => clearTimeout(timer));
}

/**
 * Loads code, for at most `LOAD_LIMIT_MS`; every call calls `load` again. A request for a chunk that is still pending is
 * not repeated: the bundler's runtime keeps one load per chunk until it ends or fails, so a second attempt during a stall
 * waits for the same request and ends by its own limit as well. It loads afresh once that request has failed (the runtime
 * itself retries a failed request once); a request that stays pending may need a reload of the page. The caller must
 * treat a timeout as "nothing happened": a late result is ignored, and it never starts anything by itself.
 */
export const loadWithLimit = <T>(load: () => Promise<T>): Promise<T> => withLimit(load(), LOAD_LIMIT_MS);
