/*
 * Deletes one permission rule at a time in a copy of the app and runs the app's tests.
 * Tests that still pass have not noticed: that rule can disappear in any later change and nobody finds out.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { makeCopies, realPath, repositoryOf } from "./copies.mjs";
import { findRules, withoutRule } from "./find-rules.mjs";
import { SetupError } from "../setup-error.mjs";

const SOURCE = /\.[cm]?[jt]sx?$/;
const NOT_SOURCE = /(\.d\.[cm]?ts|\.min\.js|\.config\.[cm]?[jt]s|\.(test|spec|stories|story|cy|e2e)\.[cm]?[jt]sx?)$/;
const NOT_APP = new Set(
  "node_modules dist build out coverage public static vendor generated __generated__ test tests __tests__ testing __mocks__ mocks _mock mock fixtures e2e cypress playwright stories storybook seed seeds".split(
    " ",
  ),
);
const HELPER = /(^|[-_.])(test|tests|mock|mocks|fixture|fixtures|seed)([-_.]|$)/;

/** The app's own source files. A path the person names is read even when it lies in a folder that is left out. */
function sourceFiles(app, named) {
  const found = new Map();
  const read = (file) => {
    const { size } = fs.statSync(file);
    if (size < 512 * 1024) found.set(path.relative(app, file).split(path.sep).join("/"), fs.readFileSync(file, "utf8"));
  };
  const walk = (folder, all) => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        if (all || !NOT_APP.has(entry.name)) walk(file, all);
      } else if (entry.isFile() && SOURCE.test(entry.name) && !NOT_SOURCE.test(entry.name))
        if (all || !HELPER.test(entry.name.replace(SOURCE, ""))) read(file);
    }
  };
  walk(app, false);
  for (const { file } of named) {
    const at = path.resolve(app, file);
    if (!fs.existsSync(at)) throw new SetupError(`There is no ${file} in ${app}.`);
    if (fs.statSync(at).isDirectory()) walk(at, true);
    else read(at);
  }
  return [...found].map(([name, text]) => ({ path: name, text }));
}

/**
 * The parser: the app's own TypeScript, then the one installed with this package.
 * TypeScript 7 has no parser for other programs, so an app on it needs the second one.
 */
function loadTypeScript(app) {
  for (const from of [path.join(app, "package.json"), import.meta.url])
    for (const name of ["typescript", "@typescript/typescript6"])
      try {
        const ts = createRequire(from)(name);
        if (typeof ts.createSourceFile === "function") return ts;
      } catch {
        // Not installed there.
      }
  throw new SetupError(
    "No TypeScript that can read your files was found (version 7 cannot). Run the check with npx, which brings its own, or install one: npm install --save-dev @typescript/typescript6",
  );
}

/** The command that runs the app's tests: --test, else Vitest or Jest from package.json, else npm test. */
function testCommand(app, given) {
  if (given) return { command: given, warning: "" };
  const {
    scripts = {},
    dependencies = {},
    devDependencies = {},
  } = JSON.parse(fs.readFileSync(path.join(app, "package.json"), "utf8"));
  const script = scripts.test ?? "";
  const has = (name) => new RegExp(`\\b${name}\\b`).test(script) || name in dependencies || name in devDependencies;
  if (has("vitest")) return { command: "vitest run --bail 1 --coverage.enabled=false", warning: "" };
  if (has("jest")) return { command: "jest --bail --coverage=false", warning: "" };
  if (!script || script.includes("no test specified"))
    throw new SetupError('No tests found in package.json. Name the command that runs them: --test "your command"');
  const more = /\b(tsc|eslint|biome|prettier)\b/.exec(`${scripts.pretest ?? ""} ${script}`)?.[1];
  return {
    command: "npm test --silent",
    warning: more
      ? `"npm test" also runs ${more}, which can fail on the changed code itself. Name the tests alone: --test "your command"`
      : "",
  };
}

/** Runs a command in a folder. A command that never ends counts as a failure. */
function run(command, folder, { app, timeout, running }) {
  const stop = path.dirname(repositoryOf(app));
  const bins = [];
  // The same folders npm adds, so "vitest" is the app's own and nothing is downloaded.
  for (let at = folder, real = app; real !== stop; at = path.dirname(at), real = path.dirname(real))
    bins.push(path.join(at, "node_modules", ".bin"));
  const env = { ...process.env, CI: "true", NO_COLOR: "1", PATH: [...bins, process.env.PATH].join(path.delimiter) };
  // A run started from inside another test runner must not take its settings.
  for (const name of ["FORCE_COLOR", "NODE_TEST_CONTEXT", "VITEST", "NODE_ENV"]) delete env[name];
  return new Promise((resolve) => {
    const started = performance.now();
    const own = process.platform !== "win32";
    const child = spawn(command, {
      cwd: folder,
      env,
      shell: true,
      detached: own,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let output = "";
    let late = false;
    const keep = (chunk) => (output = (output + chunk).slice(-20_000));
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    // The whole group: a test runner starts workers, and they have to end with it.
    const kill = () => {
      try {
        if (own) process.kill(-child.pid, "SIGKILL");
        else spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore", windowsHide: true });
      } catch {
        // Already gone.
      }
    };
    running.add(kill);
    const timer = setTimeout(() => ((late = true), kill()), timeout * 1000);
    child.on("close", (code) => {
      clearTimeout(timer);
      running.delete(kill);
      resolve({ passed: code === 0 && !late, late, output, seconds: (performance.now() - started) / 1000 });
    });
  });
}

const quoted = (file) => (/^[\w./@-]+$/.test(file) ? file : `"${file.replace(/(["\\$`])/g, "\\$1")}"`);
const commandFor = (command, files) => command.replaceAll("{file}", files.map(quoted).join(" "));

/**
 * Lists the rules of an app.
 *
 * @param {{ app: string, paths?: string[], asks?: string[], guards?: string[], ignore?: string[], everyCell?: boolean }} options
 *   paths: files, folders or a file with a line, such as "src/orders.ts:22".
 */
export function listRules({ app, paths = [], ...options }) {
  if (!fs.existsSync(path.join(app, "package.json")))
    throw new SetupError(`There is no package.json in ${app}. Run the check in the folder of your app.`);
  const named = paths.map((given) => {
    const [, file, line] = /^(.*?)(?::(\d+))?$/.exec(given.split(path.sep).join("/"));
    return { file: file.replace(/^\.\//, "").replace(/\/$/, ""), line: Number(line) || 0 };
  });
  const files = sourceFiles(app, named);
  const { rules, unsure } = findRules(loadTypeScript(app), files, options);
  const wanted = ({ path: file, line }) =>
    !named.length ||
    named.some(
      (one) =>
        (one.file === "." || file === one.file || file.startsWith(`${one.file}/`)) && (!one.line || one.line === line),
    );
  return {
    files: files.length,
    texts: new Map(files.map(({ path: file, text }) => [file, text])),
    rules: rules.filter(wanted),
    unsure: unsure.filter(wanted),
  };
}

/**
 * Deletes the rules one by one and runs the tests after each.
 *
 * @param {ReturnType<typeof listRules>} list
 * @param {{ app: string, test?: string, workers?: number, timeout?: number,
 *   onStart?: (start: { command: string, warning: string, seconds: number, workers: number, alone: boolean }) => void,
 *   onResult?: (result: Result) => void }} options
 * @returns {Promise<Result[]>} in the order of the list
 *
 * @typedef {import("./find-rules.mjs").Rule & { noticed: boolean, loaded: boolean, late: boolean }} Result
 *   loaded: false when no test loads the file at all.
 */
export async function tryRules(list, { app, test, workers, timeout = 300, onStart, onResult }) {
  const { command, warning } = testCommand(app, test);
  const { rules, texts } = list;
  const files = [...new Set(rules.map((rule) => rule.path))];
  const wanted = workers ?? Math.max(1, Math.min(4, Math.floor(os.availableParallelism() / 2)));
  const { folders, remove } = makeCopies(app, Math.min(wanted, rules.length));
  const running = new Set();
  const context = { app: realPath(app), timeout, running };
  const stop = () => {
    for (const kill of running) kill();
    remove();
  };
  const interrupted = () => {
    stop();
    process.exit(130);
  };
  process.once("SIGINT", interrupted);
  process.once("SIGTERM", interrupted);

  try {
    // The untouched copy has to pass. All copies run at once, as they will later: tests that share one database
    // or one port fail then, and the rules are tried one after another.
    const untouched = commandFor(command, files);
    let free = [...folders];
    let first = await Promise.all(folders.map((folder) => run(untouched, folder, context)));
    const alone = folders.length > 1 && first.some((result) => !result.passed);
    if (alone) {
      free = folders.slice(0, 1);
      first = [await run(untouched, folders[0], context)];
    }
    if (!first[0].passed)
      throw new SetupError(
        `The tests fail in an untouched copy of the app, so they cannot show a missing rule.\n\n  ${untouched}\n\n${first[0].output
          .trim()
          .split("\n")
          .slice(-25)
          .map((line) => `  ${line}`)
          .join("\n")}`,
      );
    onStart?.({ command, warning, seconds: first[0].seconds, workers: free.length, alone });

    const withFile = async (folder, file, text) => {
      const at = path.join(folder, file);
      fs.writeFileSync(at, text);
      try {
        return await run(commandFor(command, [file]), folder, context);
      } finally {
        if (fs.existsSync(at)) fs.writeFileSync(at, texts.get(file));
      }
    };
    /** Do the tests load the file at all? One that stops on its first line would fail them. */
    const isLoaded = async (folder, file) =>
      !(await withFile(folder, file, `throw new Error("rule-check: is this file loaded?");\n${texts.get(file)}`))
        .passed;

    // One job is one file: the question whether tests load it is asked once and saves the rest of its runs.
    const results = new Map();
    let next = 0;
    const report = () => {
      for (; next < rules.length && results.has(rules[next]); next += 1) onResult?.(results.get(rules[next]));
    };
    const loaded = new Map();
    const jobs = [];
    for (const file of files) {
      const own = rules.filter((rule) => rule.path === file);
      if (own.length > 1) loaded.set(file, null);
      jobs.push(...own.map((rule) => ({ file, rule })));
    }
    const isFileLoaded = (folder, file) => {
      if (!loaded.get(file)) loaded.set(file, isLoaded(folder, file));
      return loaded.get(file);
    };
    const work = async (folder) => {
      for (let job = jobs.shift(); job; job = jobs.shift()) {
        const { file, rule } = job;
        const alreadyKnown = loaded.has(file) ? await isFileLoaded(folder, file) : null;
        if (alreadyKnown === false) {
          results.set(rule, { ...rule, noticed: false, loaded: false, late: false });
        } else {
          const { passed, late } = await withFile(folder, file, withoutRule(texts.get(file), rule));
          const load = passed && alreadyKnown === null ? await isFileLoaded(folder, file) : true;
          results.set(rule, { ...rule, noticed: !passed, loaded: load, late });
        }
        report();
      }
    };
    await Promise.all(free.map(work));
    return rules.map((rule) => results.get(rule));
  } finally {
    process.off("SIGINT", interrupted);
    process.off("SIGTERM", interrupted);
    stop();
  }
}
