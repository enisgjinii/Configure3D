import { PrismaClient } from "@prisma/client";

declare global {
  // eslint-disable-next-line no-var
  var prismaGlobal: PrismaClient | undefined;
}

function runtimeDatabaseUrl() {
  const configured = process.env.DATABASE_URL;
  if (!configured || process.env.NODE_ENV !== "production") return configured;

  try {
    const url = new URL(configured);
    if (url.hostname === "db.prisma.io") {
      url.hostname = "pooled.db.prisma.io";
      return url.toString();
    }
  } catch {
    // Prisma will surface a useful configuration error for malformed URLs.
  }

  return configured;
}

function createPrismaClient() {
  const datasourceUrl = runtimeDatabaseUrl();
  return datasourceUrl ? new PrismaClient({ datasourceUrl }) : new PrismaClient();
}

if (process.env.NODE_ENV !== "production" && !global.prismaGlobal) {
  global.prismaGlobal = createPrismaClient();
}

const prisma = global.prismaGlobal ?? createPrismaClient();

export default prisma;
