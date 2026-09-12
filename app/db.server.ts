import { PrismaClient } from "@prisma/client";
import { normalizeRuntimeDatabaseUrl } from "./lib/database-url";

declare global {
  // eslint-disable-next-line no-var
  var prismaGlobal: PrismaClient | undefined;
}

function runtimeDatabaseUrl() {
  return normalizeRuntimeDatabaseUrl(process.env.DATABASE_URL, {
    production: process.env.NODE_ENV === "production",
  });
}

function createPrismaClient() {
  const datasourceUrl = runtimeDatabaseUrl();
  return datasourceUrl
    ? new PrismaClient({ datasourceUrl })
    : new PrismaClient();
}

if (process.env.NODE_ENV !== "production" && !global.prismaGlobal) {
  global.prismaGlobal = createPrismaClient();
}

const prisma = global.prismaGlobal ?? createPrismaClient();

export default prisma;
