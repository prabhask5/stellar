"use client";

import { Orbiting } from "@stellar/ui-tokens/orbiting";
import { useEffect, useState } from "react";
import { cx } from "@/components/ui/cx";
import { DownloadIcon } from "@/components/ui/icons-more";
import { here } from "@/lib/client/demo";
import { keyClass } from "@/components/ui/key";
import { Note, Say } from "./parts";

const PACKAGES = [
  {
    id: "chrome",
    name: "Chrome, Edge, Brave, Arc",
    store: "Chrome Web Store",
    storeUrl:
      "https://chromewebstore.google.com/detail/stellar-focus/bbmpcnffjjmnjedignkaocpifhiaoemf",
    file: "/extension/stellar-focus-chrome.zip",
    steps: [
      "Unzip the download.",
      "Open chrome://extensions and turn on Developer mode.",
      "Choose “Load unpacked” and pick the unzipped folder.",
    ],
  },
  {
    id: "firefox",
    name: "Firefox",
    store: "Firefox Add-ons",
    storeUrl: "https://addons.mozilla.org/en-US/firefox/addon/stellar-focus/",
    file: "/extension/stellar-focus-firefox.zip",
    steps: [
      "Open about:debugging and choose “This Firefox”.",
      "Choose “Load Temporary Add-on” and pick the zip.",
      "It stays until Firefox restarts. The store version installs for good.",
    ],
  },
] as const;

/**
 * Where to get the browser extension: its store page first, and for self-hosters the
 * packages this app serves (built with it, so they always match the server), with install steps.
 */
export function Extension() {
  const [available, setAvailable] = useState<Record<string, boolean>>({});
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
    let cancelled = false;
    void Promise.all(
      PACKAGES.map(async (p) => {
        try {
          const res = await fetch(here(p.file), { method: "HEAD", cache: "no-store" });
          return [p.id, res.ok] as const;
        } catch {
          return [p.id, false] as const;
        }
      }),
    ).then((entries) => {
      if (!cancelled) setAvailable(Object.fromEntries(entries));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <Say>
        Stellar Focus shows the same timer in your browser, and blocks distracting sites while a
        focus phase runs. It stays in sync with every other device.
      </Say>
      {PACKAGES.map((p) => (
        <section key={p.id} className="glass mb-3.5 rounded-list p-4" aria-label={p.name}>
          <h2 className="text-[16px] font-semibold leading-[21px]">{p.name}</h2>
          <div className="mt-3 grid grid-cols-2 gap-2.5 max-[359px]:grid-cols-1">
            <a
              href={p.storeUrl}
              target="_blank"
              rel="noreferrer"
              className={cx(keyClass({}), "!h-11 !px-2 !text-[14px]")}
            >
              {p.store}
            </a>
            {available[p.id] === false ? (
              <span className="grid h-11 place-items-center text-[13.5px] text-fg-2">
                Not in this build
              </span>
            ) : (
              <a
                href={available[p.id] ? here(p.file) : undefined}
                download
                aria-disabled={available[p.id] === undefined || undefined}
                className={cx(
                  keyClass({}),
                  "!h-11 !px-2 !text-[14px]",
                  available[p.id] === undefined && "sp-waits pointer-events-none !opacity-100",
                )}
              >
                <DownloadIcon size={17} />
                Download zip
                {available[p.id] === undefined && <Orbiting />}
              </a>
            )}
          </div>
          <p className="mt-3 text-[13.5px] leading-[19px] text-fg-2">
            The zip is the copy that came with this server:
          </p>
          <ol className="mt-1 list-decimal space-y-1 pl-5 text-[13.5px] leading-[19px] text-fg-2">
            {p.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </section>
      ))}
      <Note>
        Then open it, and enter your passcode and this address:{" "}
        <span className="select-all break-all text-fg">{origin}</span>
      </Note>
    </>
  );
}
