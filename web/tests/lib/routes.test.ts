import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { changesApi, changesHref, decisionUrl, jobsApi, jobsHref, PORTFOLIO_URL, returnPath, searchesHref, signInHref } from "@/lib/routes";

describe("addresses", () => {
  it("leave out what isn't set", () => {
    expect(changesHref(null)).toBe("/");
    expect(changesHref(2)).toBe("/?company=2");
    expect(jobsHref({})).toBe("/jobs");
    expect(jobsHref({ query: " ", removed: false, companyId: null })).toBe("/jobs");
  });

  it("are the same for the page and its API", () => {
    const view = { query: "c++ & more", companyId: 1, removed: true };
    expect(jobsHref(view)).toBe("/jobs?q=c%2B%2B+%26+more&company=1&removed=1");
    expect(jobsApi(view)).toBe("/api/jobs?q=c%2B%2B+%26+more&company=1&removed=1");
    expect(changesApi(1)).toBe("/api/changes?company=1");
  });

  it("lead back to the portfolio over https", () => {
    expect(PORTFOLIO_URL).toBe("https://carlcastillo.dev");
  });
});

describe("coming back after signing in", () => {
  it("goes to a page of this site, with its filters", () => {
    for (const path of ["/", "/jobs?q=c%2B%2B&company=1", "/companies", "/account", "/searches?q=sre"]) {
      expect(returnPath(path)).toBe(path);
    }
    expect(signInHref("/jobs?q=sre")).toBe("/sign-in?next=%2Fjobs%3Fq%3Dsre");
    expect(searchesHref({ query: "sre", companyId: 2 })).toBe("/searches?q=sre&company=2");
  });

  it("goes to My searches for anything else", () => {
    for (const bad of [
      null, "", "jobs", "https://evil.example/", "//evil.example", "/\\evil.example", "/\t/evil.example", "javascript:alert(1)",
      "/api/auth/sign-out", "/sign-in", "/nope", "/jobs/../api/me", `/jobs?q=${"a".repeat(500)}`,
    ]) {
      expect(returnPath(bad), String(bad)).toBe("/searches");
    }
    expect(returnPath("/jobs?q=a\r\nSet-Cookie: x")).not.toMatch(/[\r\n ]/);
  });
});

describe("decision records", () => {
  it("exist for every link on the site", () => {
    const root = path.join(__dirname, "..", "..");
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const full = path.join(dir, name);
        return statSync(full).isDirectory() ? files(full) : [full];
      });
    const linked = files(path.join(root, "app")).flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/["'](\d{4}-[a-z0-9-]+\.md)["']/g)].map((m) => m[1]),
    );
    expect(linked.length).toBeGreaterThan(0);
    for (const file of linked) expect(existsSync(path.join(root, "..", "docs", "adr", file)), file).toBe(true);
    expect(decisionUrl("README.md")).toBe("https://github.com/senorezi/job-tracker/blob/main/docs/adr/README.md");
  });
});
