import { type Database, REALTIME_TABLES } from "@stellar/db";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { ownerAccessToken } from "./api-tokens";
import { requireConfig } from "./config";
import type { LiveDeps } from "./live";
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

    const close = () => {
      const was = db;
      db = null;
      if (was) void was.removeAllChannels().finally(() => was.realtime.disconnect());
    };
    const later = () => {
      if (stopped || !db) return;
      close();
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
      let channel = mine.channel(`sp-live:${config.ownerUserId}`);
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
        // Joined is not listening yet: the database's feed says for itself when it is there.
        .on("system", {}, (said: { extension?: string; status?: string }) => {
          if (!current() || said.extension !== "postgres_changes") return;
          if (said.status !== "ok") return later();
          wait = FIRST_WAIT_MS;
          on.up();
        })
        .subscribe((status) => {
          if (current() && status !== "SUBSCRIBED") later();
        });
    }
    void open();
    return () => {
      stopped = true;
      clearTimeout(retry);
      close();
    };
  },
});
