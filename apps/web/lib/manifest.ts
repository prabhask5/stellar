import type { MetadataRoute } from "next";
import { demoPath } from "./paths";

/** What makes the site an app that can be installed. The demo can be, too, as an app of its own. */
export function manifest(demo: boolean): MetadataRoute.Manifest {
  const at = (path: string) => (demo ? demoPath(path) : path);
  const icon = (name: string, size: number, purpose?: "any" | "maskable") => ({
    src: at(`/icons/${name}-${size}.png`),
    sizes: `${size}x${size}`,
    ...(purpose ? { type: "image/png", purpose } : {}),
  });
  return {
    id: at("/"),
    name: demo ? "Stellar Planner demo" : "Stellar Planner",
    short_name: demo ? "Stellar demo" : "Stellar Planner",
    description: "Tasks, goals, routines and focus, with a galaxy of your own behind them.",
    start_url: at("/"),
    scope: at("/"),
    display: "standalone",
    orientation: "any",
    background_color: "#070615",
    theme_color: "#070615",
    categories: ["productivity"],
    icons: [
      icon("icon", 192, "any"),
      icon("icon", 512, "any"),
      icon("maskable", 192, "maskable"),
      icon("maskable", 512, "maskable"),
    ],
    shortcuts: [
      {
        name: "New task",
        short_name: "New task",
        url: at("/tasks?new=1"),
        icons: [icon("icon", 192)],
      },
      {
        name: "Start focus",
        short_name: "Focus",
        url: at("/focus?start=1"),
        icons: [icon("icon", 192)],
      },
    ],
  };
}

export const manifestResponse = (demo: boolean): Response =>
  new Response(JSON.stringify(manifest(demo)), {
    headers: {
      "Content-Type": "application/manifest+json",
      "Cache-Control": "public, max-age=0, must-revalidate",
    },
  });
