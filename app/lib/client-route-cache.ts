type ClientRouteEntry<T> = {
  value?: T;
  freshUntil: number;
  staleUntil: number;
  pending?: Promise<T>;
};

type ClientRouteCacheDiagnostics = {
  hits: number;
  staleHits: number;
  misses: number;
  deduped: number;
};

const routeCache = new Map<string, ClientRouteEntry<unknown>>();
const diagnostics: ClientRouteCacheDiagnostics = {
  hits: 0,
  staleHits: 0,
  misses: 0,
  deduped: 0,
};

const MAX_ENTRIES = 60;

function prune() {
  const now = Date.now();
  for (const [key, entry] of routeCache) {
    if (!entry.pending && entry.staleUntil <= now) routeCache.delete(key);
  }
  while (routeCache.size > MAX_ENTRIES) {
    const first = routeCache.keys().next().value;
    if (!first) break;
    routeCache.delete(first);
  }
}

function startRefresh<T>(
  key: string,
  entry: ClientRouteEntry<T>,
  serverLoader: () => Promise<T>,
  freshMs: number,
  staleMs: number,
) {
  if (entry.pending) return entry.pending;
  const pending = serverLoader()
    .then((value) => {
      const now = Date.now();
      routeCache.set(key, {
        value,
        freshUntil: now + freshMs,
        staleUntil: now + staleMs,
      });
      return value;
    })
    .catch((error) => {
      const current = routeCache.get(key) as ClientRouteEntry<T> | undefined;
      if (current) current.pending = undefined;
      throw error;
    });
  entry.pending = pending;
  routeCache.set(key, entry as ClientRouteEntry<unknown>);
  return pending;
}

export async function loadClientRouteData<T>(
  key: string,
  serverLoader: () => Promise<T>,
  freshMs = 20_000,
  staleMs = 120_000,
): Promise<T> {
  prune();
  const now = Date.now();
  const existing = routeCache.get(key) as ClientRouteEntry<T> | undefined;

  if (existing?.value !== undefined && existing.freshUntil > now) {
    diagnostics.hits += 1;
    return existing.value;
  }

  if (existing?.value !== undefined && existing.staleUntil > now) {
    diagnostics.staleHits += 1;
    void startRefresh(key, existing, serverLoader, freshMs, staleMs).catch(
      () => {
        // Stale data remains usable when a background refresh fails.
      },
    );
    return existing.value;
  }

  if (existing?.pending) {
    diagnostics.deduped += 1;
    return existing.pending;
  }

  diagnostics.misses += 1;
  const entry: ClientRouteEntry<T> = {
    freshUntil: 0,
    staleUntil: 0,
  };
  return startRefresh(key, entry, serverLoader, freshMs, staleMs);
}

export function invalidateClientRouteCache(prefix?: string) {
  if (!prefix) {
    routeCache.clear();
    return;
  }
  for (const key of routeCache.keys()) {
    if (key.startsWith(prefix)) routeCache.delete(key);
  }
}

export function getClientRouteCacheDiagnostics() {
  const total =
    diagnostics.hits +
    diagnostics.staleHits +
    diagnostics.misses +
    diagnostics.deduped;
  const servedFromMemory = diagnostics.hits + diagnostics.staleHits;
  return {
    ...diagnostics,
    total,
    entries: routeCache.size,
    memoryHitRate: total ? servedFromMemory / total : 0,
  };
}
