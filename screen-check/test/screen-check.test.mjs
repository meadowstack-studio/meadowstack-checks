import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { checkScreen, readScreen } from "../playwright.mjs";

const cli = fileURLToPath(new URL("../../cli.mjs", import.meta.url));
const pixel = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
const rows = (count, cell) => Array.from({ length: count }, (_, index) => `<tr>${cell(index)}</tr>`).join("");
const table = (heads, body, style = "") =>
  `<table style="${style}"><thead><tr>${heads.map((head) => `<th>${head}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table>`;

/* For each rule: a page that breaks it, what the finding says, and pages that are fine. The width is 1440 unless given. */
const cases = {
  contrast: {
    bad: `<p style="color:#9ca3af">Faint</p>`,
    says: "#9CA3AF on #FFFFFF at 14px is 2.53:1",
    good: [
      `<p style="color:#595959">Dark enough</p>`,
      `<h2 style="color:#949494;font-size:24px">Large text needs 3:1</h2>`,
      `<button disabled style="color:#bbb">Disabled</button>`,
      `<div style="background:#111;color:#eee"><p style="background:transparent">Light on dark</p></div>`,
    ],
  },
  "small-text": {
    bad: `<p style="font-size:10px">Very small words</p>`,
    says: "10px",
    good: [`<span style="font-size:10px">12</span><p style="font-size:12px">Words</p>`],
  },
  "type-scale": {
    options: { scale: [12, 14, 16, 28] },
    bad: `<p style="font-size:15px">Between two steps</p>`,
    says: "15px",
    good: [`<p style="font-size:16px">A step</p>`],
  },
  "cut-text": {
    bad: `<p style="width:60px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">A long customer name</p>`,
    says: "the end is cut off and nothing shows it",
    good: [
      `<p title="A long customer name" style="width:60px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">A long customer name</p>`,
      `<p style="width:600px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Short</p>`,
    ],
  },
  "table-numbers": {
    bad: table(
      ["Customer", "Total"],
      rows(4, (index) => `<td>Acme</td><td>$1,2${index}0</td>`),
      "width:400px",
    ),
    says: "column “Total”: not aligned to the right",
    good: [
      table(
        ["Customer", "Total"],
        rows(
          4,
          (index) => `<td>Acme</td><td style="text-align:right;font-variant-numeric:tabular-nums">$1,2${index}0</td>`,
        ),
      ),
      table(
        ["Order", "Customer"],
        rows(4, (index) => `<td>100${index}</td><td>Acme</td>`),
      ),
      table(
        ["Date", "Customer"],
        rows(4, (index) => `<td>1. 1${index}. 2027</td><td>Acme</td>`),
      ),
    ],
  },
  "sticky-head": {
    bad: table(
      ["Customer"],
      rows(21, () => `<td>Acme</td>`),
    ),
    says: "21 rows and the header scrolls away",
    good: [
      table(
        ["Customer"],
        rows(20, () => `<td>Acme</td>`),
      ),
      `<style>th{position:sticky;top:0}</style>${table(
        ["Customer"],
        rows(40, () => `<td>Acme</td>`),
      )}`,
    ],
  },
  "table-scroll": {
    bad: `<div style="overflow-x:auto;width:500px">${table(
      ["Customer"],
      rows(2, () => `<td><div style="width:900px">Acme</div></td>`),
    )}</div>`,
    says: "of the table are out of view at 1440px",
    good: [
      `<div style="overflow-x:auto;width:500px">${table(
        ["Customer"],
        rows(2, () => `<td>Acme</td>`),
      )}</div>`,
    ],
  },
  overflow: {
    bad: `<div style="width:1600px;height:20px;background:#ddd">Wide</div>`,
    says: "in a window of 1440px",
    good: [`<div style="overflow-x:auto"><div style="width:1600px;height:20px;background:#ddd">Wide</div></div>`],
  },
  "row-heights": {
    bad: `<div style="display:flex;gap:8px"><input aria-label="Search" style="height:32px;box-sizing:border-box"><button style="height:40px">Find</button></div>`,
    says: "32px and 40px side by side",
    good: [
      `<div style="display:flex;gap:8px"><input aria-label="Search" style="height:40px;box-sizing:border-box"><button style="height:40px">Find</button></div>`,
      `<div style="display:inline-flex;border:1px solid #888"><input aria-label="Link" style="height:40px;box-sizing:border-box"><button style="height:28px">Copy</button></div>`,
    ],
  },
  "nested-radius": {
    bad: `<div style="width:200px;padding:8px;border:1px solid #888;border-radius:16px"><img alt="Truck" src="${pixel}" style="width:180px;height:90px;border-radius:16px"></div>`,
    says: "radius 16px, 9px inside a frame of 16px",
    good: [
      `<div style="width:200px;padding:8px;border:1px solid #888;border-radius:16px"><img alt="Truck" src="${pixel}" style="width:180px;height:90px;border-radius:7px"></div>`,
    ],
  },
  "touch-target": {
    width: 390,
    bad: `<button style="width:32px;height:32px">OK</button>`,
    says: "button of 32 × 32px",
    good: [
      `<button style="width:44px;height:44px">OK</button>`,
      `<style>button{position:relative}button::before{content:"";position:absolute;width:44px;height:44px;inset:-6px}</style><button style="width:32px;height:32px">OK</button>`,
      `<p>Read <a href="#more">the terms</a> before you order.</p>`,
    ],
  },
  "target-size": {
    bad: `<button style="width:18px;height:18px;padding:0">A</button><button style="width:18px;height:18px;padding:0">B</button>`,
    says: "button of 18 × 18px",
    good: [
      `<button style="width:18px;height:18px;padding:0;margin-right:24px">A</button><button style="width:18px;height:18px;padding:0">B</button>`,
    ],
  },
  "no-name": {
    bad: `<button style="width:40px;height:40px"><svg width="16" height="16"></svg></button>`,
    says: "a control without a word",
    good: [
      `<button aria-label="Delete" style="width:40px;height:40px"><svg width="16" height="16"></svg></button>`,
      `<label>Search <input></label><label for="to">To</label> <input id="to"><input type="submit" value="Send">`,
    ],
  },
  "label-in-name": {
    bad: `<button aria-label="Remove">Delete order</button>`,
    says: "shows “delete order”, is called “Remove”",
    good: [
      `<button aria-label="Delete order A-1">Delete order</button>`,
      `<button aria-label="Sign in as Mia, member"><span style="display:block">Mia · member</span><span style="display:block">mia@example.com</span></button>`,
    ],
  },
  "hidden-focus": {
    bad: `<a href="#edit" style="opacity:0">Edit</a>`,
    says: "takes the focus and stays invisible",
    good: [
      `<style>a{opacity:0}a:focus{opacity:1}</style><a href="#edit">Edit</a>`,
      `<label style="display:inline-block;padding:8px"><input type="checkbox" style="opacity:0">Agree</label>`,
    ],
  },
  "heading-order": {
    bad: `<h3>Today</h3>`,
    says: "h3 right after h1",
    good: [`<h2>Orders</h2><h3>Today</h3><h2>Done</h2>`],
  },
  "one-h1": {
    bad: `<h1>Second</h1>`,
    says: "2 headings of level 1",
    good: [`<h1 style="display:none">Hidden</h1>`],
  },
  "landmark-unique": {
    bad: `<nav>One</nav><nav>Two</nav>`,
    says: "2 × navigation",
    good: [`<nav aria-label="Main">One</nav><nav aria-label="Record">Two</nav>`],
  },
  "reduced-motion": {
    bad: `<style>@keyframes in{from{transform:translateX(9px)}}div{animation:in 2s infinite}</style><div>Moves</div>`,
    says: "the animation in still runs",
    good: [
      `<style>@keyframes in{from{transform:translateX(9px)}}div{animation:in 2s infinite}@media (prefers-reduced-motion:reduce){div{animation:none}}</style><div>Moves</div>`,
      `<style>@keyframes in{from{transform:translateX(9px)}}@media (prefers-reduced-motion:no-preference){div{animation:in 2s infinite}}</style><div>Moves</div>`,
      `<style>button{transition:all .2s}</style><button>Colours may fade</button>`,
    ],
  },
};

let browser;
let page;
before(async () => {
  browser = await chromium.launch();
  page = await browser.newPage();
});
after(() => browser.close());

const show = async (html, width = 1440) => {
  await page.setViewportSize({ width, height: 900 });
  await page.setContent(
    `<!doctype html><html lang="en"><title>Orders</title><style>body{font:14px/20px sans-serif;color:#111;margin:16px}</style><main><h1>Orders</h1>${html}</main></html>`,
  );
};

for (const [rule, { bad, says, good, width, options }] of Object.entries(cases))
  test(`${rule}: found where it is, silent where it is not`, async () => {
    await show(bad, width);
    const findings = await checkScreen(page, options);
    assert.deepEqual([...new Set(findings.map((finding) => finding.rule))], [rule]);
    assert.ok(findings[0].found.includes(says), findings[0].found);
    assert.ok(findings[0].needs && findings[0].change);
    for (const html of good) {
      await show(html, width);
      assert.deepEqual(await checkScreen(page, options), [], html);
    }
  });

test("every rule has its case here", async () => {
  await show("");
  await checkScreen(page);
  assert.deepEqual(await page.evaluate(() => Object.keys(globalThis.screenCheck.rules)), Object.keys(cases));
});

test("texts of one colour are one finding with a count", async () => {
  await show(
    `<p style="color:#9ca3af">One</p><p style="color:#9ca3af">Two</p><p style="color:#9ca3af">Three</p><p style="color:#9ca3af">Four</p>`,
  );
  const [finding, ...others] = await checkScreen(page);
  assert.equal(others.length, 0);
  assert.equal(finding.count, 4);
  assert.equal(finding.where.length, 3);
});

test("a text on a picture is counted, not judged", async () => {
  await show(`<div style="background:linear-gradient(#111,#eee);color:#777">On a gradient</div>
    <div style="position:relative;width:300px;height:80px"><img alt="Yard" src="${pixel}" style="position:absolute;inset:0;width:300px;height:80px"><p style="position:relative;color:#eee">On a photo</p></div>`);
  const { findings, unread } = await readScreen(page);
  assert.deepEqual(findings, []);
  assert.equal(unread, 2);
});

test("a rule can be left out", async () => {
  await show(cases.contrast.bad);
  assert.deepEqual(await checkScreen(page, { skip: ["contrast"] }), []);
});

test("the page is as it was: its styles, its media queries, its focus", async () => {
  await show(
    `<style>@media (prefers-reduced-motion: reduce){p{margin:0}}</style><button id="here">Here</button><a href="#x" style="opacity:0">Hidden</a>`,
  );
  await page.locator("#here").focus();
  const state = () =>
    page.evaluate(() => ({
      html: document.documentElement.outerHTML,
      sheets: document.adoptedStyleSheets.length,
      media: [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]).map((rule) => rule.cssText),
      focus: document.activeElement.id,
    }));
  const start = await state();
  await checkScreen(page);
  assert.deepEqual(await state(), start);
});

test("frames mark the elements and go away again, and the prompt names them", async () => {
  await show(cases.contrast.bad);
  await checkScreen(page);
  assert.match(
    await page.evaluate(() => globalThis.screenCheck.prompt()),
    /Faint text: #9CA3AF on #FFFFFF[\s\S]*“Faint”, main > p/,
  );
  await page.evaluate(() => globalThis.screenCheck.outline(1));
  assert.equal(await page.locator("[data-screen-check] > div").count(), 1);
  await page.evaluate(() => globalThis.screenCheck.clear());
  assert.equal(await page.locator("[data-screen-check]").count(), 0);
});

test("pasted into a console it prints what it found", async () => {
  await show(cases.contrast.bad);
  await page.evaluate(() => delete globalThis.screenCheckQuiet);
  const lines = [];
  page.on("console", (message) => lines.push(message.text()));
  await page.evaluate(fs.readFileSync(new URL("../screen-check.js", import.meta.url), "utf8"));
  page.removeAllListeners("console");
  assert.match(lines.join("\n"), /Screen check at 1440px: 1 finding[\s\S]*1\. Faint text/);
});

test("the README shows what the example really prints", () => {
  const example = new URL("../example/orders.html", import.meta.url).href;
  const { stdout } = spawnSync(process.execPath, [cli, "screen", example, "--width", "1440"], { encoding: "utf8" });
  const readme = fs.readFileSync(new URL("../../README.md", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const [, ...shown] = stdout.trim().split("\n");
  assert.ok(shown.length > 10, stdout);
  // Some system fonts give every figure the same width, and the finding about the table is shorter there.
  const readmes = [readme, readme.replace(", figures of different widths", "")];
  assert.ok(
    readmes.some((text) => text.includes(shown.join("\n").trim())),
    stdout,
  );
});

/** Runs the command against a server that answers every address with one page. */
async function command(status, html, ...args) {
  const server = http.createServer((_, response) => {
    response.writeHead(status, { "content-type": "text/html" });
    response.end(html);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = `127.0.0.1:${server.address().port}`;
  if (!html) server.close();
  const child = spawn(process.execPath, [cli, "screen", address, ...args]);
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  const code = await new Promise((resolve) => child.on("close", resolve));
  server.close();
  return { code, output };
}
const orders = `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Orders</title><h1>Orders</h1>`;

test("the command opens an address at two widths and ends with 1", async () => {
  const { code, output } = await command(200, `${orders}<p style="color:#9ca3af">Faint</p>`);
  assert.equal(code, 1, output);
  assert.match(output, /at 390px, light: 1 finding/);
  assert.match(output, /at 1440px, light: 1 finding[\s\S]*The same as above: contrast/);
});

test("on a phone a page that is too wide is found, though the phone zooms out to fit it", async () => {
  const { output } = await command(
    200,
    `${orders}<div style="width:700px;height:20px;background:#ddd"></div>`,
    "--width",
    "390",
  );
  assert.match(output, /the page is \d+px wide in a window of 390px/);
  assert.doesNotMatch(output, /lays itself out/);
});

test("a page without the viewport tag is said to need it", async () => {
  const { output } = await command(
    200,
    `<!doctype html><html lang="en"><title>Orders</title><h1>Orders</h1>`,
    "--width",
    "390",
  );
  assert.match(output, /lays itself out 980px wide on this phone/);
});

test("a page without findings ends with 0, and an error page is said to be one", async () => {
  const { code, output } = await command(500, orders, "--width", "1440");
  assert.equal(code, 0, output);
  assert.match(output, /no findings[\s\S]*The server answered 500/);
});

test("an address that does not open is explained in words", async () => {
  const { code, output } = await command(200, "", "--width", "1440");
  assert.equal(code, 2);
  assert.match(output, /did not open\. Is the app running\?\n.*ERR_CONNECTION_REFUSED/);
  assert.doesNotMatch(output, /Call log|at .*\.mjs/);
});
