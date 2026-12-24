import { generateKeyPairSync, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  activityState,
  appleKeyProblem,
  normalizeAppleKey,
  providerToken,
} from "@web/lib/server/apple-push";
import type { FocusState } from "@stellar/db";

const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const pem = pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString();

describe("the Apple key", () => {
  it("is accepted as a file, on one line, or with escaped line breaks", () => {
    for (const form of [pem, pem.replace(/\n/g, ""), pem.trim().replace(/\n/g, "\\n")]) {
      expect(appleKeyProblem(form)).toBeNull();
      expect(normalizeAppleKey(form)).toBe(pem);
    }
  });

  it("is refused when it is something else, in words", () => {
    expect(appleKeyProblem("hello")).toMatch(/doesn't look like a \.p8/);
    const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 })
      .privateKey.export({ type: "pkcs8", format: "pem" })
      .toString();
    expect(appleKeyProblem(rsa)).toMatch(/not one from Apple/);
  });
});

describe("the provider token", () => {
  const key = { keyId: "ABCDE12345", teamId: "TEAM123456", key: pem };
  it("is an ES256 token Apple can check, reused for 40 minutes", () => {
    const at = Date.UTC(2026, 11, 24);
    const token = providerToken(key, at);
    const [head, body, signature] = token.split(".") as [string, string, string];
    expect(JSON.parse(Buffer.from(head, "base64url").toString())).toEqual({
      alg: "ES256",
      kid: "ABCDE12345",
    });
    expect(JSON.parse(Buffer.from(body, "base64url").toString())).toEqual({
      iss: "TEAM123456",
      iat: at / 1000,
    });
    const good = verify(
      "sha256",
      Buffer.from(`${head}.${body}`),
      { key: pair.publicKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(signature, "base64url"),
    );
    expect(good).toBe(true);
    expect(providerToken(key, at + 39 * 60_000)).toBe(token);
    expect(providerToken(key, at + 41 * 60_000)).not.toBe(token);
  });
});

describe("the Live Activity's state", () => {
  it("gives the phone dates it can count down to by itself", () => {
    expect(
      activityState({
        status: "running",
        phase: "focus",
        round: 2,
        phase_started_at: "2026-12-24T18:00:00Z",
        phase_ends_at: "2026-12-24T18:25:00Z",
        paused_remaining_ms: null,
        phase_total_ms: 1_500_000,
        version: 7,
      } as FocusState),
    ).toEqual({
      status: "running",
      phase: "focus",
      round: 2,
      started_at: Date.UTC(2026, 11, 24, 18) / 1000,
      ends_at: Date.UTC(2026, 11, 24, 18, 25) / 1000,
      remaining_ms: null,
      total_ms: 1_500_000,
      version: 7,
    });
  });
});
