// Bundles workers/*.worker.ts into public/<name>-worker.js. Outside Next for the universe
// worker's reason: WebKit strips the URL fragment that Turbopack's workers need.
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "esbuild";

const web = resolve(import.meta.dirname, "..");
const names = readdirSync(resolve(web, "workers"))
  .filter((file) => file.endsWith(".worker.ts"))
  .map((file) => file.replace(".worker.ts", ""));
await build({
  entryPoints: names.map((name) => ({
    in: resolve(web, `workers/${name}.worker.ts`),
    out: `${name}-worker`,
  })),
  outdir: resolve(web, "public"),
  bundle: true,
  minify: true,
  format: "iife",
  target: ["es2022"],
  legalComments: "none",
});
console.info(`[workers] ${names.map((name) => `public/${name}-worker.js`).join(", ")}`);
