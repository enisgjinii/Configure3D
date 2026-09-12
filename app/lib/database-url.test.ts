import { describe, expect, test } from "vitest";
import { normalizeRuntimeDatabaseUrl } from "./database-url";

describe("normalizeRuntimeDatabaseUrl", () => {
  test("leaves development URLs unchanged", () => {
    const input =
      "postgresql://user:pass@db.prisma.io:5432/postgres?sslmode=require";
    expect(normalizeRuntimeDatabaseUrl(input, { production: false })).toBe(
      input,
    );
  });

  test("uses the Prisma Postgres pooled host with serverless-safe pool settings", () => {
    const input =
      "postgresql://user:pass@db.prisma.io:5432/postgres?sslmode=require";
    const result = normalizeRuntimeDatabaseUrl(input, { production: true });
    const url = new URL(result!);
    expect(url.hostname).toBe("pooled.db.prisma.io");
    expect(url.searchParams.get("connection_limit")).toBe("3");
    expect(url.searchParams.get("pool_timeout")).toBe("20");
    expect(url.searchParams.get("connect_timeout")).toBe("10");
    expect(url.searchParams.get("max_idle_connection_lifetime")).toBe("30");
    expect(url.searchParams.get("sslmode")).toBe("require");
  });

  test("preserves explicitly tuned pool settings", () => {
    const input =
      "postgresql://user:pass@pooled.db.prisma.io:5432/postgres?connection_limit=2&pool_timeout=15&connect_timeout=8&max_idle_connection_lifetime=20";
    const result = normalizeRuntimeDatabaseUrl(input, { production: true });
    const url = new URL(result!);
    expect(url.searchParams.get("connection_limit")).toBe("2");
    expect(url.searchParams.get("pool_timeout")).toBe("15");
    expect(url.searchParams.get("connect_timeout")).toBe("8");
    expect(url.searchParams.get("max_idle_connection_lifetime")).toBe("20");
  });

  test("does not rewrite non-Prisma Postgres hosts", () => {
    const input = "postgresql://user:pass@example.com:5432/app";
    expect(normalizeRuntimeDatabaseUrl(input, { production: true })).toBe(
      input,
    );
  });
});
