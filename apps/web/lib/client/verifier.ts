import { here } from "./demo";

// The page's side of the lock worker: started the first time it is needed, kept after that.
interface Answer {
  verifier?: string;
  ok?: boolean;
}
let worker: Worker | undefined;
let next = 0;
const waiting = new Map<number, (answer: Answer) => void>();

function ask(message: Record<string, unknown>): Promise<Answer> {
  if (!worker) {
    worker = new Worker(here("/lock-worker.js"));
    worker.addEventListener("message", ({ data }: MessageEvent<Answer & { id: number }>) => {
      waiting.get(data.id)?.(data);
      waiting.delete(data.id);
    });
  }
  const id = ++next;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    worker?.postMessage({ ...message, id });
  });
}

/** Starts the worker ahead of the first passcode, so that the first check does not wait for it. */
export const warmVerifier = (): void =>
  void ask({ kind: "check", passcode: "", verifier: "" }).catch(() => {});

/** What this device keeps, to know the passcode again: argon2id, with a salt of its own. */
export const makeVerifier = async (passcode: string): Promise<string> =>
  (await ask({ kind: "make", passcode })).verifier ?? "";

export const checkVerifier = async (passcode: string, verifier: string): Promise<boolean> =>
  (await ask({ kind: "check", passcode, verifier })).ok === true;
