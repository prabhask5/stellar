"use client";

import type { ApiToken, ApiTokenCreated } from "@stellar/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm";
import { inputClass } from "@/components/ui/field";
import { GroupedList } from "@/components/ui/grouped-list";
import { CheckIcon, CopyIcon, TrashIcon } from "@/components/ui/icons";
import { api, ApiRequestError } from "@/lib/client/api";
import { keys } from "@/lib/client/cache";
import { useMinute, useReady } from "@/lib/client/data/hooks";
import { toast, toastError } from "@/lib/client/toast";
import { relativeTime, Section } from "./parts";

const PATH = "/api/v1/tokens";
interface TokenList {
  data: ApiToken[];
}

/** "Just now" in the middle of a line. */
const lower = (text: string) => text.replace(/^(Just|Yesterday)/, (w) => w.toLowerCase());

/** The new token, which is only ever here. */
function Made({ made, onDone }: { made: ApiTokenCreated; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const code = useRef<HTMLElement>(null);
  useEffect(() => {
    card.current?.focus({ preventScroll: true });
    card.current?.scrollIntoView({ block: "nearest" });
  }, [made.id]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(made.token);
      setCopied(true);
    } catch {
      // No clipboard without https: it is selected, to be copied by hand.
      if (code.current) getSelection()?.selectAllChildren(code.current);
      toast("Selected. Copy it from here.");
    }
  };

  return (
    <div
      ref={card}
      tabIndex={-1}
      role="group"
      aria-label={`The token for ${made.name}`}
      className="glass wash-gold animate-fade-up scroll-mb-[calc(var(--tabbar-h)+var(--tabbar-bottom)+14px)] rounded-list p-4 outline-none md:scroll-mb-6"
    >
      <p className="text-headline text-fg">{made.name}</p>
      <p className="mt-0.5 text-footnote text-fg-2">Copy it now. It is shown only this once.</p>
      <code
        ref={code}
        className="mt-3 block select-all break-all rounded-button bg-[rgba(10,8,28,0.5)] px-[15px] py-3 font-mono text-[14px] leading-[1.6] text-accent shadow-[inset_0_0_0_1px_var(--sp-accent-line)]"
      >
        {made.token}
      </code>
      <div className="mt-3 flex gap-2">
        <Button
          variant="primary"
          onClick={copy}
          icon={copied ? <CheckIcon size={18} /> : <CopyIcon size={18} />}
        >
          {copied ? "Copied" : "Copy token"}
        </Button>
        <Button variant="secondary" onClick={onDone}>
          Done
        </Button>
      </div>
    </div>
  );
}

/** What an iPhone app, a Shortcut or another program of the owner's calls the API with. */
export function TokensSection() {
  const ready = useReady((s) => s.ready);
  const client = useQueryClient();
  const now = useMinute();
  const { data } = useQuery({
    queryKey: keys.apiTokens,
    queryFn: () => api<TokenList>(PATH),
    enabled: ready,
    staleTime: 15_000,
  });
  const [name, setName] = useState("");
  const [made, setMade] = useState<ApiTokenCreated | null>(null);
  const [busy, setBusy] = useState(false);
  const [revoking, setRevoking] = useState<ApiToken | null>(null);
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);

  const put = (change: (tokens: ApiToken[]) => ApiToken[]) =>
    client.setQueryData<TokenList>(keys.apiTokens, (was) => ({ data: change(was?.data ?? []) }));

  const make = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const created = await api<ApiTokenCreated>(PATH, { body: { name: name.trim() } });
      // The list is kept on this device, and the token itself must not be.
      const { token: _, ...row } = created;
      put((tokens) => [...tokens.filter((t) => t.id !== row.id), row]);
      setMade(created);
      setName("");
    } catch (err) {
      toastError(err instanceof ApiRequestError ? err.message : "The token could not be made.");
    }
    setBusy(false);
  };

  const revoke = async (token: ApiToken) => {
    try {
      await api(`${PATH}/${token.id}`, { method: "DELETE" });
    } catch (err) {
      // Revoked on another device already: that is what was wanted.
      if (!(err instanceof ApiRequestError && err.code === "not_found")) {
        toastError(
          err instanceof ApiRequestError ? err.message : "The token could not be revoked.",
        );
        return;
      }
    }
    put((tokens) => tokens.filter((t) => t.id !== token.id));
    if (made?.id === token.id) setMade(null);
    toast(`Revoked ${token.name}`, { tone: "success" });
  };

  return (
    <Section
      id="tokens"
      title="API tokens"
      description="For an iPhone app, a Shortcut or another program of yours. Give each its own: it can read and change everything in your planner, but not your PIN, your other devices or the connection."
    >
      <GroupedList data-testid="api-tokens">
        {data?.data.map((t) => (
          <div key={t.id} className="flex min-h-[60px] items-center gap-3 py-2 pl-4 pr-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-fg">{t.name}</p>
              <p className="mt-0.5 truncate text-footnote text-fg-2">
                <span className="font-mono text-[12px]">{t.hint}…</span>
                {" · "}
                {t.last_used_at
                  ? `used ${lower(relativeTime(t.last_used_at, now || undefined))}`
                  : "never used"}
              </p>
            </div>
            <IconButton label={`Revoke ${t.name}`} variant="plain" onClick={() => setRevoking(t)}>
              <TrashIcon size={18} />
            </IconButton>
          </div>
        ))}
        <form onSubmit={make} className="flex items-center gap-2 p-3">
          <label htmlFor="token-name" className="sr-only">
            What the new token is for
          </label>
          <input
            id="token-name"
            autoComplete="off"
            enterKeyHint="done"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={120}
            placeholder="What is it for?"
            className={`${inputClass} min-w-0 flex-1`}
          />
          <Button type="submit" variant="tinted" loading={busy} disabled={!name.trim()}>
            Make a token
          </Button>
        </form>
      </GroupedList>
      {made && <Made key={made.id} made={made} onDone={() => setMade(null)} />}
      <p className="px-1 text-footnote text-fg-2">
        Send it as <code className="text-fg">Authorization: Bearer …</code> to{" "}
        <span className="select-all break-all text-fg">{origin}/api/v1</span>. What you can ask for
        is in the{" "}
        <a href="/api/v1/openapi.json" className="text-accent underline underline-offset-2">
          OpenAPI document
        </a>
        . An iPhone app needs only this address and its token. Revoked, it leaves your devices, too.
      </p>
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(o) => !o && setRevoking(null)}
        title={`Revoke ${revoking?.name ?? "this token"}?`}
        body="Whatever uses it is shut out at once. This can't be undone, but you can make a new one."
        confirmLabel="Revoke"
        onConfirm={() => revoking && void revoke(revoking)}
      />
    </Section>
  );
}
