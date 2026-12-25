/* The screen check from the terminal: opens each address in Chromium and prints what it found at each width. */
import { createRequire } from "node:module";
import path from "node:path";
import { SetupError } from "../setup-error.mjs";
import { readScreen } from "./playwright.mjs";

/** The app's own Playwright, so its browser is the one already installed. */
function loadChromium() {
  for (const from of [path.join(process.cwd(), "package.json"), import.meta.url])
    for (const name of ["@playwright/test", "playwright", "playwright-core"])
      try {
        const { chromium } = createRequire(from)(name);
        if (chromium) return chromium;
      } catch {
        // Not installed there.
      }
  throw new SetupError(
    "Playwright was not found. Install it (npm install --save-dev @playwright/test && npx playwright install chromium), or paste screen-check/screen-check.js into the console of your browser.",
  );
}

/** Says what went wrong in one sentence; the rest of Playwright's message is a log. */
const because = (what) => (error) => {
  throw new SetupError(`${what} ${error.message.split("\n")[0].replace(/^\w+\.\w+: /, "")}`);
};

/** Waits in the page until nothing changes for half a second and nothing says it is busy, five seconds at most. */
async function untilQuiet() {
  await document.fonts.ready;
  const started = performance.now();
  let changed = started;
  const watch = new MutationObserver(() => (changed = performance.now()));
  watch.observe(document.documentElement, { subtree: true, childList: true, characterData: true });
  while (performance.now() - started < 5000) {
    if (performance.now() - changed > 500 && !document.querySelector('[aria-busy="true"]')) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  watch.disconnect();
}

/**
 * @param {{ addresses: string[], widths: number[], dark?: boolean, storageState?: string, scale: number[],
 *   skip: string[], json?: boolean }} options
 * @returns {Promise<number>} 0 without findings, 1 with some
 */
export async function checkPages({ addresses, widths, dark, storageState, scale, skip, json }) {
  if (!addresses.length) throw new SetupError("Give the address of a page: screen http://localhost:5173/orders");
  const browser = await loadChromium()
    .launch()
    .catch(because("Chromium did not start. If it is missing, run: npx playwright install chromium\n"));
  const views = [];
  try {
    for (const address of addresses) {
      // What one view has shown in full, the next one only names.
      const shown = new Set();
      for (const colorScheme of dark ? ["light", "dark"] : ["light"])
        for (const width of widths.length ? widths : [390, 1440]) {
          const phone = width < 640;
          const context = await browser
            .newContext({
              viewport: { width, height: phone ? 844 : 900 },
              colorScheme,
              storageState,
              isMobile: phone,
              hasTouch: phone,
            })
            .catch(because("The page could not be set up."));
          const page = await context.newPage();
          const response = await page
            .goto(/^\w+:\/\//.test(address) ? address : `http://${address}`)
            .catch(because(`${address} did not open. Is the app running?\n`));
          await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => undefined);
          await page.evaluate(untilQuiet);
          const { width: laidOut, ...result } = await readScreen(page, { scale, skip });
          views.push({
            address: page.url(),
            status: response?.status() ?? 200,
            colorScheme,
            width,
            laidOut,
            ...result,
          });
          await context.close();
          if (!json) print(views.at(-1), shown);
        }
    }
  } finally {
    await browser.close();
  }
  if (json) console.log(JSON.stringify(views, null, 2));
  return views.some((view) => view.findings.length) ? 1 : 0;
}

function print({ address, status, colorScheme, width, laidOut, findings, texts, unread }, shown) {
  const number = `${findings.length || "no"} finding${findings.length === 1 ? "" : "s"}`;
  console.log(`${address} at ${width}px, ${colorScheme}: ${number}, ${texts} texts read`);
  if (status >= 400) console.log(`\n  The server answered ${status}, so this may be an error page.`);
  const again = [];
  for (const { rule, title, found, needs, change, count, where } of findings) {
    if (shown.has(`${rule} ${found}`)) {
      again.push(rule);
      continue;
    }
    shown.add(`${rule} ${found}`);
    console.log(`\n  ${title}${count > 1 ? ` (${count}×)` : ""}  [${rule}]`);
    console.log(`    ${found}. Needs ${needs}.`);
    for (const { selector, text } of where)
      console.log(`    ${[selector, text && `“${text}”`].filter(Boolean).join("  ")}`);
    console.log(`    ${change}`);
  }
  if (laidOut !== width)
    console.log(
      `\n  The page lays itself out ${laidOut}px wide on this phone. It needs <meta name="viewport" content="width=device-width">.`,
    );
  if (again.length) console.log(`\n  The same as above: ${[...new Set(again)].join(", ")}`);
  if (unread) console.log(`\n  ${unread} texts sit on a picture or a gradient. Judge their contrast by eye.`);
  console.log("");
}
