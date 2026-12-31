"use client";

/**
 * The browser around the page, for as long as a journey is about the extension in it: a bar with
 * the address and the extension's own icon, and under it the extension's own pages, as they were
 * built, in a frame. There is no browser there to keep their state and answer them, so this does it: `window.stellarExtension` is what
 * apps/extension/scripts/stand-in.js makes a `browser` of. The timer is the demo's own, so the
 * popup and the Focus page are in step.
 */
import { isBlockingActive } from "@stellar/shared";
import { drawIcon, type Icon } from "@stellar/ui-tokens/toolbar-icon";
import { useEffect, useRef, useState } from "react";
import { play, SPRING } from "@/lib/client/motion";
import { type FocusCache, getRows, keys, queryClient } from "@/lib/client/cache";
import { timerAction } from "@/lib/client/data/focus";
import { here } from "@/lib/client/demo";
import { answer } from "@/lib/client/demo-server";

export interface Browser {
  /** What its address bar says. */
  address: string;
  /** Not connected yet, when it is opened. */
  fresh?: boolean;
  /** The extension has put its own page in the place of that address. */
  blocked?: boolean;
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
  /** The journey's clock, for what moves in the frame. */
  clock: Window;
}
declare global {
  interface Window {
    stellarExtension?: Owner;
  }
}

function snapshot() {
  const focus = queryClient.getQueryData<FocusCache>(keys.focus);
  if (!focus) return undefined;
  const { focus_list_on, nuclear_list_on } = focus.settings;
  const sites = getRows("sp_blocked_sites");
  const [focusing, always] = (["focus", "nuclear"] as const).map((list) =>
    sites.filter((s) => s.list === list).map((s) => s.pattern),
  ) as [string[], string[]];
  return {
    ...focus,
    blocking: {
      active: isBlockingActive(focus.state),
      patterns: focus_list_on ? focusing : [],
      always: nuclear_list_on ? always : [],
      counts: { focus: focusing.length, nuclear: always.length },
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
    const said = (await (await answer("/api/v1/instance")).json()) as object;
    return reply({
      ...said,
      configured: true,
      supabaseUrl: "https://database.example.com",
      supabaseAnonKey: "demo",
    });
  }
  if (url.endsWith("/api/v1/auth/passcode")) {
    const res = await answer("/api/v1/auth/passcode", init);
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

function makeOwner(fresh: boolean, blocked: () => boolean): Owner {
  const owner: Owner = {
    clock: window,
    storage: fresh
      ? { "sp.status": "disconnected" }
      : { "sp.status": "connected", "sp.connection": connection(), "sp.snapshot": snapshot() },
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
      if (blocked()) return new Promise(() => {});
      return { ok: true, error: null };
    },
    fetch: asked,
  };
  return owner;
}

/** What the icon in the toolbar says of the timer, as the extension has it. */
function iconOf(storage: Record<string, unknown>): Pick<Icon, "kind" | "left"> {
  if (storage["sp.status"] === "disconnected") return { kind: "off", left: 1 };
  const state = (storage["sp.snapshot"] as FocusCache | undefined)?.state;
  if (!state || (state.status !== "running" && state.status !== "paused"))
    return { kind: "ready", left: 1 };
  const total = Number(state.phase_total_ms) || 1;
  const left =
    state.status === "paused"
      ? Number(state.paused_remaining_ms)
      : Date.parse(state.phase_ends_at ?? "") - Date.now();
  return {
    kind: state.phase === "focus" ? "focus" : "break",
    left: Math.max(0, Math.min(1, left / total)),
  };
}

function ToolbarIcon() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const draw = () => {
      const canvas = ref.current;
      const pen = canvas?.getContext("2d");
      const owner = window.stellarExtension;
      if (canvas && pen && owner) {
        canvas.width = canvas.height = Math.round(20 * window.devicePixelRatio);
        drawIcon(pen, iconOf(owner.storage), canvas.width);
      }
      timer = setTimeout(draw, 500);
    };
    draw();
    return () => clearTimeout(timer);
  }, []);
  return <canvas ref={ref} className="size-5" aria-hidden="true" />;
}

export function BrowserView({ how }: { how: Browser }) {
  const [ready, setReady] = useState(false);
  const [popup, setPopup] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const first = useRef(how.fresh ?? false);
  const blocked = useRef(false);
  useEffect(() => {
    blocked.current = how.blocked ?? false;
  }, [how.blocked]);
  useEffect(() => {
    const owner = makeOwner(first.current, () => blocked.current);
    window.stellarExtension = owner;
    setReady(true);
    play(bar.current, [{ transform: "translateY(-100%)" }, {}], { duration: 420, easing: SPRING });
    const off = queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== "updated") return;
      const [table] = event.query.queryKey;
      if (table !== keys.focus[0] && table !== "sp_blocked_sites") return;
      if (owner.storage["sp.snapshot"]) owner.store({ "sp.snapshot": snapshot() });
    });
    return () => {
      off();
      delete window.stellarExtension;
    };
  }, []);
  const site = how.address.replace(/^www\./, "").replace(/\/.*/, "");
  return (
    <div className="demo-browser">
      {how.blocked && ready && (
        <iframe
          title="The page shown instead of a site"
          src={`${here("/extension/pages/blocked.html")}?site=${site}#https://${how.address}`}
          className="blocked"
        />
      )}
      <div ref={bar} className="toolbar">
        <span className="address">{how.address}</span>
        <button
          type="button"
          aria-label="Stellar Focus, in the toolbar"
          aria-expanded={popup}
          onClick={() => setPopup((is) => !is)}
        >
          {ready && <ToolbarIcon />}
        </button>
      </div>
      {popup && ready && (
        <iframe
          title="The extension's popup"
          src={here("/extension/pages/popup.html")}
          className="popup"
        />
      )}
    </div>
  );
}
