import { expect, it, vi } from "vitest";

it("retries PostgreSQL initialization on the next request after a transient failure", async () => {
  const query = vi.fn().mockRejectedValueOnce(new Error("connection lost"))
    .mockResolvedValue({ rows: [{ healthy: 1 }] });
  vi.stubEnv("DATABASE_DRIVER", "postgres");
  vi.stubEnv("DATABASE_URL", "postgres://localhost/test");
  vi.doMock("@neondatabase/serverless", () => ({
    neonConfig: {},
    Pool: class {
      query = query;
      on = vi.fn();
    },
  }));
  try {
    const { db } = await import("@/lib/db");
    await expect(db.get("SELECT 1 AS healthy")).rejects.toThrow("connection lost");
    expect(await db.get("SELECT 1 AS healthy")).toEqual({ healthy: 1 });
  } finally {
    vi.unstubAllEnvs();
    vi.doUnmock("@neondatabase/serverless");
    vi.resetModules();
  }
});
