/// <reference lib="webworker" />
/**
 * Makes and checks this device's own check of the passcode: argon2id, in a worker, so that the
 * page is never held while it is worked out. Built like the universe's worker (scripts/build-workers.mjs).
 */
import { argon2id, argon2Verify } from "hash-wasm";

// 32 MiB and two passes: a few tens of milliseconds on a phone.
const PARAMETERS = { parallelism: 1, iterations: 2, memorySize: 32_768, hashLength: 32 };

export type LockAsk =
  | { id: number; kind: "make"; passcode: string }
  | { id: number; kind: "check"; passcode: string; verifier: string };

self.addEventListener("message", (event: MessageEvent<LockAsk>) => {
  const ask = event.data;
  void (async () => {
    try {
      if (ask.kind === "make") {
        const verifier = await argon2id({
          ...PARAMETERS,
          password: ask.passcode,
          salt: crypto.getRandomValues(new Uint8Array(16)),
          outputType: "encoded",
        });
        self.postMessage({ id: ask.id, verifier });
      } else {
        const ok = await argon2Verify({ password: ask.passcode, hash: ask.verifier });
        self.postMessage({ id: ask.id, ok });
      }
    } catch {
      self.postMessage({ id: ask.id, ok: false });
    }
  })();
});
