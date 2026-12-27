// Pages and the browser's fetches build their addresses from lib/routes.ts, so a path
// written by hand can't drift from the real routes.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.join(__dirname, "..", "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(path.join(root, dir)).flatMap((name) => {
    const rel = path.join(dir, name);
    if (statSync(path.join(root, rel)).isDirectory()) return sourceFiles(rel);
    return /\.(ts|tsx)$/.test(name) ? [rel] : [];
  });
}

// A string or template literal that starts with a site path: "/" alone, "/?…", "/jobs", "/api/…".
const HAND_WRITTEN = /["'`](\/["'`?]|\/(jobs|companies|pipeline|searches|account|sign-in|privacy|api)\b)/;

// Next's typed route props name a route, not a link: LayoutProps<"/">.
const ROUTE_TYPE = /\b(?:Layout|Page)Props<["'][^"']*["']>/g;
const isComment = (line: string) => /^\s*(\/\/|\/\*|\*)/.test(line);

describe("links", () => {
  it("recognizes a hand-written path", () => {
    for (const bad of ['<Link href="/">', 'fetch("/api/jobs")', "`/jobs?q=${q}`", '"/pipeline"']) {
      expect(HAND_WRITTEN.test(bad), bad).toBe(true);
    }
    for (const fine of ['from "@/core/domain/jobs"', '"https://carlcastillo.dev"', '"./site.module.css"']) {
      expect(HAND_WRITTEN.test(fine), fine).toBe(false);
    }
  });

  it("finds no hand-written path in app/ or lib/", () => {
    const found = ["app", "lib"]
      .flatMap(sourceFiles)
      .map((file) => file.replaceAll("\\", "/"))
      .filter((file) => file !== "lib/routes.ts") // where the paths are written, once
      .flatMap((file) =>
        readFileSync(path.join(root, file), "utf8")
          .split("\n")
          .filter((line) => !isComment(line) && HAND_WRITTEN.test(line.replace(ROUTE_TYPE, "")))
          .map((line) => `${file}: ${line.trim()}`),
      );
    expect(found).toEqual([]);
  });
});
