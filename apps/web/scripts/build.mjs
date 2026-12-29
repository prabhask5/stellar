// The whole build, in one process that gives all of its steps the same name for it: an open app
// learns from another name that there is a new version (components/shell/service-worker.tsx).
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const web = resolve(import.meta.dirname, "..");
const env = { ...process.env, STELLAR_BUILD: process.env.STELLAR_BUILD || Date.now().toString(36) };
for (const step of [
  "node ../../packages/universe/scripts/build-worker.mjs public/universe-worker.js",
  "node scripts/build-workers.mjs",
  "next build",
  "node scripts/build-sw.mjs",
]) {
  const { status } = spawnSync(step, { cwd: web, env, shell: true, stdio: "inherit" });
  if (status !== 0) process.exit(status ?? 1);
}
