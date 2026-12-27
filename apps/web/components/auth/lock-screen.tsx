"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Instance } from "@stellar/shared";
import { cx } from "@/components/ui/cx";
import { SKY, useSkyView } from "@/components/universe/use-sky-view";
import { api, ApiRequestError } from "@/lib/client/api";
import { isDemo } from "@/lib/client/demo";
import { deviceKind, deviceName } from "@/lib/client/device";
import { loadLight } from "@/lib/client/light";
import { calm, play, SOFT } from "@/lib/client/motion";
import { PinPad } from "./pin-pad";

const PIN_LENGTH_KEY = "sp-pin-length";

export function rememberedPinLength(): number | null {
  if (isDemo()) return null;
  try {
    const n = Number(localStorage.getItem(PIN_LENGTH_KEY));
    return n >= 6 && n <= 12 ? n : null;
  } catch {
    return null;
  }
}

export function rememberPinLength(length: number): void {
  // The demo's PIN says nothing about the owner's.
  if (isDemo()) return;
  try {
    localStorage.setItem(PIN_LENGTH_KEY, String(length));
  } catch {
    // private mode: auto-submit is simply unavailable
  }
}

export function forgetPinLength(): void {
  if (isDemo()) return;
  try {
    localStorage.removeItem(PIN_LENGTH_KEY);
  } catch {
    // ignored
  }
}

export interface LockScreenProps {
  /** "login" creates a session; "unlock" re-checks the PIN for the inactivity lock. */
  mode: "login" | "unlock";
  onSuccess: () => void;
}

function formatWait(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** The dots hop once before the card flies past; a server that is slower than that is waited for. */
const HOP_MS = 640;

/** PIN entry over the galaxy. With the right PIN you fly past the card, towards it. */
export function LockScreen({ mode, onSuccess }: LockScreenProps) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState(0);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [autoLength, setAutoLength] = useState<number | null>(null);
  /** After a wrong PIN: how long it is now is being asked. What is typed meanwhile waits for it. */
  const [asking, setAsking] = useState(false);
  const submitting = useRef(false);
  const card = useRef<HTMLElement>(null);
  useSkyView(SKY.lock);

  useEffect(() => {
    play(card.current, [{ opacity: 0, transform: "scale(0.94)" }, {}], {
      duration: 700,
      easing: SOFT,
    });
    let stop = () => {};
    void loadLight()
      .then((light) => (stop = light.startGlass()))
      .catch(() => {});
    return () => stop();
  }, []);

  // What this device remembers is there at once, and offline; the server knows for certain.
  useEffect(() => {
    let there = true;
    setAutoLength(rememberedPinLength());
    void api<Instance>("/api/v1/instance")
      .then(({ pinLength }) => there && pinLength && setAutoLength(pinLength))
      .catch(() => {});
    return () => void (there = false);
  }, []);

  useEffect(() => {
    if (lockedUntil === null) return;
    const t = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= lockedUntil) {
        setLockedUntil(null);
        setError(null);
      }
    }, 250);
    return () => clearInterval(t);
  }, [lockedUntil]);

  const submit = useCallback(
    async (value: string) => {
      if (submitting.current || value.length < 6) return;
      submitting.current = true;
      setBusy(true);
      setError(null);
      const hopped = new Promise((r) => setTimeout(r, calm() ? 0 : HOP_MS));
      try {
        if (mode === "login") {
          await api("/api/v1/auth/pin", {
            body: { pin: value, device: { name: deviceName(), kind: deviceKind() } },
          });
        } else {
          await api("/api/v1/auth/unlock", { body: { pin: value } });
        }
        rememberPinLength(value.length);
        await hopped;
        await play(
          card.current,
          [
            { opacity: 1, transform: "none" },
            { opacity: 0, transform: "scale(1.5)", filter: "blur(10px)" },
          ],
          { duration: 480, easing: "cubic-bezier(0.5, 0, 0.9, 0.5)", fill: "forwards" },
        )?.finished.catch(() => {});
        onSuccess();
      } catch (err) {
        setPin("");
        setErrorKey((k) => k + 1);
        if (err instanceof ApiRequestError) {
          setError(err.message);
          if (err.code === "locked" && err.retryAfterSeconds) {
            setNow(Date.now());
            setLockedUntil(Date.now() + err.retryAfterSeconds * 1000);
          }
        } else {
          setError("Something went wrong. Try again.");
        }
        // The pad takes the next PIN from the moment it says what was wrong with the last one.
        setBusy(false);
        submitting.current = false;
        // The PIN may have been changed on another device, to one of another length. Without an
        // answer it is sent by hand, or every attempt would be cut short and count as a wrong one.
        if (!(err instanceof ApiRequestError && err.code === "network")) {
          setAsking(true);
          const known = await api<Instance>("/api/v1/instance").catch(() => null);
          if (!known?.pinLength) forgetPinLength();
          setAutoLength(known?.pinLength ?? null);
          setAsking(false);
        }
      }
    },
    [mode, onSuccess],
  );

  // A PIN that was complete before its length was known goes now.
  const complete = autoLength !== null && !asking && pin.length === autoLength;
  useEffect(() => {
    if (complete) void submit(pin);
  }, [complete, pin, submit]);

  const waitSeconds = lockedUntil ? Math.max(0, Math.ceil((lockedUntil - now) / 1000)) : 0;
  const locked = waitSeconds > 0;

  return (
    <main
      className="flex min-h-dvh flex-col items-center justify-center px-safe pb-safe pt-safe"
      aria-labelledby="lock-title"
    >
      <section
        ref={card}
        className="glass wash-gold w-[340px] max-w-full rounded-[32px] px-[30px] pb-[26px] pt-[34px] text-center short:pb-5 short:pt-6 flat:grid flat:w-[600px] flat:grid-cols-2 flat:items-center flat:py-3"
        data-testid="lock-card"
      >
        <div>
          <h1 id="lock-title" className="text-[26px] font-semibold leading-8 tracking-[-0.014em]">
            Welcome back
          </h1>
          <p
            className={cx(
              "mt-1 text-balance text-[15px] leading-[18px]",
              locked || error ? "text-warning" : "text-fg-2",
            )}
            role="alert"
            aria-live="assertive"
          >
            {locked
              ? `Too many attempts. Try again in ${formatWait(waitSeconds)}.`
              : (error ?? "Enter your PIN")}
          </p>
        </div>
        <PinPad
          label="PIN"
          value={pin}
          onChange={(v) => {
            setPin(v);
            if (error && !locked) setError(null);
          }}
          onSubmit={(value) => {
            if (!asking || autoLength === null) void submit(value);
          }}
          autoSubmitLength={autoLength}
          disabled={busy || locked}
          errorKey={errorKey}
        />
      </section>
    </main>
  );
}
