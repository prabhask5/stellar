"use client";

import type { zApplePushStatus } from "@stellar/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { TextArea, TextField } from "@/components/ui/field";
import { ListRow } from "@/components/ui/grouped-list";
import { ChevronRightIcon } from "@/components/ui/icons";
import { Sheet } from "@/components/ui/sheet";
import { api, ApiRequestError } from "@/lib/client/api";
import { useReady } from "@/lib/client/data/hooks";
import { toast } from "@/lib/client/toast";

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
  const [busy, setBusy] = useState(false);

  const send = async (request: Parameters<typeof api>[1], done: string) => {
    setBusy(true);
    setError(null);
    try {
      client.setQueryData(KEY, await api<Status>(PATH, request));
      toast(done, { tone: "success" });
      setKey("");
      setOpen(false);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : "The key could not be saved.");
    }
    setBusy(false);
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    void send(
      { method: "PUT", body: { key_id: keyId.trim(), team_id: teamId.trim(), key } },
      "Apple key saved",
    );
  };

  return (
    <>
      <ListRow
        title="iPhone app"
        subtitle={
          !data?.configured
            ? "A native app needs a push key of your own from Apple."
            : `Key ${data.key_id}${data.from_env ? ", from the environment" : ""}. ${data.devices} ${data.devices === 1 ? "iPhone" : "iPhones"} registered.`
        }
        trailing={
          data?.from_env ? undefined : (
            <>
              {data?.configured ? "On" : "Off"}
              <ChevronRightIcon size={16} />
            </>
          )
        }
        onClick={
          data?.from_env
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
          <div className="flex gap-3">
            {data?.configured && (
              <Button
                variant="danger"
                size="lg"
                disabled={busy}
                onClick={() => void send({ method: "DELETE" }, "Apple key removed")}
              >
                Remove
              </Button>
            )}
            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="flex-1"
              loading={busy}
              disabled={keyId.length !== 10 || teamId.length !== 10 || !key.trim()}
            >
              Save
            </Button>
          </div>
        </form>
      </Sheet>
    </>
  );
}
