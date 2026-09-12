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

type ServerCacheDiagnostics = {
  hits: number;
  misses: number;
  deduped: number;
};

declare global {
  // eslint-disable-next-line no-var
  var configure3dServerCache: Map<string, ServerEntry<unknown>> | undefined;
  // eslint-disable-next-line no-var
  var configure3dServerCacheDiagnostics: ServerCacheDiagnostics | undefined;
}

const serverCache =
  globalThis.configure3dServerCache ?? new Map<string, ServerEntry<unknown>>();

if (!globalThis.configure3dServerCache) {
  globalThis.configure3dServerCache = serverCache;
}

const cacheDiagnostics = globalThis.configure3dServerCacheDiagnostics ?? {
  hits: 0,
  misses: 0,
  deduped: 0,
};
if (!globalThis.configure3dServerCacheDiagnostics) {
  globalThis.configure3dServerCacheDiagnostics = cacheDiagnostics;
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
    cacheDiagnostics.hits += 1;
    return { value: existing.value, status: "hit" };
  }
  if (existing?.pending) {
    cacheDiagnostics.deduped += 1;
    return { value: await existing.pending, status: "deduped" };
  }
  cacheDiagnostics.misses += 1;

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

export function getServerCacheDiagnostics() {
  const total =
    cacheDiagnostics.hits + cacheDiagnostics.misses + cacheDiagnostics.deduped;
  return {
    ...cacheDiagnostics,
    total,
    hitRate: total ? cacheDiagnostics.hits / total : 0,
    entries: serverCache.size,
  };
}
