import type { Metadata } from "next";
import { demoPath } from "./paths";
import splash from "./splash.generated.json";

/** The icons and launch pictures of an installed app, for the planner or for its demo. */
export function installable(demo: boolean): Pick<Metadata, "appleWebApp" | "icons"> {
  const at = (path: string) => (demo ? demoPath(path) : path);
  return {
    appleWebApp: {
      capable: true,
      title: demo ? "Stellar demo" : "Stellar Planner",
      statusBarStyle: "black-translucent",
      startupImage: splash.map((image) => ({ ...image, url: at(image.url) })),
    },
    icons: {
      icon: [
        { url: at("/icons/favicon-32.png"), sizes: "32x32", type: "image/png" },
        { url: at("/icons/icon-192.png"), sizes: "192x192", type: "image/png" },
      ],
      apple: [{ url: at("/icons/apple-touch-icon.png"), sizes: "180x180" }],
    },
  };
}
