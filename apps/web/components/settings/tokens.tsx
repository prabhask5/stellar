"use client";

import type { ApiToken, ApiTokenCreated } from "@stellar/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { inputClass } from "@/components/ui/field";
import { Key } from "@/components/ui/key";
import { RowsSkeleton } from "@/components/ui/skeleton";
import { api, ApiRequestError } from "@/lib/client/api";
import { askFirst } from "@/lib/client/ask-first";
import { keys } from "@/lib/client/cache";
import { isAway } from "@/lib/client/data/away";
import { useReady } from "@/lib/client/data/hooks";
import { rowGoes, useWaits } from "@/lib/client/waits";
import { Copies } from "./copies";
import { dayInWords, Note, Row, Rows, Say } from "./parts";

const PATH = "/api/v1/tokens";
const APP = "iPhone app";
export interface TokenList {
  data: ApiToken[];
}

/** The tokens, as the server has them. */
export function useTokens() {
  const ready = useReady((s) => s.ready);
  return useQuery({
    queryKey: keys.apiTokens,
    queryFn: () => api<TokenList>(PATH),
    enabled: ready,
    staleTime: 15_000,
  });
}

/** The new token, which is only ever here, and beside it all that an app asks for. */
function Made({ made }: { made: ApiTokenCreated }) {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
    card.current?.focus({ preventScroll: true });
  }, []);
  const forApp = made.name === APP;
  return (
    <div
      ref={card}
      tabIndex={-1}
      role="group"
      aria-label="The new token"
      className="glass animate-fade-up mb-3.5 rounded-list p-4 outline-none"
    >
      <p className="text-[16px] font-semibold leading-[21px]">
        For {forApp ? "the iPhone app" : made.name}
      </p>
      <p className="mt-0.5 text-[14px] leading-5 text-fg-2">
        {forApp && "Type both into the app once. "}The token is shown only now.
      </p>
      <Copies name="Address">{window.location.origin}</Copies>
      <Copies name="Token">{made.token}</Copies>
    </div>
  );
}

/** What an iPhone app, a Shortcut or another program of the owner's calls the API with. */
export function Tokens() {
  const client = useQueryClient();
  const tokens = useTokens();
  const { data } = tokens;
  const away = isAway(tokens);
  const [name, setName] = useState("");
  const [made, setMade] = useState<ApiTokenCreated | null>(null);
  const [said, setSaid] = useState("");
  const [waits, under] = useWaits();
  const rows = useRef<HTMLDivElement>(null);

  const put = (change: (tokens: ApiToken[]) => ApiToken[]) =>
    client.setQueryData<TokenList>(keys.apiTokens, (was) => ({ data: change(was?.data ?? []) }));

  const make = async (e: FormEvent) => {
    e.preventDefault();
    if (waits("make")) return;
    setSaid("");
    try {
      const created = await under("make", () =>
        api<ApiTokenCreated>(PATH, { body: { name: name.trim() || APP } }),
      );
      // The list is kept on this device, and the token itself must not be.
      const { token: _, ...row } = created;
      put((tokens) => [...tokens.filter((t) => t.id !== row.id), row]);
      setMade(created);
      setName("");
    } catch (error) {
      setSaid(error instanceof ApiRequestError ? error.message : "The token could not be made.");
    }
  };

  const stop = async (token: ApiToken) => {
    const sure = await askFirst({
      question: `Stop “${token.name}”?`,
      about: "Whatever uses it is shut out at once.",
      verb: "Stop it",
    });
    if (!sure) return;
    await under(token.id, async () => {
      try {
        await api(`${PATH}/${token.id}`, { method: "DELETE" });
      } catch (error) {
        // Stopped on another device already: that is what was wanted.
        if (!(error instanceof ApiRequestError && error.code === "not_found"))
          return setSaid(
            error instanceof ApiRequestError ? error.message : "The token could not be stopped.",
          );
      }
      setSaid("");
      await rowGoes(rows.current?.querySelector(`[data-row="${token.id}"]`), () => {
        put((tokens) => tokens.filter((t) => t.id !== token.id));
        if (made?.id === token.id) setMade(null);
      });
    });
  };

  return (
    <>
      <Say>
        For your iPhone app, a Shortcut or a script. Whoever has one can read and change everything
        in your planner.
      </Say>
      {made && <Made key={made.id} made={made} />}
      {!data && !away && <RowsSkeleton rows={2} />}
      {data && data.data.length > 0 && (
        <div ref={rows} data-testid="api-tokens">
          <Rows label="API tokens">
            {data.data.map((t) => (
              <Row
                key={t.id}
                item
                id={t.id}
                name={t.name}
                about={`${t.hint}…, ${t.last_used_at ? `used ${dayInWords(t.last_used_at)}` : "never used"}`}
                end={
                  <Key
                    small
                    waits={waits(t.id)}
                    aria-label={`Stop it: ${t.name}`}
                    onClick={() => void stop(t)}
                  >
                    Stop it
                  </Key>
                }
              />
            ))}
          </Rows>
        </div>
      )}
      <form onSubmit={make} className="mt-4">
        <label htmlFor="token-name" className="sp-over-sky block text-[15px] font-semibold">
          What is the new one for?
        </label>
        <input
          id="token-name"
          autoComplete="off"
          enterKeyHint="done"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={120}
          placeholder={APP}
          className={`${inputClass} mb-3 mt-1.5 !h-[50px]`}
        />
        <Key main type="submit" waits={waits("make")}>
          Make a token
        </Key>
      </form>
      <Note live>
        {said || (away ? "Your server keeps the tokens, and it can’t be reached just now." : "")}
      </Note>
    </>
  );
}
