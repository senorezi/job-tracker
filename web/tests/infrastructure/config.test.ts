import { describe, expect, it } from "vitest";
import { loadConfig } from "@/infrastructure/config";

describe("loadConfig", () => {
  it("reads the database's address", () => {
    const { databaseUrl, siteUrl, signIn } = loadConfig({ JOBS_DATABASE_URL: "postgresql:///jobs?host=/run/postgresql" });
    expect(databaseUrl).toBe("postgresql:///jobs?host=/run/postgresql");
    expect(siteUrl).toBe("http://localhost:3000");
    expect(signIn).toBeNull();
  });

  const SIGN_IN = {
    JOBS_DATABASE_URL: "postgresql:///jobs",
    SITE_URL: "https://jobs.example.com/",
    GOOGLE_CLIENT_ID: "id",
    GOOGLE_CLIENT_SECRET: "secret",
    SIGN_IN_SECRET: "s".repeat(32),
  };

  it("turns sign-in on only when all of its settings are there", () => {
    expect(loadConfig(SIGN_IN)).toMatchObject({
      siteUrl: "https://jobs.example.com",
      signIn: { clientId: "id", clientSecret: "secret", secret: "s".repeat(32), ownerEmail: "" },
    });
    for (const missing of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "SIGN_IN_SECRET"]) {
      expect(loadConfig({ ...SIGN_IN, [missing]: "" }).signIn, missing).toBeNull();
    }
    expect(loadConfig({ ...SIGN_IN, SIGN_IN_SECRET: "short" }).signIn).toBeNull();
  });

  it("says what to do when it's missing", () => {
    expect(() => loadConfig({})).toThrow(/web\/\.env\.example/);
  });
});
