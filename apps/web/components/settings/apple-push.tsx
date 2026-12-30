"use client";

import type { zApplePushStatus } from "@stellar/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import type { z } from "zod";
import { TextArea, TextField } from "@/components/ui/field";
import { Key } from "@/components/ui/key";
import { Sheet } from "@/components/ui/sheet";
import { api, ApiRequestError } from "@/lib/client/api";
import { askFirst } from "@/lib/client/ask-first";
import { useReady } from "@/lib/client/data/hooks";
import { failed, said } from "@/lib/client/messages";
import { Row, Working } from "./parts";

type Status = z.infer<typeof zApplePushStatus>;
const PATH = "/api/v1/push/apple/key";
const KEY = ["apple-push"] as const;

/** The key a native iPhone app gets its notifications with. It is the owner's own, from Apple. */
export function ApplePushRow() {
  const ready = useReady((s) => s.ready);
  const client = useQueryClient();
  const { data } = useQuery({
    queryKey: KEY,
    queryFn: () => api<Status>(PATH),
    enabled: ready,
    staleTime: 60_000,
  });
  const [open, setOpen] = useState(false);
  const [keyId, setKeyId] = useState("");
  const [teamId, setTeamId] = useState("");
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);

  const send = async (
    what: "save" | "remove",
    request: Parameters<typeof api>[1],
    done: string,
  ) => {
    setBusy(what);
    setError(null);
    try {
      client.setQueryData(KEY, await api<Status>(PATH, request));
      said(done);
      setKey("");
      setOpen(false);
    } catch (err) {
      const why = err instanceof ApiRequestError ? err.message : "That was not done. Try again.";
      if (what === "save") setError(why);
      // Its sheet is gone by then.
      else failed(why);
    }
    setBusy(null);
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    void send(
      "save",
      { method: "PUT", body: { key_id: keyId.trim(), team_id: teamId.trim(), key } },
      "The Apple key is saved.",
    );
  };

  const remove = async () => {
    const sure = await askFirst({
      question: "Remove the Apple key?",
      about: "Your iPhone app gets no notifications until there is a new one.",
      verb: "Remove it",
    });
    if (sure) await send("remove", { method: "DELETE" }, "The Apple key is removed.");
  };

  return (
    <>
      <Row
        name="iPhone app"
        about={
          !data?.configured
            ? "A native app needs a push key of your own from Apple."
            : `Key ${data.key_id}${data.from_env ? ", from the environment" : ""}. ${data.devices} ${data.devices === 1 ? "iPhone" : "iPhones"} registered.`
        }
        end={busy === "remove" ? <Working /> : undefined}
        onPress={
          data?.from_env || busy === "remove"
            ? undefined
            : () => {
                setKeyId(data?.key_id ?? "");
                setTeamId(data?.team_id ?? "");
                setError(null);
                setOpen(true);
              }
        }
      />
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title="Apple push key"
        description="In your Apple developer account, under Keys, make one for Apple Push Notifications. It is encrypted on this server and never shown again."
      >
        <form onSubmit={save} className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <TextField
              label="Key id"
              value={keyId}
              onChange={(e) => setKeyId(e.target.value.toUpperCase())}
              maxLength={10}
              mono
              autoCapitalize="characters"
              placeholder="ABC123DEFG"
            />
            <TextField
              label="Team id"
              value={teamId}
              onChange={(e) => setTeamId(e.target.value.toUpperCase())}
              maxLength={10}
              mono
              autoCapitalize="characters"
              placeholder="DEF123GHIJ"
            />
          </div>
          <TextArea
            label="Contents of the .p8 file"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            rows={5}
            mono
            spellCheck={false}
            className="resize-none text-[12px]"
            error={error ?? undefined}
          />
          <div className="flex gap-2.5">
            <Key
              main
              type="submit"
              className="min-w-0 flex-1"
              waits={busy === "save"}
              disabled={keyId.length !== 10 || teamId.length !== 10 || !key.trim()}
            >
              Save it
            </Key>
            {data?.configured && (
              <Key
                className="min-w-0 flex-1"
                disabled={busy !== null}
                onClick={() => {
                  setOpen(false);
                  void remove();
                }}
              >
                Remove it
              </Key>
            )}
          </div>
        </form>
      </Sheet>
    </>
  );
}
