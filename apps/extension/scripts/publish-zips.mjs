// Copies the packaged extension zips into the web app's public folder, so the
// app (and its Docker image) can serve them from Settings → Extension. The two pages go there
// as well, to be looked at in demo mode, with a stand-in for the browser around them.
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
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

const built = resolve(out, "chrome-mv3");
const pages = resolve(dest, "pages");
rmSync(pages, { recursive: true, force: true });
mkdirSync(pages);
for (const folder of ["chunks", "assets"])
  cpSync(resolve(built, folder), resolve(pages, folder), { recursive: true });
writeFileSync(
  resolve(pages, "stand-in.js"),
  readFileSync(resolve(root, "scripts/stand-in.js"), "utf8").replace("%VERSION%", version),
);
// What is at the root of an extension is not at the root of the planner: styles find their font
// beside them, and Vite's preloading finds the other files from the folder it is in.
for (const [folder, from, to] of [
  ["assets", /url\(\/assets\//g, "url(./"],
  ["chunks", /return(["'`])\/\1\+/g, "return$1../$1+"],
]) {
  let changed = 0;
  for (const name of readdirSync(resolve(pages, folder))) {
    if (!/\.(css|js)$/.test(name)) continue;
    const text = readFileSync(resolve(pages, folder, name), "utf8");
    changed += text.match(from)?.length ?? 0;
    writeFileSync(resolve(pages, folder, name), text.replaceAll(from, to));
  }
  if (!changed) throw new Error(`Nothing in ${folder} asks for the root any more: look again.`);
}
for (const page of ["popup.html", "blocked.html"]) {
  const html = readFileSync(resolve(built, page), "utf8")
    .replaceAll(/(src|href)="\//g, '$1="./')
    .replace("<head>", '<head>\n    <script src="./stand-in.js"></script>');
  writeFileSync(resolve(pages, page), html);
}
console.info("popup and blocked page → apps/web/public/extension/pages");
