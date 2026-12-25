"use client";

import { usePathname } from "next/navigation";
import { demoPath, isDemoPath, plainPath } from "@/lib/paths";

/** Where the app is, by its own names: `/tasks`, in the demo too. */
export const usePath = (): string => plainPath(usePathname());

/** True in demo mode, on the server too: the address says so. */
export const useDemo = (): boolean => isDemoPath(usePathname());

/** Turns a path of the app into the one to go to from here. */
export function useHref(): (path: string) => string {
  return useDemo() ? demoPath : (path) => path;
}
