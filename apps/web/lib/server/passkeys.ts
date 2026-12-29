// Passkeys: another way in beside the passcode, for whoever wants one. A passkey belongs to
// the address it was made at, so there is a list for each. What is kept of one is public by nature
// (its key can only check a signature), and lies in the encrypted configuration beside the passcode's
// hash. Reading what a browser sends is left to @simplewebauthn/server.
import {
  type AuthenticationResponseJSON,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  type RegistrationResponseJSON,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import type { Passkey } from "@stellar/shared";
import type { NextRequest } from "next/server";
import { getConfig, readStoredConfig, requireConfig, updateStoredConfig } from "./config";
import { ApiError, hostOf } from "./http";
import { limit } from "./rate-limit";

const APP_NAME = "Stellar";

export interface StoredPasskey {
  /** The browser's own id for it, in base64url. */
  id: string;
  /** Base64url of its public key. */
  publicKey: string;
  counter: number;
  transports: string[];
  /** The host it was made at: it works nowhere else. */
  host: string;
  name: string;
  createdAt: string;
  usedAt: string | null;
}

const PASSKEYS_PER_MINUTE = 30;
/** How long a browser may take to answer: somebody may first look for their security key. */
const ANSWER_WITHIN_MS = 5 * 60_000;
const asked = new Map<string, number>();
const ask = <T extends { challenge: string }>(options: T): T => {
  const now = Date.now();
  for (const [challenge, until] of asked) if (until < now) asked.delete(challenge);
  asked.set(options.challenge, now + ANSWER_WITHIN_MS);
  return options;
};
/** A challenge is answered once. */
const isAsked = (challenge: string): boolean => {
  const until = asked.get(challenge);
  asked.delete(challenge);
  return until !== undefined && until > Date.now();
};

const all = (): StoredPasskey[] => readStoredConfig()?.passkeys ?? [];
const of = (host: string) => all().filter((each) => each.host === host);
const change = (id: string, change: Partial<StoredPasskey>) =>
  updateStoredConfig({
    passkeys: all().map((each) => (each.id === id ? { ...each, ...change } : each)),
  });
const told = ({ id, name, host, createdAt, usedAt }: StoredPasskey): Passkey => ({
  id,
  name,
  host,
  created_at: createdAt,
  last_used_at: usedAt,
});

/** The ids of those for this address. They open nothing, and a browser is asked for one by them. */
export function passkeyIds(req: NextRequest): string[] {
  try {
    return getConfig()
      .passkeys.filter((each) => each.host === hostOf(req))
      .map(({ id }) => id);
  } catch {
    return [];
  }
}
export const listPasskeys = (): Passkey[] => all().map(told);

/** The page's own origin, which has to be of the address the passkey is for. */
function originOf(req: NextRequest): string {
  const origin = req.headers.get("origin") ?? "";
  if (URL.canParse(origin) && new URL(origin).hostname === hostOf(req)) return origin;
  throw new ApiError("forbidden", "A passkey is used from Stellar's own page.");
}

/** What the browser is asked, to make one. */
export async function askForNew(req: NextRequest) {
  const { ownerUserId } = requireConfig();
  const host = hostOf(req);
  return ask(
    await generateRegistrationOptions({
      rpName: APP_NAME,
      rpID: host,
      userName: APP_NAME,
      userDisplayName: APP_NAME,
      userID: new TextEncoder().encode(ownerUserId),
      attestationType: "none",
      excludeCredentials: of(host).map(({ id, transports }) => ({ id, transports })),
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    }),
  );
}

export async function addPasskey(
  req: NextRequest,
  response: unknown,
  name: string,
): Promise<Passkey> {
  const host = hostOf(req);
  const checked = await verifyRegistrationResponse({
    response: response as RegistrationResponseJSON,
    expectedChallenge: isAsked,
    expectedOrigin: originOf(req),
    expectedRPID: host,
    requireUserVerification: true,
  }).catch((error: unknown) => {
    console.warn("[auth] a passkey could not be added", error);
    return undefined;
  });
  if (!checked?.verified)
    throw new ApiError("bad_request", "That passkey could not be added. Try again.");
  const { id, publicKey, counter, transports } = checked.registrationInfo.credential;
  const made: StoredPasskey = {
    id,
    publicKey: Buffer.from(publicKey).toString("base64url"),
    counter,
    transports: transports ?? [],
    host,
    name,
    createdAt: new Date().toISOString(),
    usedAt: null,
  };
  updateStoredConfig({ passkeys: [made, ...all().filter((each) => each.id !== id)] });
  return told(made);
}

/** False when there is none of that id. */
export function removePasskey(id: string): boolean {
  const left = all().filter((each) => each.id !== id);
  if (left.length === all().length) return false;
  updateStoredConfig({ passkeys: left });
  return true;
}

/** What the browser is asked, to sign in with one. */
export async function askForOne(req: NextRequest) {
  limit(req, "passkey", PASSKEYS_PER_MINUTE);
  requireConfig();
  const host = hostOf(req);
  return ask(
    await generateAuthenticationOptions({
      rpID: host,
      userVerification: "required",
      allowCredentials: of(host).map(({ id, transports }) => ({ id, transports })),
    }),
  );
}

/**
 * Whether what the browser sent was signed by one of the passkeys. It is not counted among the wrong
 * passcodes, and works while those have to wait: nobody comes upon a signature by trying.
 */
export async function checkPasskey(req: NextRequest, response: { id: string }): Promise<void> {
  limit(req, "passkey", PASSKEYS_PER_MINUTE);
  const host = hostOf(req);
  const known = of(host).find((each) => each.id === response.id);
  const refuse = () => new ApiError("unauthorized", "That passkey is not one of Stellar's.");
  if (!known) throw refuse();
  const checked = await verifyAuthenticationResponse({
    response: response as AuthenticationResponseJSON,
    expectedChallenge: isAsked,
    expectedOrigin: originOf(req),
    expectedRPID: host,
    credential: {
      id: known.id,
      publicKey: new Uint8Array(Buffer.from(known.publicKey, "base64url")),
      counter: known.counter,
      transports: known.transports,
    },
    requireUserVerification: true,
  }).catch((error: unknown) => {
    console.warn("[auth] a passkey was not accepted", error);
    return undefined;
  });
  if (!checked?.verified) throw refuse();
  change(known.id, {
    counter: checked.authenticationInfo.newCounter,
    usedAt: new Date().toISOString(),
  });
}
