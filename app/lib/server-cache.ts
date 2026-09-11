type ServerEntry<T> = {
  value?: T;
  expiresAt: number;
  pending?: Promise<T>;
};

type CacheStatus = "hit" | "miss" | "deduped";

type CacheResult<T> = {
  value: T;
  status: CacheStatus;
};

declare global {
  // eslint-disable-next-line no-var
  var configure3dServerCache: Map<string, ServerEntry<unknown>> | undefined;
}

const serverCache =
  globalThis.configure3dServerCache ?? new Map<string, ServerEntry<unknown>>();

if (!globalThis.configure3dServerCache) {
  globalThis.configure3dServerCache = serverCache;
}

function pruneServerCache() {
  const now = Date.now();
  for (const [key, entry] of serverCache) {
    if (!entry.pending && entry.expiresAt <= now) serverCache.delete(key);
  }
  if (serverCache.size <= 250) return;
  const overflow = serverCache.size - 250;
  let removed = 0;
  for (const key of serverCache.keys()) {
    serverCache.delete(key);
    removed += 1;
    if (removed >= overflow) break;
  }
}

export async function getOrLoadServerCache<T>(
  key: string,
  loader: () => Promise<T>,
  ttlMs = 10_000,
): Promise<CacheResult<T>> {
  pruneServerCache();
  const now = Date.now();
  const existing = serverCache.get(key) as ServerEntry<T> | undefined;
  if (existing?.value !== undefined && existing.expiresAt > now) {
    return { value: existing.value, status: "hit" };
  }
  if (existing?.pending) {
    return { value: await existing.pending, status: "deduped" };
  }

  const pending = loader()
    .then((value) => {
      serverCache.set(key, { value, expiresAt: Date.now() + ttlMs });
      return value;
    })
    .catch((error) => {
      serverCache.delete(key);
      throw error;
    });
  serverCache.set(key, {
    value: existing?.value,
    expiresAt: existing?.expiresAt ?? 0,
    pending,
  });
  return { value: await pending, status: "miss" };
}

export function invalidateServerCache(key: string) {
  serverCache.delete(key);
}

export function invalidateServerCachePrefix(prefix: string) {
  for (const key of serverCache.keys()) {
    if (key.startsWith(prefix)) serverCache.delete(key);
  }
}
