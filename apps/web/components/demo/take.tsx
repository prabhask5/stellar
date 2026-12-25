"use client";

import { Fragment, type ReactNode } from "react";
import { useUi } from "@/lib/client/ui-store";

/** What is in it is made anew for every scene of the demo; otherwise this is nothing. */
export function Take({ children }: { children: ReactNode }) {
  return <Fragment key={useUi((s) => s.take)}>{children}</Fragment>;
}
