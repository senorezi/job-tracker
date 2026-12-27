import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotFoundError } from "@/core/application/errors";

const useCases = vi.hoisted(() => ({
  getChanges: vi.fn(),
  getJobs: vi.fn(),
  getCompanies: vi.fn(),
  getRuns: vi.fn(),
}));
vi.mock("@/composition", () => ({ services: () => useCases }));
vi.mock("next/server", async (original) => ({ ...(await original<object>()), connection: async () => {} }));

import { GET as getChanges } from "@/app/api/changes/route";
import { GET as getCompanies } from "@/app/api/companies/route";
import { GET as getJobs } from "@/app/api/jobs/route";
import { GET as getRuns } from "@/app/api/runs/route";

beforeEach(() => {
  for (const useCase of Object.values(useCases)) useCase.mockResolvedValue({});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

const request = (path: string) => new NextRequest(`https://jobs.example.com${path}`);

describe("the public API", () => {
  it("passes each parameter on, and lets a good answer be reused for 5 minutes", async () => {
    useCases.getJobs.mockResolvedValue({ jobs: [] });
    const res = await getJobs(request("/api/jobs?q=+systems+engineer+&company=2&removed=1"));
    expect(useCases.getJobs).toHaveBeenCalledWith({ query: "systems engineer", companyId: 2, removed: true });
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=300");
    expect(await res.json()).toEqual({ jobs: [] });
  });

  it("has a default for every parameter", async () => {
    await getJobs(request("/api/jobs"));
    expect(useCases.getJobs).toHaveBeenCalledWith({ query: "", companyId: null, removed: false });
    await getChanges(request("/api/changes"));
    expect(useCases.getChanges).toHaveBeenCalledWith({ days: 30, companyId: null });
    await getRuns();
    expect(useCases.getRuns).toHaveBeenCalledWith({ days: 14 });
    useCases.getCompanies.mockResolvedValue({ companies: [] });
    expect((await getCompanies()).headers.get("Cache-Control")).toBe("public, max-age=300");
  });

  it.each([
    "/api/jobs?q=a",
    `/api/jobs?q=${"a".repeat(101)}`,
    "/api/jobs?q=ab%00",
    "/api/jobs?company=abc",
    "/api/jobs?company=-1",
    "/api/jobs?company=99999999999999",
    "/api/jobs?removed=yes",
  ])("answers 400 to %s, never cached", async (path) => {
    const res = await getJobs(request(path));
    expect(res.status).toBe(400);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect((await res.json()).error).toBeTruthy();
    expect(useCases.getJobs).not.toHaveBeenCalled();
  });

  it("answers 404 for a company that isn't followed", async () => {
    useCases.getChanges.mockRejectedValue(new NotFoundError("That company isn’t followed here."));
    const res = await getChanges(request("/api/changes?company=99"));
    expect(res.status).toBe(404);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("hides what went wrong behind a generic 500", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    useCases.getRuns.mockRejectedValue(new Error("connect ENOENT /run/postgresql/.s.PGSQL.5432"));
    const res = await getRuns();
    expect(res.status).toBe(500);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(JSON.stringify(await res.json())).not.toContain("postgresql");
    expect(log).toHaveBeenCalledOnce();
  });
});
