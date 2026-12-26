import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { makeCopies } from "../copies.mjs";
import { timeLeft } from "../print.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const example = path.join(root, "rule-check/example");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "rule-check-test-"));
after(() => fs.rmSync(scratch, { recursive: true, force: true }));

/** Runs the command with a temporary folder of its own, so what it leaves behind can be seen. */
const check = (folder, ...args) => {
  const temporary = fs.mkdtempSync(path.join(scratch, "tmp-"));
  const { status, stdout, stderr } = spawnSync(process.execPath, [path.join(root, "cli.mjs"), "rules", ...args], {
    cwd: folder,
    encoding: "utf8",
    env: { ...process.env, TMPDIR: temporary, TEMP: temporary },
  });
  assert.deepEqual(
    fs.readdirSync(temporary).filter((name) => name.startsWith("rule-check-")),
    [],
    "the copies are gone",
  );
  return { status, stdout, stderr };
};
const app = (name, files) => {
  const folder = path.join(scratch, name);
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
    fs.writeFileSync(path.join(folder, file), text);
  }
  return folder;
};
const manifest = (test, more = {}) => JSON.stringify({ name: "app", type: "module", scripts: { test }, ...more });
const contents = (folder) =>
  fs
    .readdirSync(folder, { recursive: true })
    .filter((file) => fs.statSync(path.join(folder, file)).isFile())
    .map((file) => [file, fs.readFileSync(path.join(folder, file), "utf8")]);

test("the example: eleven rules, two that no test notices, no file changed", () => {
  const before = contents(example);
  const { status, stdout } = check(example, "--json");
  const { rules } = JSON.parse(stdout);
  assert.equal(status, 1);
  assert.equal(rules.length, 11);
  assert.deepEqual(
    rules.filter((rule) => !rule.noticed).map((rule) => `${rule.path}:${rule.line} ${rule.code}`),
    ["src/orders.js:17 order.companyId !== user.companyId", "src/permissions.js:11 order.ownerId !== user.id"],
  );
  assert.deepEqual(contents(example), before);
});

test("the README shows what the example really prints", () => {
  const { stdout } = check(example);
  const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
  const shown = stdout.split("\n").filter((line) => /^(noticed|MISSED)|rules noticed/.test(line));
  assert.equal(shown.length, 12);
  for (const line of shown) assert.ok(readme.includes(line), `not in the README: ${line}`);
});

test("a file and a line pick one rule, and one that is noticed ends with 0", () => {
  const { status, stdout } = check(example, `${path.join("src", "orders.js")}:27`);
  assert.match(stdout, /1 of 1 rule noticed/);
  assert.equal(status, 0);
});

test("the list runs nothing", () => {
  const { status, stdout } = check(
    app("list", { "package.json": manifest("exit 1"), "a.js": `requireAdmin(user);` }),
    "--list",
  );
  assert.match(stdout, /a\.js:1 {2}guard/);
  assert.equal(status, 0);
});

test("a run of minutes says so before it starts", () => {
  const rules = Array.from({ length: 30 }, (_, at) => ({ path: `src/${at % 3}.ts` }));
  assert.equal(timeLeft(rules, { seconds: 0.3, workers: 2 }), "");
  assert.equal(timeLeft(rules, { seconds: 12, workers: 2 }), ", so the rest takes about 3 min");
});

test("tests that fail without any change stop the check and show why", () => {
  const { status, stderr } = check(
    app("red", { "package.json": manifest("echo broken && exit 1"), "a.js": `requireAdmin(user);` }),
  );
  assert.equal(status, 2);
  assert.match(stderr, /fail in an untouched copy[\s\S]*broken/);
});

test("without tests it says how to name them", () => {
  const { status, stderr } = check(app("none", { "package.json": `{"name":"app"}`, "a.js": `requireAdmin(user);` }));
  assert.equal(status, 2);
  assert.match(stderr, /--test "your command"/);
});

test("a file that no test loads is said to be so", () => {
  const { stdout } = check(
    app("unloaded", { "package.json": manifest("node --version"), "a.js": `requireAdmin(a);\nrequireAdmin(b);` }),
  );
  assert.equal(stdout.match(/No test loads this file/g).length, 2);
});

test("tests that share one place run one after another", () => {
  const shared = path.join(scratch, "one-at-a-time");
  const folder = app("shared", {
    "package.json": `{"name":"app","type":"module"}`,
    "a.js": `export const isAdmin = (user) => user.role === "admin";\nexport const isOwner = (user) => user.role === "owner";`,
    "test.js": `import fs from "node:fs"; import { isAdmin, isOwner } from "./a.js";
fs.mkdirSync(${JSON.stringify(shared)});
await new Promise((resolve) => setTimeout(resolve, 500));
fs.rmdirSync(${JSON.stringify(shared)});
if (isAdmin({ role: "x" }) || isOwner({ role: "x" })) process.exit(1);`,
  });
  const { status, stdout } = check(folder, "--workers", "2", "--test", "node test.js");
  assert.match(stdout, /tried one by one/);
  assert.match(stdout, /2 of 2 rules noticed/);
  assert.equal(status, 0);
});

test("a package of the same repository is changed in the copy, not read from the original", () => {
  const folder = app("monorepo", {
    "package.json": manifest("node apps/web/test.js", { workspaces: ["apps/*", "packages/*"] }),
    "packages/rules/package.json": `{"name":"@acme/rules","type":"module","exports":"./index.js"}`,
    "packages/rules/index.js": `export const isAdmin = (user) => user.role === "admin";`,
    "apps/web/package.json": `{"name":"web","type":"module"}`,
    "apps/web/test.js": `import { isAdmin } from "@acme/rules"; if (isAdmin({ role: "member" })) process.exit(1);`,
  });
  fs.mkdirSync(path.join(folder, "node_modules/@acme"), { recursive: true });
  fs.symlinkSync("../../packages/rules", path.join(folder, "node_modules/@acme/rules"), "junction");
  const { status, stdout } = check(folder);
  assert.match(stdout, /1 of 1 rule noticed/);
  assert.equal(status, 0);
});

test("an app in a monorepo finds the files around it", () => {
  const folder = app("around", {
    "package.json": `{"name":"root","workspaces":["apps/*"]}`,
    "shared/role.js": `export const boss = "admin";`,
    "apps/web/package.json": manifest("node test.js"),
    "apps/web/src/may.js": `import { boss } from "../../../shared/role.js"; export const isBoss = (user) => user.role === boss;\nexport const isAdmin = (user) => isBoss(user);`,
    "apps/web/test.js": `import { isAdmin } from "./src/may.js"; if (isAdmin({ role: "member" }) || !isAdmin({ role: "admin" })) process.exit(1);`,
  });
  const { stdout, stderr } = check(path.join(folder, "apps/web"));
  assert.match(stdout, /1 of 1 rule noticed/, stderr);
});

test("a picture is linked, on Windows copied, and the original stays", () => {
  const folder = app("picture", { "package.json": manifest("node --version"), "public/logo.png": "picture" });
  const { folders, remove } = makeCopies(folder, 1);
  const linked = fs.lstatSync(path.join(folders[0], "public/logo.png")).isSymbolicLink();
  remove();
  assert.equal(linked, process.platform !== "win32");
  assert.equal(fs.readFileSync(path.join(folder, "public/logo.png"), "utf8"), "picture");
});

test("tests that never end count as noticed", () => {
  const folder = app("endless", {
    "package.json": `{"name":"app","type":"module"}`,
    "a.js": `export const isAdmin = (user) => user.role === "admin";`,
    "test.js": `import { isAdmin } from "./a.js"; if (isAdmin({ role: "x" })) setInterval(() => {}, 1000);`,
  });
  assert.match(check(folder, "--test", "node test.js", "--timeout", "3").stdout, /noticed .*the tests never ended/);
});
