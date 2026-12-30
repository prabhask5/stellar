"use client";

import { useRouter } from "next/navigation";
import { Suspense, useEffect, useLayoutEffect, useRef } from "react";
import { ChevronLeftIcon } from "@/components/ui/icons";
import { Key } from "@/components/ui/key";
import { Page, PageHeader } from "@/components/ui/page";
import { Switch } from "@/components/ui/switch";
import { useMounted } from "@/components/ui/use-media";
import { useDeviceList } from "@/lib/client/data/devices";
import { useCollection, useSettings } from "@/lib/client/data/hooks";
import { updateSettings } from "@/lib/client/data/settings";
import { enterDemo, here, isDemo } from "@/lib/client/demo";
import { whenIdle } from "@/lib/client/idle";
import { updateLock } from "@/lib/client/lock";
import { play } from "@/lib/client/motion";
import { useSync } from "@/lib/client/sync-store";
import { useGoing } from "@/lib/client/waits";
import { APP_VERSION } from "@/lib/version";
import { PAGES, preloadPages, type SettingsPage, UP } from "./pages";
import { Row, Rows } from "./parts";
import { AFTER, DEFAULT_AFTER } from "./lock-times";
import { useTokens } from "./tokens";
import { leavePage, listWasAt, openPage, useSettingsPage } from "./where";

/** Settings: a list of pages, in a column of its own beside a computer's sidebar. */
export function Settings() {
  const page = useSettingsPage();
  const column = useRef<HTMLDivElement>(null);
  const was = useRef<SettingsPage | null | undefined>(undefined);
  // Each page is there before it is asked for.
  useEffect(() => whenIdle(preloadPages), []);
  // Deeper comes in from the right, the way back from the left.
  useLayoutEffect(() => {
    const before = was.current;
    was.current = page;
    if (before === undefined || before === page) return;
    const deeper = page !== null && UP[before as SettingsPage] !== page;
    window.scrollTo({ top: page === null ? listWasAt() : 0, behavior: "instant" });
    play(
      column.current,
      [
        { opacity: 0, transform: `translateX(${deeper ? 36 : -36}px)` },
        { opacity: 1, transform: "none" },
      ],
      { duration: 340 },
    );
    column.current?.querySelector<HTMLElement>("[data-page-head]")?.focus({ preventScroll: true });
  }, [page]);
  return (
    <Page>
      <div ref={column} key={page ?? "list"} className="mx-auto w-full max-w-[640px]">
        {page ? <Opened page={page} /> : <List />}
      </div>
    </Page>
  );
}

function Back({ to, onPress }: { to: string; onPress: () => void }) {
  return (
    <button
      type="button"
      data-testid="way-back"
      onClick={onPress}
      className="sp-over-sky -ml-1.5 -mt-3 flex h-11 items-center gap-1 pr-3 text-[16px] font-semibold text-fg active:opacity-60"
    >
      <ChevronLeftIcon size={20} />
      {to}
    </button>
  );
}

function Opened({ page }: { page: SettingsPage }) {
  const { title, body } = PAGES[page];
  const Body = body.Component;
  const up = UP[page] ?? null;
  return (
    <>
      <Back to={up ? PAGES[up].title : "Settings"} onPress={() => leavePage(up)} />
      {page !== "new-passcode" && <PageHeader title={title} className="!mb-2" />}
      <Suspense fallback={<div className="glass mt-3 h-[220px] rounded-list" aria-hidden="true" />}>
        <Body />
      </Suspense>
    </>
  );
}

const lockWords = (minutes: number | null | undefined): string => {
  if (minutes === undefined) return "Asks for your passcode when you come back";
  if (minutes === null) return "Off. This planner opens without asking.";
  return minutes === 0
    ? "Asks for your passcode every time you come back."
    : `Asks for your passcode after ${AFTER.find(([m]) => m === minutes)?.[1].toLowerCase() ?? `${minutes} minutes`} away.`;
};

function List() {
  const settings = useSettings();
  const mounted = useMounted();
  const devices = useDeviceList().data?.data.length;
  const { rows: quotes } = useCollection("sp_quotes");
  const kept = useSync((s) => s.refused + s.twice);
  const router = useRouter();
  const [going, go] = useGoing();
  const tokens = useTokens().data?.data.length;
  const mine = quotes.filter((q) => !q.is_builtin).length;
  const after = settings?.lock_after_minutes;
  const link = (id: SettingsPage, about: string = PAGES[id].about) => (
    <Row key={id} name={PAGES[id].title} about={about} onPress={() => openPage(id)} />
  );
  return (
    <>
      <Back to="Universe" onPress={() => router.push(here("/"))} />
      <PageHeader title="Settings" className="!mb-3" />
      <Rows>
        {link("sky")}
        {link("general")}
        {link("notifications")}
        {link("extension")}
        <Row
          name="Lock"
          about={lockWords(settings ? after : undefined)}
          htmlFor="set-lock"
          end={
            <Switch
              id="set-lock"
              label="Lock"
              checked={after !== null && after !== undefined}
              disabled={!settings}
              onChange={(on) => {
                const lock_after_minutes = on ? DEFAULT_AFTER : null;
                updateLock({ after: lock_after_minutes });
                updateSettings({ lock_after_minutes });
              }}
            />
          }
        />
        {link("passcode")}
        {link(
          "devices",
          mounted && devices
            ? devices === 1
              ? "Only this one"
              : `This one and ${devices - 1} ${devices === 2 ? "other" : "others"}`
            : undefined,
        )}
        {link("tokens", tokens ? `${tokens} in use` : undefined)}
        {link("connection")}
        {mounted && kept > 0 && link("kept")}
        {link("data")}
        {link("quotes", mine ? `${mine} of your own` : undefined)}
        <Row
          name="Demo mode"
          about="Invented things, to show somebody."
          end={
            <Key small waits={going} onClick={() => (isDemo() ? enterDemo() : go(enterDemo))}>
              Open
            </Key>
          }
        />
        {link("about", `Version ${APP_VERSION}, API`)}
      </Rows>
    </>
  );
}
