import { createHash, randomBytes } from "node:crypto";
import type { TokenMaker } from "../../core/application/accountPorts";

/**
 * 32 random bytes per session, and their SHA-256. A plain hash is enough here: a random
 * token can't be guessed from a list, as a password could.
 */
export class SessionTokens implements TokenMaker {
  create(): string {
    return randomBytes(32).toString("base64url");
  }

  hash(token: string): Uint8Array {
    return createHash("sha256").update(token).digest();
  }
}
