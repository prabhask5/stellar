// Prints the browser a Playwright project runs in (chromium, firefox or webkit), so CI installs
// only that one: `pnpm exec playwright install --with-deps $(node scripts/playwright-browser.mjs desktop)`.
const { default: config } = await import("../tests/playwright.config.ts");
const name = process.argv[2];
const project = config.projects.find((p) => p.name === name);
if (!project) {
  console.error(`No Playwright project "${name}" in tests/playwright.config.ts.`);
  process.exit(1);
}
process.stdout.write(
  `${project.use?.browserName ?? project.use?.defaultBrowserType ?? "chromium"}\n`,
);
