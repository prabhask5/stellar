"use client";

import type { GoalList } from "@stellar/db";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";
import { Link } from "@/components/ui/link";
import { GearIcon } from "@/components/ui/icons";
import { Page, PageHeader } from "@/components/ui/page";
import { useMounted } from "@/components/ui/use-media";
import { closedList, openedList } from "@/lib/client/back";
import { useCollection } from "@/lib/client/data/hooks";
import { QuoteCard, TimeProgressCard } from "./cards";
import { UpcomingEvents } from "./events";
import { GoalListSheet } from "./goal-list-detail";
import { GoalListsGrid } from "./goal-lists";

export function GoalsPage() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const mounted = useMounted();
  const { rows: lists, loading } = useCollection("sp_goal_lists");
  const goals = useCollection("sp_goals");
  const sorted = useMemo(() => [...lists].sort((a, b) => a.sort_order - b.sort_order), [lists]);
  const listId = params.get("list");
  const index = sorted.findIndex((l) => l.id === listId);
  const open = index >= 0 ? sorted[index]! : null;

  const openList = useCallback(
    (list: GoalList) => {
      openedList(`?list=${list.id}`);
      router.push(`${pathname}?list=${list.id}`, { scroll: false });
    },
    [router, pathname],
  );
  const close = useCallback(() => {
    // The system's own back gesture may already have left this screen.
    if (new URLSearchParams(window.location.search).has("list") && !closedList())
      router.replace(pathname, { scroll: false });
  }, [router, pathname]);

  return (
    <Page waiting={!mounted || loading || goals.loading}>
      <PageHeader
        title="Goals"
        actions={
          <Link
            href="/settings"
            aria-label="Settings"
            data-arrive
            className="bubble grid size-11 place-items-center rounded-full text-fg transition-transform duration-100 active:scale-95 md:hidden"
          >
            <GearIcon size={20} />
          </Link>
        }
      />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <QuoteCard />
        <TimeProgressCard />
      </div>
      <div className="mt-[26px]">
        <UpcomingEvents />
      </div>
      <div className="mt-[26px]">
        <GoalListsGrid onOpen={openList} />
      </div>
      <GoalListSheet list={open} index={index} goals={goals.rows} onClose={close} />
    </Page>
  );
}
