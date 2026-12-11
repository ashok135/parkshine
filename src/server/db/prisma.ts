import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { PrismaClient } from "@/generated/prisma/client";

export * from "@/generated/prisma/client";

const globalForPrisma = globalThis as typeof globalThis & {
  __parkshinePool?: Pool;
  __parkshinePrisma?: PrismaClient;
};

function getPoolMax(): number {
  const raw = process.env.DB_POOL_MAX?.trim();
  if (raw) {
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return process.env.VERCEL || process.env.NODE_ENV === "production" ? 2 : 5;
}

function createPool(connectionString: string): Pool {
  if (globalForPrisma.__parkshinePool) {
    return globalForPrisma.__parkshinePool;
  }

  const pool = new Pool({
    connectionString,
    max: getPoolMax(),
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 10_000,
    allowExitOnIdle: true,
  });

  pool.on("error", (err) => {
    console.error("[ParkShine:PgPool] Idle client error:", err);
  });

  globalForPrisma.__parkshinePool = pool;
  return pool;
}

function createPrismaClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL environment variable is not set");
  }

  const pool = createPool(connectionString);
  const adapter = new PrismaPg(pool);
  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

function getPrismaClient(): PrismaClient {
  if (globalForPrisma.__parkshinePrisma) {
    return globalForPrisma.__parkshinePrisma;
  }
  const client = createPrismaClient();
  globalForPrisma.__parkshinePrisma = client;
  return client;
}

// Lazy proxy prevents build-time crashes during Next.js page-data collection
// when DATABASE_URL is only injected at runtime.
export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop, receiver) {
    const client = getPrismaClient();
    const value = Reflect.get(client, prop, receiver);
    return typeof value === "function" ? value.bind(client) : value;
  },
});
