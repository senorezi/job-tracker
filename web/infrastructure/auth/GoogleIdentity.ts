import { createHash, randomBytes } from "node:crypto";
import type { GoogleAccount, IdentityProvider, SignInRequest } from "../../core/application/accountPorts";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

export type GoogleIdentityOptions = {
  clientId: string;
  clientSecret: string;
  /** SITE_URL + /api/auth/google/callback; must be listed on the client in Google Cloud. */
  redirectUri: string;
  fetch?: typeof fetch;
  now?: () => Date;
};

/** Google that doesn't answer must not hold a visitor's request for minutes. */
const TIMEOUT_MS = 10_000;

const MAX_NAME = 100;

const random = () => randomBytes(32).toString("base64url");

/**
 * Google sign-in with the authorization code flow, PKCE and a nonce, asking only for
 * "openid email profile": who it is, the email and the name. The ID token comes straight from Google's token endpoint over HTTPS,
 * so, as Google's OpenID Connect docs allow, its signature isn't checked; its issuer,
 * audience, expiry and nonce are.
 */
export class GoogleIdentity implements IdentityProvider {
  private readonly fetch: typeof fetch;
  private readonly now: () => Date;

  constructor(private readonly options: GoogleIdentityOptions) {
    this.fetch = options.fetch ?? fetch;
    this.now = options.now ?? (() => new Date());
  }

  signInRequest(): SignInRequest {
    const state = random();
    const nonce = random();
    const verifier = random(); // 43 characters, within PKCE's 43 to 128
    const url = new URL(AUTH_URL);
    url.search = new URLSearchParams({
      client_id: this.options.clientId,
      redirect_uri: this.options.redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state,
      nonce,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    }).toString();
    return { url: url.toString(), state, nonce, verifier };
  }

  async identify(code: string, verifier: string, nonce: string): Promise<GoogleAccount> {
    const res = await this.fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: this.options.clientId,
        client_secret: this.options.clientSecret,
        redirect_uri: this.options.redirectUri,
        grant_type: "authorization_code",
        code_verifier: verifier,
      }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // Google's error body names the problem ("invalid_grant"); it never echoes the secret.
    if (!res.ok) throw new Error(`Google's token endpoint answered ${res.status}`);
    const body = (await res.json()) as { id_token?: unknown };
    if (typeof body.id_token !== "string") throw new Error("Google sent no ID token");
    const claims = this.claims(body.id_token);

    if (!ISSUERS.has(String(claims.iss))) throw new Error("The ID token's issuer isn't Google");
    if (claims.aud !== this.options.clientId) throw new Error("The ID token is for another client");
    if (typeof claims.exp !== "number" || claims.exp * 1000 <= this.now().getTime()) {
      throw new Error("The ID token has expired");
    }
    if (typeof claims.nonce !== "string" || claims.nonce !== nonce) throw new Error("The ID token's nonce doesn't match");

    if (typeof claims.sub !== "string" || !claims.sub || typeof claims.email !== "string" || !claims.email) {
      throw new Error("The ID token has no account id or email");
    }

    const name = [claims.given_name, claims.name].find((n) => typeof n === "string" && n.trim() !== "");
    return {
      sub: claims.sub,
      email: claims.email,
      emailVerified: claims.email_verified === true || claims.email_verified === "true",
      firstName: typeof name === "string" ? name.trim().slice(0, MAX_NAME) : null,
    };
  }

  /** The ID token's claims (its middle part). */
  private claims(idToken: string): Record<string, unknown> {
    const part = idToken.split(".")[1];
    try {
      const claims: unknown = JSON.parse(Buffer.from(part ?? "", "base64url").toString("utf8"));
      if (typeof claims === "object" && claims !== null) return claims as Record<string, unknown>;
    } catch {
      // fall through
    }
    throw new Error("The ID token can't be read");
  }
}
