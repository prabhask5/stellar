// Measures how long each moment of the journeys takes, which is what the parts of the demo's
// line are cut by. It plays them on a phone's size and on a computer's, as they are meant, so it takes
// as long as they do: some half an hour for all of them. Run it for a journey that has changed, on a
// machine with nothing else to do:
//
//   pnpm demo:lengths http://localhost:3000 6 7
import { readFileSync, writeFileSync } from "node:fs";
import { type BrowserContext, chromium } from "@playwright/test";

const FILE = new URL("../apps/web/components/demo/lengths.json", import.meta.url);
const SIZES = {
  phone: { width: 402, height: 874 },
  computer: { width: 1440, height: 900 },
};
type Size = keyof typeof SIZES;
const [address = "http://localhost:3000", ...asked] = process.argv.slice(2);
const lengths = JSON.parse(readFileSync(FILE, "utf8")) as Record<Size, Record<string, number[]>>;

/** Plays one, and gives its name; or nothing, when there is none of that number. */
async function play(context: BrowserContext, size: Size, number: number): Promise<boolean> {
  const page = await context.newPage();
  await page.goto(`${address}/demo`);
  await page.getByRole("button", { name: "Journeys" }).click();
  const journey = page.locator(".demo-journey").nth(number - 1);
  if ((await journey.count()) === 0) return false;
  const name = await journey.locator("span").evaluate((at) => at.firstChild?.textContent ?? "");
  await journey.click();
  let over: string | null | undefined;
  while (!over) {
    await page.waitForTimeout(1000);
    // (Between two pages there is nobody to ask.)
    over = await page
      .evaluate((key) => sessionStorage.getItem(key), `sp-demo-over-${number - 1}`)
      .catch(() => undefined);
  }
  await page.close();
  const { missed, took } = JSON.parse(over) as { missed: string[]; took: (number | null)[] };
  if (missed.length > 0) throw new Error(missed.join("\n"));
  const each = took.map((ms) => Math.round((ms ?? 0) / 50) * 50);
  lengths[size][name] = each;
  writeFileSync(FILE, `${JSON.stringify(lengths, null, 2)}\n`);
  const seconds = Math.round(each.reduce((sum, ms) => sum + ms, 0) / 1000);
  process.stdout.write(`${name}, on a ${size}: ${seconds} s\n`);
  return true;
}
await Promise.all(
  (Object.keys(SIZES) as Size[]).map(async (size) => {
    // (One each: what has the keyboard in one page takes it from the other in the same browser.)
    const browser = await chromium.launch({ executablePath: process.env.CHROME });
    const context = await browser.newContext({
      viewport: SIZES[size],
      hasTouch: size === "phone",
    });
    if (asked.length > 0) for (const each of asked) await play(context, size, Number(each));
    else for (let i = 1; await play(context, size, i); i++);
    await browser.close();
  }),
);
