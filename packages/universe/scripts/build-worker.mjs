// Bundles the universe's worker (src/worker.ts) into one plain script, at the path given:
// the app's and the extension's public/universe-worker.js. Runs before either is built.
//
// It is built this way rather than by Next because Turbopack hands a worker its chunk list in
// the URL fragment, and WebKit gives a worker its URL without the fragment: every Safari
// would fall back to drawing on the main thread.
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const outfile = resolve(process.argv[2] ?? "public/universe-worker.js");

const result = await build({
  entryPoints: [resolve(here, "../src/worker.ts")],
  outfile,
  bundle: true,
  minify: true,
  format: "iife",
  target: ["es2022"],
  legalComments: "none",
  metafile: true,
});
const bytes = Object.values(result.metafile.outputs)[0]?.bytes ?? 0;
console.info(`[universe] ${relative(process.cwd(), outfile)} ${(bytes / 1024).toFixed(1)} KB`);
