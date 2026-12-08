import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createGoogleVerifier, googleJwksUrl } from "../src/google";

const now = Date.UTC(2026, 11, 8);
const seconds = now / 1000;
const audience = "fixture-desktop-client";
const nonce = "fixture-nonce-1234567890";
const first = generateKeyPairSync("rsa", { modulusLength: 2048 });
const next = generateKeyPairSync("rsa", { modulusLength: 2048 });

function jwk(kid: string, pair = first) {
  return { ...pair.publicKey.export({ format: "jwk" }), kid, alg: "RS256", use: "sig" };
}

function token(changes = {}, headerChanges = {}, pair = first) {
  const header = { alg: "RS256", kid: "first", typ: "JWT", ...headerChanges };
  const payload = { iss: "https://accounts.google.com", aud: audience, sub: "google-fixture-account",
    email: "owner@example.invalid", email_verified: true, iat: seconds, exp: seconds + 3600, nonce,
    auth_time: seconds - 5, name: "Test Owner", ...changes };
  const encoded = [header, payload].map((part) => Buffer.from(JSON.stringify(part)).toString("base64url")).join(".");
  return `${encoded}.${sign("RSA-SHA256", Buffer.from(encoded), pair.privateKey).toString("base64url")}`;
}

describe("Google identity verification", () => {
  it("accepts signed Google identity and only forwards a signed numeric authentication time", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ keys: [jwk("first")] }));
    const verify = createGoogleVerifier({ clientId: audience, now: () => now, fetchImpl });
    await expect(verify(token(), nonce)).resolves.toEqual({
      sub: "google-fixture-account", email: "owner@example.invalid", name: "Test Owner", expiresAt: seconds + 3600,
      authTime: seconds - 5,
    });
    await expect(verify(token({ auth_time: "untrusted" }), nonce)).resolves.not.toHaveProperty("authTime");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  for (const [name, claims] of [
    ["wrong issuer", { iss: "https://example.invalid" }],
    ["wrong audience", { aud: "another-client" }],
    ["wrong presenter", { azp: "another-app" }],
    ["expired", { exp: seconds }],
    ["future issue time", { iat: seconds + 300 }],
    ["unverified email", { email_verified: false }],
    ["missing nonce", { nonce: undefined }],
    ["wrong nonce", { nonce: "different-nonce-0123456789" }],
  ] as const) {
    it(`rejects a signed token with ${name}`, async () => {
      const verify = createGoogleVerifier({ clientId: audience, now: () => now,
        fetchImpl: async () => Response.json({ keys: [jwk("first")] }) });
      await expect(verify(token(claims), nonce)).rejects.toMatchObject({ code: "INVALID_IDENTITY" });
    });
  }

  it("rejects wrong signatures and algorithm substitutions", async () => {
    const verify = createGoogleVerifier({ clientId: audience, now: () => now,
      fetchImpl: async () => Response.json({ keys: [jwk("first")] }) });
    await expect(verify(token({}, {}, next), nonce)).rejects.toMatchObject({ code: "INVALID_IDENTITY" });
    await expect(verify(token({}, { alg: "none" }), nonce)).rejects.toMatchObject({ code: "INVALID_IDENTITY" });
  });

  it("coalesces key loads, bounds unknown-key requests, and accepts a rotated key", async () => {
    let current = now;
    let rotated = false;
    const fetchImpl = vi.fn(async () => Response.json({ keys: [rotated ? jwk("next", next) : jwk("first")] },
      { headers: { "Cache-Control": "public, max-age=120" } }));
    const verify = createGoogleVerifier({ clientId: audience, now: () => current, fetchImpl });
    await Promise.all([verify(token(), nonce), verify(token(), nonce)]);
    await expect(verify(token({}, { kid: "unknown" }), nonce)).rejects.toMatchObject({ code: "INVALID_IDENTITY" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    rotated = true;
    current += 31_000;
    await expect(verify(token({}, { kid: "next" }, next), nonce)).resolves.toMatchObject({ sub: "google-fixture-account" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    await expect(verify(token(), nonce)).rejects.toMatchObject({ code: "INVALID_IDENTITY" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("never falls back to real Google for a local Worker", () => {
    expect(() => googleJwksUrl("local")).toThrow();
    expect(() => googleJwksUrl("local", "https://remote.invalid/keys")).toThrow();
    expect(googleJwksUrl("local", "http://127.0.0.1:9999/keys")).toBe("http://127.0.0.1:9999/keys");
    expect(googleJwksUrl("production", "http://127.0.0.1:9999/keys")).toBe("https://www.googleapis.com/oauth2/v3/certs");
  });
});
