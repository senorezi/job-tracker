import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { changesApi, changesHref, decisionUrl, jobsApi, jobsHref, PORTFOLIO_URL } from "@/lib/routes";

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
