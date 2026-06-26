// import { PrismaClient } from "@prisma/client";

// declare global {
//   var prisma: PrismaClient;
// }

// if (process.env.NODE_ENV !== "production") {
//   if (!global.prisma) {
//     global.prisma = new PrismaClient();
//   }
// }

// const prisma: PrismaClient = global.prisma || new PrismaClient();

// export default prisma;

// For Node.js - make sure to install the 'ws' and 'bufferutil' packages
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from '../drizzle/schema';

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL!,
  max: 8,                          // 20 tasks × 8 = 160 conns (40 conn headroom on 200 pooler ceiling)
  idleTimeoutMillis: 30_000,       // release idle conns after 30s
  connectionTimeoutMillis: 5_000,  // fail fast instead of hanging forever on pool exhaustion
});
export const db = drizzle(pool, { schema });