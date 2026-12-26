"use client";

/**
 * The browser extension's own pages, as they were built, in a frame. There is no browser around
 * them to keep their state and answer them, so this does it: `window.stellarExtension` is what
 * apps/extension/scripts/stand-in.js makes a `browser` of. The timer is the demo's own, so the
 * popup and the Focus page are in step.
 */
import { isBlockingActive } from "@stellar/shared";
import { useEffect, useRef, useState } from "react";
import { type FocusCache, getRows, keys, queryClient } from "@/lib/client/cache";
import { timerAction } from "@/lib/client/data/focus";
import { here } from "@/lib/client/demo";
import { answer } from "@/lib/client/demo-server";

export type LinkStatus = "connected" | "offline" | "needs_pin" | "disconnected";

export interface ExtensionProps {
  page: "popup" | "blocked";
  status?: LinkStatus;
  /** Whether it has ever fetched the timer. */
  fetched?: boolean;
}

interface Message {
  type: "connected" | "disconnect" | "resync" | "timer";
  action?: Parameters<typeof timerAction>[0];
}
type Listener = (changes: Record<string, unknown>, area: "local") => void;
interface Owner {
  storage: Record<string, unknown>;
  listeners: Set<Listener>;
  store(change: Record<string, unknown>): void;
  send(message: Message): Promise<{ ok: boolean; error: string | null }>;
  fetch(url: string, init?: RequestInit): Promise<Response>;
}
declare global {
  interface Window {
    stellarExtension?: Owner;
  }
}

function snapshot() {
  const focus = queryClient.getQueryData<FocusCache>(keys.focus);
  if (!focus) return undefined;
  const on = new Set(focus.settings.active_block_list_ids);
  return {
    ...focus,
    blocking: {
      active: isBlockingActive(focus.state),
      lists: getRows("sp_block_lists")
        .filter((l) => on.has(l.id))
        .map(({ id, name, emoji }) => ({ id, name, emoji })),
      patterns: getRows("sp_block_list_sites")
        .filter((s) => on.has(s.block_list_id))
        .map((s) => s.pattern),
    },
    skewMs: 0,
    fetchedAt: Date.now(),
  };
}

const connection = () => ({
  appUrl: `${window.location.origin}${here("/")}`,
  supabaseUrl: "https://database.example.com",
  supabaseAnonKey: "demo",
  userId: "demo",
  deviceId: "demo-2",
  connectedAt: Date.now() - 40 * 86_400_000,
});

const reply = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
/** Says until when it holds, and opens nothing. */
const pass = () => {
  const part = (value: unknown) => btoa(JSON.stringify(value)).replace(/=+$/, "");
  const exp = Math.floor(Date.now() / 1000) + 86_400;
  return { token: `${part({ alg: "none" })}.${part({ sub: "demo", exp })}.demo`, exp };
};

/** What the extension asks the planner and the database for, answered here. */
async function asked(url: string, init?: RequestInit): Promise<Response> {
  if (url.endsWith("/api/v1/instance")) {
    await answer("/api/health");
    return reply({
      name: "Stellar Planner",
      version: "1.0.0",
      apiVersion: 1,
      configured: true,
      supabaseUrl: "https://database.example.com",
      supabaseAnonKey: "demo",
      pinLength: 6,
    });
  }
  if (url.endsWith("/api/v1/auth/pin")) {
    const res = await answer("/api/v1/auth/pin", init);
    if (!res.ok) return res;
    const { token, exp } = pass();
    const session = {
      access_token: token,
      refresh_token: "demo",
      expires_at: exp,
      user_id: "demo",
    };
    return reply({ session, device_id: "demo-2" });
  }
  return reply({ id: "demo", aud: "authenticated", email: "owner@stellar.local" });
}

function makeOwner({ page, status = "connected", fetched = true }: ExtensionProps): Owner {
  const linked = status !== "disconnected";
  const owner: Owner = {
    storage: {
      "sp.status": status,
      ...(linked ? { "sp.connection": connection() } : {}),
      ...(linked && fetched ? { "sp.snapshot": snapshot() } : {}),
    },
    listeners: new Set(),
    store(change) {
      for (const [name, value] of Object.entries(change)) {
        if (value === undefined) delete owner.storage[name];
        else owner.storage[name] = value;
      }
      for (const listen of owner.listeners) listen(change, "local");
    },
    async send(message) {
      if (message.type === "timer" && message.action) {
        if (owner.storage["sp.status"] === "offline") return { ok: false, error: "offline" };
        return { ok: timerAction(message.action), error: null };
      }
      if (message.type === "disconnect")
        owner.store({
          "sp.connection": undefined,
          "sp.snapshot": undefined,
          "sp.status": "disconnected",
        });
      if (message.type === "connected") owner.store({ "sp.snapshot": snapshot() });
      // The blocked page would go on to the site it was opened for. Here it stays.
      if (page === "blocked") return new Promise(() => {});
      return { ok: true, error: null };
    },
    fetch: asked,
  };
  return owner;
}

const SITE = "youtube.com";

export function Extension(props: ExtensionProps) {
  const [ready, setReady] = useState(false);
  const { page } = props;
  const how = useRef(props);
  useEffect(() => {
    const owner = makeOwner(how.current);
    window.stellarExtension = owner;
    setReady(true);
    const off = queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== "updated" || event.query.queryKey[0] !== keys.focus[0]) return;
      if (owner.storage["sp.snapshot"]) owner.store({ "sp.snapshot": snapshot() });
    });
    return () => {
      off();
      delete window.stellarExtension;
    };
  }, []);
  const file = here(`/extension/pages/${page}.html`);
  return (
    <div
      className={
        page === "popup"
          ? "fixed inset-0 z-[80] grid place-items-center bg-[#070615] pt-14"
          : "fixed inset-0 z-[80] bg-[#070615]"
      }
      data-testid="demo-extension"
    >
      {ready && (
        <iframe
          title={page === "popup" ? "The extension's popup" : "The page shown instead of a site"}
          src={page === "popup" ? file : `${file}?site=${SITE}#https://www.${SITE}/`}
          className={
            page === "popup"
              ? "h-[600px] max-h-[calc(100dvh-72px)] w-[360px] max-w-full rounded-lg border-0 shadow-[0_0_0_1px_var(--sp-separator),0_24px_60px_rgba(0,0,0,0.5)]"
              : "size-full border-0"
          }
        />
      )}
    </div>
  );
}
