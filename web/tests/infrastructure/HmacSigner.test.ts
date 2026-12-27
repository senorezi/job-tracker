import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { HmacSigner } from "@/infrastructure/auth/HmacSigner";

const SECRET = "a".repeat(64);

describe("HmacSigner", () => {
  it("verifies what it signed, and the token is cookie-safe", () => {
    const signer = new HmacSigner(SECRET);
    const payload = { kind: "pending", state: "s", exp: 1_800_000_000_000 };
    const token = signer.sign(payload);
    expect(token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(signer.verify(token)).toEqual(payload);
  });

  it("rejects a changed payload, a changed signature, or another secret", () => {
    const signer = new HmacSigner(SECRET);
    const token = signer.sign({ email: "owner@example.com" });
    const [body, sig] = token.split(".");
    const otherBody = Buffer.from(JSON.stringify({ email: "someone@example.com" })).toString("base64url");
    expect(signer.verify(`${otherBody}.${sig}`)).toBeNull();
    expect(signer.verify(`${body}.${sig.slice(0, -2)}AA`)).toBeNull();
    expect(signer.verify(`${body}.`)).toBeNull();
    expect(new HmacSigner("b".repeat(64)).verify(token)).toBeNull();
  });

  it("rejects malformed tokens without throwing", () => {
    const signer = new HmacSigner(SECRET);
    for (const token of ["", ".", "abc", "a.b.c", "%%%.%%%"]) expect(signer.verify(token)).toBeNull();
    // Correctly signed, but not a JSON object.
    for (const raw of ["not json", "[1,2]", "null", '"text"']) {
      expect(signer.verify(signedRaw(raw))).toBeNull();
    }
  });

  it("refuses a short secret", () => {
    expect(() => new HmacSigner("short")).toThrow(/32/);
  });
});

/** A token whose signature is right for a body that isn't a JSON object. */
function signedRaw(raw: string): string {
  const body = Buffer.from(raw).toString("base64url");
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
}
