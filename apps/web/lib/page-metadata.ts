import type { Metadata } from "next";
import { demoPath } from "./paths";
import splash from "./splash.generated.json";

/** The icons and launch pictures of an installed app, for the planner or for its demo. */
export function installable(demo: boolean): Pick<Metadata, "appleWebApp" | "icons" | "other"> {
  const at = (path: string) => (demo ? demoPath(path) : path);
  const tab = (drawing: "day" | "night", scheme: "light" | "dark") => ({
    url: at(`/icons/tab-${drawing}.png`),
    media: `(prefers-color-scheme: ${scheme})`,
    sizes: "96x96",
    type: "image/png",
  });
  return {
    appleWebApp: {
      capable: true,
      title: demo ? "Stellar demo" : "Stellar",
      statusBarStyle: "black-translucent",
      startupImage: splash.map((image) => ({ ...image, url: at(image.url) })),
    },
    // Next writes only the name without "apple", and iOS shows a launch picture only with this one.
    other: { "apple-mobile-web-app-capable": "yes" },
    icons: {
      icon: [
        tab("day", "light"),
        tab("night", "dark"),
      ],
      apple: [{ url: at("/icons/home-180.png"), sizes: "180x180" }],
    },
  };
}
