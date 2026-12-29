// Passkeys on the page's side: the browser makes one and signs with one, and shows its own
// window for it. Nothing here knows whether a signature is good, but for the lock of the app, which is
// a screen before what the device has already and has no server to ask.
import type { Passkey } from "@stellar/shared";
import { api } from "./api";
import { isDemo } from "./demo";
import { updateLock } from "./lock";

type Json = Record<string, unknown>;
type Listed = { id: string; transports?: string[] };

/** A browser gives them only to a page it trusts, and at a name, not at a number. (The demo's are its own.) */
export const canHavePasskeys = (): boolean =>
  isDemo() ||
  (isSecureContext && "PublicKeyCredential" in window && !/^[\d.]+$|:/.test(location.hostname));

const bytes = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (each) => each.charCodeAt(0));
const text = (buffer: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buffer)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const listed = (all: unknown) =>
  ((all as Listed[] | undefined) ?? []).map(({ id, transports }) => ({
    type: "public-key" as const,
    id: bytes(id),
    transports: transports as AuthenticatorTransport[] | undefined,
  }));
/** Everything a credential holds, with its bytes as text. */
const asJson = (credential: PublicKeyCredential): Json => {
  const response = credential.response as AuthenticatorResponse & Record<string, unknown>;
  const held: Json = {};
  for (const name of [
    "clientDataJSON",
    "attestationObject",
    "authenticatorData",
    "signature",
    "userHandle",
  ])
    if (response[name] instanceof ArrayBuffer) held[name] = text(response[name]);
  const { getTransports } = response as unknown as AuthenticatorAttestationResponse;
  if (getTransports) held.transports = getTransports.call(response);
  return {
    id: credential.id,
    rawId: credential.id,
    type: credential.type,
    response: held,
    clientExtensionResults: credential.getClientExtensionResults(),
  };
};
/** The browser's window was closed, or it had none to give: nobody has to be told what they did. */
const orNothing = <T>(asked: Promise<T>): Promise<T | undefined> => asked.catch(() => undefined);

/** The demo has none of its own: its window is what a journey shows of it, and the answer is yes. */
export const demoWindow = { asks: async (): Promise<boolean> => true };

/** Has the browser sign with a passkey of this address. Nothing when it was left. */
export async function signWithPasskey(options: Json): Promise<Json | undefined> {
  if (isDemo()) return (await demoWindow.asks()) ? { id: "demo-passkey-1" } : undefined;
  const found = await orNothing(
    navigator.credentials.get({
      publicKey: {
        ...(options as unknown as PublicKeyCredentialRequestOptions),
        challenge: bytes(options.challenge as string),
        allowCredentials: listed(options.allowCredentials),
      },
    }),
  );
  return found ? asJson(found as PublicKeyCredential) : undefined;
}

/**
 * Whether whoever is there has one of the owner's passkeys, for the lock. It works with no
 * signal: the browser has looked at their face, their finger or their code, and that is all it is for.
 */
export async function hasPasskey(ids: readonly string[]): Promise<boolean> {
  const found = await signWithPasskey({
    challenge: text(crypto.getRandomValues(new Uint8Array(32)).buffer),
    rpId: location.hostname,
    userVerification: "required",
    allowCredentials: ids.map((id) => ({ id })),
  });
  return found !== undefined && (isDemo() || ids.includes(found.id as string));
}

/** The owner's passkeys, of every address. Rejects as `api` does. */
export async function readPasskeys(): Promise<Passkey[]> {
  const { data } = await api<{ data: Passkey[] }>("/api/v1/auth/passkeys");
  // The lock of this device takes the same ones.
  updateLock({
    passkeys: data.filter((each) => each.host === location.hostname).map(({ id }) => id),
  });
  return data;
}

/** Makes one for this address. `left`: the browser's window was closed. */
export async function addPasskey(name: string): Promise<"added" | "left" | "failed"> {
  try {
    const options = await api<Json>("/api/v1/auth/passkeys/options", { method: "POST" });
    if (isDemo()) {
      if (!(await demoWindow.asks())) return "left";
      await api("/api/v1/auth/passkeys", { body: { response: {}, name } });
      return "added";
    }
    const user = options.user as { id: string };
    const made = await orNothing(
      navigator.credentials.create({
        publicKey: {
          ...(options as unknown as PublicKeyCredentialCreationOptions),
          challenge: bytes(options.challenge as string),
          user: { ...(user as unknown as PublicKeyCredentialUserEntity), id: bytes(user.id) },
          excludeCredentials: listed(options.excludeCredentials),
        },
      }),
    );
    if (!made) return "left";
    await api("/api/v1/auth/passkeys", {
      body: { response: asJson(made as PublicKeyCredential), name },
    });
    await readPasskeys().catch(() => {});
    return "added";
  } catch {
    return "failed";
  }
}

export const removePasskey = (id: string): Promise<unknown> =>
  api(`/api/v1/auth/passkeys/${encodeURIComponent(id)}`, { method: "DELETE" });
