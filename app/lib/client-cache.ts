type CacheEntry<T> = {
  value?: T;
  expiresAt: number;
  staleUntil: number;
  pending?: Promise<T>;
};

type SwrOptions<T> = {
  ttlMs?: number;
  staleMs?: number;
  onRefresh?: (value: T) => void;
};

const clientCache = new Map<string, CacheEntry<unknown>>();

function startLoad<T>(
  key: string,
  loader: () => Promise<T>,
  ttlMs: number,
  staleMs: number,
  existing?: CacheEntry<T>,
  onRefresh?: (value: T) => void,
) {
  const pending = loader()
    .then((value) => {
      clientCache.set(key, {
        value,
        expiresAt: Date.now() + ttlMs,
        staleUntil: Date.now() + ttlMs + staleMs,
      });
      onRefresh?.(value);
      return value;
    })
    .catch((error) => {
      if (existing?.value !== undefined) {
        clientCache.set(key, {
          ...existing,
          pending: undefined,
          staleUntil: Math.max(existing.staleUntil, Date.now() + 5_000),
        });
      } else {
        clientCache.delete(key);
      }
      throw error;
    });

  clientCache.set(key, {
    value: existing?.value,
    expiresAt: existing?.expiresAt ?? 0,
    staleUntil: existing?.staleUntil ?? 0,
    pending,
  });
  return pending;
}

export async function getOrLoadClientCache<T>(
  key: string,
  loader: () => Promise<T>,
  ttlMs = 45_000,
): Promise<T> {
  const now = Date.now();
  const existing = clientCache.get(key) as CacheEntry<T> | undefined;
  if (existing?.value !== undefined && existing.expiresAt > now) {
    return existing.value;
  }
  if (existing?.pending) return existing.pending;
  return startLoad(key, loader, ttlMs, 0, existing);
}

export async function getStaleWhileRevalidateClientCache<T>(
  key: string,
  loader: () => Promise<T>,
  options: SwrOptions<T> = {},
): Promise<T> {
  const ttlMs = options.ttlMs ?? 45_000;
  const staleMs = options.staleMs ?? 5 * 60_000;
  const now = Date.now();
  const existing = clientCache.get(key) as CacheEntry<T> | undefined;

  if (existing?.value !== undefined && existing.expiresAt > now) {
    return existing.value;
  }

  if (existing?.value !== undefined && existing.staleUntil > now) {
    if (!existing.pending) {
      void startLoad(
        key,
        loader,
        ttlMs,
        staleMs,
        existing,
        options.onRefresh,
      ).catch(() => {
        // Stale data remains usable when a background refresh fails.
      });
    }
    return existing.value;
  }

  if (existing?.pending) return existing.pending;
  return startLoad(key, loader, ttlMs, staleMs, existing, options.onRefresh);
}

export function setClientCache<T>(
  key: string,
  value: T,
  ttlMs = 45_000,
  staleMs = 5 * 60_000,
) {
  clientCache.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
    staleUntil: Date.now() + ttlMs + staleMs,
  });
}

export function invalidateClientCache(key: string) {
  clientCache.delete(key);
}

export function clearExpiredClientCache() {
  const now = Date.now();
  for (const [key, entry] of clientCache) {
    if (!entry.pending && entry.staleUntil <= now) clientCache.delete(key);
  }
}
