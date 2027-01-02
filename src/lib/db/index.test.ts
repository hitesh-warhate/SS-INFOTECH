import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";
import Database from "better-sqlite3";

const temporaryPaths: string[] = [];
const previousDatabasePath = process.env.DATABASE_PATH;

async function freshDatabase() {
  const directory = mkdtempSync(join(tmpdir(), "getresume-db-invariants-"));
  temporaryPaths.push(directory);
  process.env.DATABASE_PATH = join(directory, "getresume.db");
  delete (globalThis as { getResumeDatabase?: unknown }).getResumeDatabase;
  vi.resetModules();
  return import("@/lib/db");
}

afterEach(() => {
  const globalDatabase = globalThis as { getResumeDatabase?: { close: () => void } };
  globalDatabase.getResumeDatabase?.close();
  delete globalDatabase.getResumeDatabase;
  for (const path of temporaryPaths.splice(0)) rmSync(path, { recursive: true, force: true, maxRetries: 3 });
  if (previousDatabasePath === undefined) delete process.env.DATABASE_PATH;
  else process.env.DATABASE_PATH = previousDatabasePath;
});

describe("resume persistence invariants", () => {
  it("resumes queued transactions after a failed BEGIN", async () => {
    const { db } = await freshDatabase();
    db.prepare("PRAGMA busy_timeout = 10").get();
    const blocker = new Database(process.env.DATABASE_PATH!);
    try {
      blocker.exec("BEGIN IMMEDIATE");
      await expect(db.transaction(async () => 1)).rejects.toMatchObject({ code: "SQLITE_BUSY" });
    } finally {
      blocker.close();
    }
    expect(await db.transaction(async () => 2)).toBe(2);
  }, 3000);

  it("isolates independent reads and writes from a rollback", async () => {
    const { db } = await freshDatabase();
    await db.run("CREATE TABLE probe (id INTEGER)");
    const started = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const failed = db.transaction(async tx => {
      await tx.run("INSERT INTO probe VALUES (1)");
      started.resolve();
      await resume.promise;
      throw new Error("cancelled");
    });
    await started.promise;
    const read = db.all("SELECT * FROM probe");
    const write = db.run("INSERT INTO probe VALUES (2)");
    resume.resolve();
    await expect(failed).rejects.toThrow("cancelled");
    await write;
    expect(await read).toEqual([]);
    expect(await db.all("SELECT * FROM probe")).toEqual([{ id: 2 }]);
  });

  it("allows exactly one master resume for an account", async () => {
    const { db } = await freshDatabase();
    const timestamp = new Date().toISOString();
    db.prepare("INSERT INTO users (id, email, full_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, 'candidate', ?)")
      .run("owner-one", "owner@example.com", "Owner One", "hash", timestamp);
    const insertResume = db.prepare("INSERT INTO resumes (id, owner_id, name, content_json, is_master, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
    insertResume.run("master-one", "owner-one", "Master one", "{}", 1, timestamp, timestamp);
    expect(() => insertResume.run("master-two", "owner-one", "Master two", "{}", 1, timestamp, timestamp)).toThrow();
    expect(() => insertResume.run("tailored-one", "owner-one", "Tailored", "{}", 0, timestamp, timestamp)).not.toThrow();
  });
});
