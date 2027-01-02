import Database from "better-sqlite3";
import { existsSync } from "node:fs";
import { Pool, neonConfig } from "@neondatabase/serverless";
import WebSocket from "ws";
import { migrateSnapshot } from "./migrate-snapshot.mjs";

for (const path of [".env.local", ".env"]) if (existsSync(path)) process.loadEnvFile(path);
const connectionString = process.env.NEON_MIGRATION_URL || process.env.DATABASE_URL;
if (!connectionString) throw new Error("Set NEON_MIGRATION_URL in .env.local before importing.");
const sqlite = new Database(process.env.DATABASE_PATH || "data/getresume.db", { readonly: true, fileMustExist: true });
neonConfig.webSocketConstructor = WebSocket;
const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 15000 });
try {
  const client = await pool.connect();
  try {
    const result = await migrateSnapshot(sqlite, client);
    console.log("Verified and committed %d rows across %d tables.", result.rows, result.tables);
  } finally {
    client.release();
  }
} catch (error) {
  console.error("Migration not confirmed. Check the destination before switching.", error.code || "Connection or verification failed.");
  process.exitCode = 1;
} finally {
  sqlite.close();
  await pool.end();
}
