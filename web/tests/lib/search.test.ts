import { describe, expect, it } from "vitest";
import { companyIdOf, searchable } from "@/lib/search";

describe("searchable", () => {
  it("trims, and sends nothing for a single character", () => {
    expect(searchable("  systems engineer ")).toBe("systems engineer");
    expect(searchable("s")).toBe("");
    expect(searchable("   ")).toBe("");
    expect(searchable("a".repeat(150))).toHaveLength(100);
  });
});

describe("companyIdOf", () => {
  it("reads a company's number, and nothing else", () => {
    expect(companyIdOf("12")).toBe(12);
    for (const bad of [null, "", "0", "-1", "1.5", "abc", "12345678901"]) expect(companyIdOf(bad)).toBeNull();
  });
});
