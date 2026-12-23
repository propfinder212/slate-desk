type Entry<T> = { value: T; expires: number; updatedAt: string };

const globalCache = globalThis as unknown as {
  slateCache?: Map<string, Entry<unknown>>;
  slateInflight?: Map<string, Promise<unknown>>;
};

const store = (globalCache.slateCache ??= new Map());
const inflight = (globalCache.slateInflight ??= new Map());

export type Cached<T> = { value: T; updatedAt: string; fromCache: boolean };

export async function cached<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<Cached<T>> {
  const now = Date.now();
  const hit = store.get(key) as Entry<T> | undefined;
  if (hit && hit.expires > now) {
    return { value: hit.value, updatedAt: hit.updatedAt, fromCache: true };
  }
  const pending = inflight.get(key) as Promise<Cached<T>> | undefined;
  if (pending) return pending;
  const promise = (async () => {
    const value = await loader();
    const updatedAt = new Date().toISOString();
    store.set(key, { value, expires: Date.now() + ttlMs, updatedAt });
    return { value, updatedAt, fromCache: false };
  })().finally(() => {
    inflight.delete(key);
  });
  inflight.set(key, promise);
  return promise;
}

export async function mapPool<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}
