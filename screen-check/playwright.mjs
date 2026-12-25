/*
 * The screen check in your own Playwright tests:
 *
 *   import { checkScreen } from "meadowstack-checks/playwright";
 *   test("orders read well", async ({ page }) => {
 *     await page.goto("/orders");
 *     expect(await checkScreen(page)).toEqual([]);
 *   });
 */
import fs from "node:fs";

const source = fs.readFileSync(new URL("./screen-check.js", import.meta.url), "utf8");

/**
 * Checks the page as it stands now: its width, its colours, what is open on it.
 *
 * @param {import("playwright").Page} page
 * @param {{ skip?: string[], scale?: number[] }} [options]
 * @returns {Promise<{ findings: Finding[], texts: number, unread: number, width: number }>}
 *
 * @typedef {{ rule: string, title: string, found: string, needs: string, change: string, count: number,
 *   where: { selector: string, text: string }[] }} Finding
 */
export async function readScreen(page, options = {}) {
  await page.evaluate(`globalThis.screenCheckQuiet = true;\n${source}`);
  return page.evaluate((given) => globalThis.screenCheck.run(given), options);
}

/** The findings alone, for expect(…).toEqual([]). */
export const checkScreen = async (page, options) => (await readScreen(page, options)).findings;
