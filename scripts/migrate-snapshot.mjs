import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

const schema = readFileSync(new URL("../infra/postgres/schema.sql", import.meta.url), "utf8")
  .replace(/^\s*--.*$/gm, "").split(";").map(s => s.trim()).filter(Boolean);
const tables = schema.map(s => /^CREATE TABLE IF NOT EXISTS (\w+)/i.exec(s)?.[1]).filter(Boolean);
const quote = name => '"' + name.replaceAll('"', '""') + '"';

// The caller supplies a dedicated PostgreSQL session. Never report row values.
export async function migrateSnapshot(sqlite, client) {
  sqlite.exec("BEGIN");
  try {
    const names = sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
    if (!isDeepStrictEqual(names.map(t => t.name).sort(), [...tables].sort())) {
      throw new Error("Source and destination table lists differ");
    }
    if (sqlite.pragma("integrity_check", { simple: true }) !== "ok" || sqlite.pragma("foreign_key_check").length) {
      throw new Error("Source integrity check failed");
    }
    await client.query("BEGIN");
    let count = 0;
    try {
      for (const statement of schema) await client.query(statement);
      await client.query("LOCK TABLE " + tables.map(quote).join(", ") + " IN SHARE ROW EXCLUSIVE MODE");
      for (const table of tables) {
        const fields = sqlite.pragma("table_info(" + table + ")").map(c => c.name);
        const columns = fields.map(quote).join(", ");
        const select = "SELECT " + columns + " FROM " + quote(table);
        const rows = sqlite.prepare(select).all();
        // Each table is one statement so self-references can resolve in any order.
        if (rows.length) {
          const payload = JSON.stringify(rows);
          await client.query("INSERT INTO " + quote(table) + " (" + columns + ") SELECT " + columns +
            " FROM json_populate_recordset(NULL::" + quote(table) + ", $1::json) ON CONFLICT DO NOTHING", [payload]);
        }
        const target = (await client.query(select)).rows;
        const canonical = list => list.map(row => JSON.stringify(fields.map(f => row[f]))).sort();
        if (!isDeepStrictEqual(canonical(rows), canonical(target))) {
          throw new Error("Data mismatch in " + table + ". Use an empty destination.");
        }
        count += rows.length;
      }
      await client.query("COMMIT");
      return { tables: tables.length, rows: count };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    }
  } finally {
    sqlite.exec("ROLLBACK");
  }
}
