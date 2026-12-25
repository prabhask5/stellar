import type { Metadata } from "next";
import type { ReactNode } from "react";
import { installable } from "@/lib/page-metadata";

/**
 * The demo: every page of the app again, under `/demo`. The files below only say which page is
 * which; what makes them the demo is their address (lib/paths.ts).
 */
export const metadata: Metadata = {
  title: { default: "Stellar Planner demo", template: "%s · Stellar Planner demo" },
  description: "Try Stellar Planner with sample data. Nothing you do is saved.",
  ...installable(true),
};

export default function DemoLayout({ children }: { children: ReactNode }) {
  return children;
}
