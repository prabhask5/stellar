import { Link } from "@/components/ui/link";
import { Picture } from "@/components/ui/picture";

/** An address that is not a page of the app. */
export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-safe pb-[22dvh] pt-safe text-center">
      <Picture of="lost" />
      <h1 className="mt-2 text-title2">There is nothing here</h1>
      <p className="mt-3 max-w-[320px] text-subhead text-fg-2">
        This address doesn&rsquo;t lead to a page. Everything of yours is where you left it.
      </p>
      <Link
        href="/"
        className="mt-6 flex h-11 items-center rounded-button bg-accent px-5 font-semibold text-accent-ink"
      >
        Go home
      </Link>
    </main>
  );
}
