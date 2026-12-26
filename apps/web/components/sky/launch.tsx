"use client";

import { isDemoPath, demoPath } from "@/lib/paths";
import splash from "@/lib/splash.generated.json";
import { usePathname } from "next/navigation";

const NOTHING = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";

/**
 * The picture that iOS shows while the installed app starts, once more, as the first thing the
 * app paints. The galaxy is drawn over it from the same place, and flies on from there: what
 * was a still comes alive, with no gap between. Nowhere else is there a picture to take over
 * from, and nothing is loaded.
 */
export function LaunchPicture() {
  const demo = isDemoPath(usePathname());
  return (
    <picture>
      {splash.map((s) => (
        <source
          key={s.url}
          media={`(display-mode: standalone) and ${s.media}`}
          srcSet={demo ? demoPath(s.url) : s.url}
        />
      ))}
      {/* The very file iOS has: nothing may be made of it on the way. */}
      <img src={NOTHING} alt="" className="sp-launch" decoding="sync" fetchPriority="high" />
    </picture>
  );
}
