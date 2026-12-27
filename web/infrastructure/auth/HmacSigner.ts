import { createHmac, timingSafeEqual } from "node:crypto";
import type { Signer } from "../../core/application/accountPorts";

/**
 * Signs cookie values with HMAC-SHA256 (SIGN_IN_SECRET): "<payload>.<signature>", both
 * base64url, so they're safe in a cookie. The payload is readable, not secret; the
 * signature only proves this server wrote it.
 */
export class HmacSigner implements Signer {
  constructor(private readonly secret: string) {
    if (secret.length < 32) throw new Error("SIGN_IN_SECRET must be at least 32 characters.");
  }

  private mac(body: string): Buffer {
    return createHmac("sha256", this.secret).update(body).digest();
  }

  sign(payload: Record<string, unknown>): string {
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
    return `${body}.${this.mac(body).toString("base64url")}`;
  }

  verify(token: string): Record<string, unknown> | null {
    const parts = token.split(".");
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
    const [body, signature] = parts;
    const given = Buffer.from(signature, "base64url");
    const expected = this.mac(body);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    try {
      const payload: unknown = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return null;
      return payload as Record<string, unknown>;
    } catch {
      return null;
    }
  }
}
