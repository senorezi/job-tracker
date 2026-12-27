import { describe, expect, it } from "vitest";
import { loadConfig } from "@/infrastructure/config";

describe("loadConfig", () => {
  it("reads the database's address", () => {
    expect(loadConfig({ JOBS_DATABASE_URL: "postgresql:///jobs?host=/run/postgresql" })).toEqual({
      databaseUrl: "postgresql:///jobs?host=/run/postgresql",
    });
  });

  it("says what to do when it's missing", () => {
    expect(() => loadConfig({})).toThrow(/web\/\.env\.example/);
  });
});
