import { neon } from "@neondatabase/serverless";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

for (const path of [".env.local", ".env"]) if (existsSync(path)) process.loadEnvFile(path);
const databaseUrl = process.env.NEON_MIGRATION_URL || process.env.DATABASE_URL;
const schemaPath = resolve("infra/postgres/schema.sql");

if (!databaseUrl) {
  console.error("DATABASE_URL is required. Add your Neon pooled connection string to the environment before running this migration.");
  process.exit(1);
}
if (!existsSync(schemaPath)) {
  console.error("Postgres schema file not found: " + schemaPath);
  process.exit(1);
}

const statements = readFileSync(schemaPath, "utf8")
  .replace(/^\s*--.*$/gm, "")
  .split(";")
  .map((statement) => statement.trim())
  .filter(Boolean);

const sql = neon(databaseUrl);
for (const statement of statements) await sql.query(statement);

console.log("Applied " + statements.length + " idempotent schema statements to Postgres.");
