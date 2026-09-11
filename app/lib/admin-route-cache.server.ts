import {
  getOrLoadServerCache,
  invalidateServerCachePrefix,
} from "./server-cache";

export function loadAdminRouteData<T>(
  shop: string,
  key: string,
  loader: () => Promise<T>,
  ttlMs = 15_000,
) {
  return getOrLoadServerCache(`admin:${shop}:${key}`, loader, ttlMs);
}

export function invalidateAdminRouteData(shop: string) {
  invalidateServerCachePrefix(`admin:${shop}:`);
}
