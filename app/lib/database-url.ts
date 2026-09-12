export type RuntimeDatabaseUrlOptions = {
  production: boolean;
};

export function normalizeRuntimeDatabaseUrl(
  configured: string | undefined,
  options: RuntimeDatabaseUrlOptions,
) {
  if (!configured || !options.production) return configured;

  try {
    const url = new URL(configured);
    const prismaPostgres =
      url.hostname === "db.prisma.io" || url.hostname === "pooled.db.prisma.io";
    if (!prismaPostgres) return configured;

    if (url.hostname === "db.prisma.io") {
      url.hostname = "pooled.db.prisma.io";
    }

    // Keep each serverless instance small. Prisma Postgres already provides the
    // external PgBouncer layer. On Vercel, keep the in-process Prisma pool at
    // two connections per function instance so auth and one application query can progress
    // concurrently without recreating the fleet-wide spikes caused by larger pools.
    if (!url.searchParams.has("connection_limit")) {
      url.searchParams.set("connection_limit", "2");
    }
    if (!url.searchParams.has("pool_timeout")) {
      url.searchParams.set("pool_timeout", "8");
    }
    if (!url.searchParams.has("connect_timeout")) {
      url.searchParams.set("connect_timeout", "5");
    }
    if (!url.searchParams.has("max_idle_connection_lifetime")) {
      url.searchParams.set("max_idle_connection_lifetime", "30");
    }
    return url.toString();
  } catch {
    // Prisma will surface the actionable configuration error for malformed URLs.
    return configured;
  }
}
