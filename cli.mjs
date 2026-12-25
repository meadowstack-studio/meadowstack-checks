#!/usr/bin/env node
/*
 * meadowstack-checks rules    deletes your permission rules one by one and shows which ones no test notices
 * meadowstack-checks screen   opens a page and checks how it reads, at each width
 */
import fs from "node:fs";
import { parseArgs } from "node:util";
import { SetupError } from "./setup-error.mjs";

const HELP = `meadowstack-checks: two checks for business apps written by a coding agent

  meadowstack-checks rules [files or folders] [options]
      Deletes one permission rule at a time in a copy of your app and runs your tests.
      A rule is missed when every test still passes without it. Your files stay as they are.

      --list              only list the rules that were found, run nothing
      --test "command"    the command that runs your tests (else Vitest or Jest from package.json, or npm test)
                          {file} stands for the changed file: --test "vitest related {file} --run"
      --asks name,name    your own functions that answer yes or no: mayEdit(user, order)
      --guards name,name  your own functions that refuse: stopUnless(user, "admin")
      --ignore name,name  names that are no permission rules in your app
      --every-cell        try every gap of a large table of roles, not one for each action
      --workers number    copies at once (up to 4)
      --timeout seconds   the longest run of the tests (300)
      --json              print the result as JSON

  meadowstack-checks screen <address> [options]
      Opens the page in Chromium through Playwright and checks contrast, text sizes, tables, focus and overflow.

      --width 390,1440    widths of the window
      --dark              check the dark colours as well
      --storage-state f   a signed-in state saved by Playwright
      --scale 12,14,16    the text sizes your design allows
      --skip rule,rule    rules to leave out
      --json              print the result as JSON

  --version, --help

Ends with 0 when nothing was found, 1 when something was, 2 when the check could not run.
https://github.com/meadowstack-studio/meadowstack-checks`;

const list = (values) =>
  (values ?? [])
    .flatMap((value) => value.split(","))
    .map((value) => value.trim())
    .filter(Boolean);
const text = { type: "string" };
const many = { type: "string", multiple: true };
const flag = { type: "boolean" };

const [command, ...rest] = process.argv.slice(2);

async function rules() {
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      list: flag,
      test: text,
      asks: many,
      guards: many,
      ignore: many,
      "every-cell": flag,
      workers: text,
      timeout: text,
      json: flag,
    },
  });
  const { listRules, tryRules } = await import("./rule-check/rule-check.mjs");
  const { printList, printStart, printResult, printEnd, widthOf } = await import("./rule-check/print.mjs");
  const app = process.cwd();
  const found = listRules({
    app,
    paths: positionals,
    asks: list(values.asks),
    guards: list(values.guards),
    ignore: list(values.ignore),
    everyCell: values["every-cell"],
  });
  const plain = ({ path, line, kind, code, does, noticed, loaded }) => ({
    path,
    line,
    kind,
    code,
    does,
    noticed,
    loaded,
  });
  if (values.list || !found.rules.length) {
    if (values.json) console.log(JSON.stringify({ rules: found.rules.map(plain), notTried: found.unsure }, null, 2));
    else printList(found);
    return 0;
  }
  const width = widthOf(found.rules);
  const results = await tryRules(found, {
    app,
    test: values.test,
    workers: number(values.workers, "--workers"),
    timeout: number(values.timeout, "--timeout"),
    onStart: values.json ? undefined : (start) => printStart(found.rules, start),
    onResult: values.json ? undefined : (result) => printResult(result, width),
  });
  if (values.json) console.log(JSON.stringify({ rules: results.map(plain), notTried: found.unsure }, null, 2));
  else printEnd(results, found.unsure);
  return results.every((rule) => rule.noticed) ? 0 : 1;
}

async function screen() {
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: { width: many, dark: flag, "storage-state": text, scale: many, skip: many, json: flag },
  });
  const { checkPages } = await import("./screen-check/run.mjs");
  return checkPages({
    addresses: positionals,
    widths: list(values.width).map(Number),
    dark: values.dark,
    storageState: values["storage-state"],
    scale: list(values.scale).map(Number),
    skip: list(values.skip),
    json: values.json,
  });
}

function number(value, name) {
  if (value === undefined) return undefined;
  if (Number(value) > 0) return Number(value);
  throw new SetupError(`${name} needs a number above zero.`);
}

try {
  if (command === "--version" || command === "-v")
    console.log(JSON.parse(fs.readFileSync(new URL("package.json", import.meta.url), "utf8")).version);
  else if (command === "rules" && !rest.includes("--help")) process.exitCode = await rules();
  else if (command === "screen" && !rest.includes("--help")) process.exitCode = await screen();
  else {
    console.log(HELP);
    if (command && command !== "--help" && command !== "-h" && !rest.includes("--help")) process.exitCode = 2;
  }
} catch (error) {
  // A wrong option or a setup that needs a change is explained in words; anything else is a fault of the check.
  const explained = error instanceof SetupError || String(error.code).startsWith("ERR_PARSE_ARGS");
  console.error(explained ? error.message : error);
  process.exitCode = 2;
}
