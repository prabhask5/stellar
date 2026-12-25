import type { Metadata } from "next";
import { Link } from "@/components/ui/link";

export const metadata: Metadata = { title: "Not found" };

/** An address that is not a page of the app. */
export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 px-safe pb-safe pt-safe text-center">
      <h1 className="text-title2">There is nothing here</h1>
      <p className="max-w-[320px] text-subhead text-fg-2">
        This address doesn&rsquo;t lead to a page. Everything of yours is where you left it.
      </p>
      <Link
        href="/"
        className="mt-3 flex h-11 items-center rounded-button bg-accent px-5 font-semibold text-accent-ink"
      >
        Go home
      </Link>
    </main>
  );
}
