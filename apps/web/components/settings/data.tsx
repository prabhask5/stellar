"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { DownloadIcon, UploadIcon } from "@/components/ui/icons-more";
import { Key } from "@/components/ui/key";
import { api, ApiRequestError } from "@/lib/client/api";
import { askFirst } from "@/lib/client/ask-first";
import { currentToday } from "@/lib/client/data/core";
import { ask } from "@/lib/client/demo";
import { failed, said } from "@/lib/client/messages";
import { Row, Rows, Say } from "./parts";

/** What the file says it is. Older than the app's name, and kept so that old files still come in. */
const FORMAT = "stellar-planner-export";

export function Data() {
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"out" | "in" | null>(null);

  const takeOut = async () => {
    setBusy("out");
    try {
      const res = await ask("/api/v1/export", { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) throw new Error("export failed");
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `stellar-${currentToday()}.json`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      said("Export saved.");
    } catch {
      failed("The export could not be made. Try again.");
    }
    setBusy(null);
  };

  const bringIn = async (file: File | undefined) => {
    if (input.current) input.current.value = "";
    if (!file) return;
    let body: { format?: string } | null = null;
    // A large one takes a moment to read, too.
    setBusy("in");
    try {
      body = JSON.parse(await file.text()) as { format?: string };
    } catch {
      // Not even JSON.
    }
    setBusy(null);
    if (body?.format !== FORMAT) return failed("That file is not a Stellar export.");
    const sure = await askFirst({
      question: "Bring this file in?",
      about: `“${file.name}” is merged into your planner. What is there already is updated, and nothing is removed.`,
      verb: "Bring it in",
      harmless: true,
    });
    if (!sure) return;
    setBusy("in");
    try {
      const { imported } = await api<{ imported: Record<string, number> }>("/api/v1/import", {
        body,
      });
      const total = Object.values(imported ?? {}).reduce((a, b) => a + b, 0);
      await client.invalidateQueries();
      said(total === 0 ? "Nothing in it was new." : `${total.toLocaleString("en-US")} came in.`);
    } catch (error) {
      failed(error instanceof ApiRequestError ? error.message : "The file could not be read.");
    }
    setBusy(null);
  };

  return (
    <>
      <Say>
        Your planner lives in your own database. The file has everything: tasks, goals, events,
        routines and their history, focus sessions, block lists, quotes and your settings.
      </Say>
      <Rows>
        <Row
          name="Take it out"
          about="Everything, as one JSON file"
          end={
            <Key
              small
              icon={<DownloadIcon size={17} />}
              waits={busy === "out"}
              disabled={busy === "in"}
              onClick={takeOut}
            >
              Export
            </Key>
          }
        />
        <Row
          name="Bring it in"
          about="Merges a Stellar export into this planner"
          end={
            <>
              <input
                ref={input}
                type="file"
                accept="application/json,.json"
                className="sr-only"
                tabIndex={-1}
                aria-label="Import file"
                onChange={(e) => void bringIn(e.target.files?.[0])}
              />
              <Key
                small
                icon={<UploadIcon size={17} />}
                waits={busy === "in"}
                disabled={busy === "out"}
                onClick={() => input.current?.click()}
              >
                Import
              </Key>
            </>
          }
        />
      </Rows>
    </>
  );
}
