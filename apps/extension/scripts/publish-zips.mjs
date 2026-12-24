// Copies the packaged extension zips into the web app's public folder, so the
// app (and its Docker image) can serve them from Settings → Extension.
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(root, ".output");
const dest = resolve(root, "../web/public/extension");
mkdirSync(dest, { recursive: true });

// Archives of older versions stay in the folder, so this version's are asked for by name.
const { version } = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
for (const [browser, name] of [
  ["chrome", "stellar-focus-chrome.zip"],
  ["firefox", "stellar-focus-firefox.zip"],
]) {
  const file = `stellar-focus-${version}-${browser}.zip`;
  if (!existsSync(resolve(out, file)))
    throw new Error(`There is no ${file} in ${out}. Run \`wxt zip\` first.`);
  copyFileSync(resolve(out, file), resolve(dest, name));
  console.info(`${file} → apps/web/public/extension/${name}`);
}
