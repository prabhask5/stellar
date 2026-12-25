"use client";

import NextLink from "next/link";
import type { ComponentProps } from "react";
import { useHref } from "@/lib/client/path";

/** A link to a page of the app. In the demo it stays in the demo. */
export function Link({
  href,
  ...rest
}: Omit<ComponentProps<typeof NextLink>, "href"> & { href: string }) {
  return <NextLink href={useHref()(href)} {...rest} />;
}
