import { type Database, REALTIME_TABLES } from "@stellar/db";
import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { ownerAccessToken } from "./api-tokens";
import { requireConfig } from "./config";
import type { LiveDeps } from "./live";
import { presentDevices } from "../presence";
import { adminClient } from "./supabase";

/** Their deletions cannot be filtered by owner, so they are only a reason to look. */
const HARD_DELETES = [
  "sp_routines",
  "sp_routine_logs",
  "sp_block_list_sites",
  "sp_quotes",
  "sp_events",
];
const FIRST_WAIT_MS = 1_000;
const LONGEST_WAIT_MS = 30_000;
/** Lost for longer than this, it no longer knows who is here. */
const FORGET_MS = 10_000;

type Change = { commit_timestamp?: string };

/** The database's side of `GET /live`: its one Realtime subscription, and the cursor. */
export const liveDeps = (): LiveDeps => ({
  async read() {
    const { data, error } = await adminClient().rpc("sp_live", {
      p_user: requireConfig().ownerUserId,
    });
    if (error) throw new Error(error.message);
    return data as unknown as { server_time: string; mark: string };
  },

  listen(on) {
    let stopped = false;
    let wait = FIRST_WAIT_MS;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let db: SupabaseClient<Database> | null = null;
    let forget: ReturnType<typeof setTimeout> | undefined;
    /** Joined, so that it can say who listens here. */
    let joined: RealtimeChannel | null = null;
    let devices: readonly string[] = [];
    const self = `live:${randomUUID()}`;

    const say = () => {
      if (!joined) return;
      void (devices.length ? joined.track({ devices, kind: "live" }) : joined.untrack()).catch(
        () => {},
      );
    };

    const close = () => {
      const was = db;
      db = joined = null;
      if (was) void was.removeAllChannels().finally(() => was.realtime.disconnect());
    };
    const later = () => {
      if (stopped || !db) return;
      close();
      forget ??= setTimeout(() => on.here([]), FORGET_MS);
      retry = setTimeout(() => void open(), wait);
      wait = Math.min(wait * 2, LONGEST_WAIT_MS);
    };

    async function open(): Promise<void> {
      const config = requireConfig();
      // Asked again with every heartbeat, so the channel always has an access token that is good.
      const mine = createClient<Database>(config.supabaseUrl, config.supabaseAnonKey, {
        accessToken: () => ownerAccessToken(requireConfig()),
      });
      db = mine;
      /** Of the attempt that is on, not of one that was given up. */
      const current = () => !stopped && db === mine;
      try {
        await mine.realtime.setAuth();
      } catch {
        if (current()) later();
        return;
      }
      if (!current()) return;
      // The web app's own channel, where its devices say that they are here.
      let channel = mine.channel(`sp:${config.ownerUserId}`, {
        config: { presence: { key: self } },
      });
      const here = () =>
        on.here(
          Object.entries(channel.presenceState<{ device?: string; devices?: string[] }>())
            .filter(([key]) => key !== self)
            .flatMap(([, metas]) => metas.flatMap((meta) => presentDevices(meta))),
        );
      for (const table of REALTIME_TABLES)
        channel = channel.on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table,
            filter: `user_id=eq.${config.ownerUserId}`,
          },
          (change: Change) => {
            const at = Date.parse(change.commit_timestamp ?? "");
            // Some versions say it to the second only, which is too early to tell anything.
            if (current()) on.change(at % 1000 ? at : null);
          },
        );
      for (const table of HARD_DELETES)
        channel = channel.on(
          "postgres_changes",
          { event: "DELETE", schema: "public", table },
          () => current() && on.look(),
        );
      channel
        .on("presence", { event: "sync" }, () => {
          if (!current()) return;
          clearTimeout(forget);
          forget = undefined;
          here();
        })
        // Joined is not listening yet: the database's feed says for itself when it is there.
        .on("system", {}, (said: { extension?: string; status?: string }) => {
          if (!current() || said.extension !== "postgres_changes") return;
          if (said.status !== "ok") return later();
          wait = FIRST_WAIT_MS;
          on.up();
        })
        .subscribe((status) => {
          if (!current()) return;
          if (status !== "SUBSCRIBED") return later();
          joined = channel;
          say();
        });
    }
    void open();
    return {
      tell(now) {
        devices = now;
        say();
      },
      stop() {
        stopped = true;
        clearTimeout(retry);
        clearTimeout(forget);
        close();
      },
    };
  },
});
