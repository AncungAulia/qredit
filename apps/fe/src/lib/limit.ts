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

/** Loads code, for at most `LOAD_LIMIT_MS`. Every call loads again, so a later attempt is not tied to a stalled one. */
export const loadWithLimit = <T>(load: () => Promise<T>): Promise<T> => withLimit(load(), LOAD_LIMIT_MS);
