import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replaceAll("\r\n", "\n");
const readme = read("README.md");
const { version } = JSON.parse(read("package.json"));
const texts = fs
  .readdirSync(root, { recursive: true })
  .map((file) => file.split(path.sep).join("/"))
  .filter((file) => file.endsWith(".md") && !file.includes("node_modules"));

test("one version everywhere", () => {
  assert.equal(JSON.parse(read(".claude-plugin/plugin.json")).version, version);
  assert.equal(/^## (\S+)/m.exec(read("CHANGELOG.md"))[1], version);
  for (const file of texts)
    for (const [, named] of read(file).matchAll(/meadowstack-checks(?:#|\/blob\/)v(\d+\.\d+\.\d+)/g))
      assert.equal(named, version, file);
});

test("the README and the command name the same options", () => {
  const optionsOf = (text) => new Set(text.match(/--[a-z][a-z-]+/g));
  const help = optionsOf(execFileSync(process.execPath, [path.join(root, "cli.mjs"), "--help"], { encoding: "utf8" }));
  const others = ["--version", "--help", "--save-dev", "--run"];
  const named = optionsOf(readme);
  for (const option of others) (help.delete(option), named.delete(option));
  assert.deepEqual([...named].sort(), [...help].sort());
});

test("the README names every rule of the screen check and counts right", () => {
  const list = /const RULES = \{([\s\S]*?)\};/.exec(read("screen-check/screen-check.js"))[1];
  const rules = [...list.matchAll(/^\s+"?([a-z0-9-]+)"?:/gm)].map((match) => match[1]);
  for (const rule of rules) assert.ok(readme.includes(`| \`${rule}\``), rule);
  assert.ok(readme.includes(`### The ${rules.length} rules`));
  const checks = read("checklists/permissions.md").match(/^- \[ \]/gm).length;
  assert.ok(readme.includes(`[${checks} permission checks]`));
});

test("every link to a file or a heading here leads somewhere", () => {
  const anchors = new Set(
    [...readme.matchAll(/^#+ (.+)$/gm)].map(([, title]) =>
      title
        .toLowerCase()
        .replace(/[^\w\s-]/g, "")
        .trim()
        .replace(/\s/g, "-"),
    ),
  );
  for (const file of texts)
    for (const [, link] of read(file).matchAll(/\]\((?!https?:)([^)]+)\)/g)) {
      if (link.startsWith("#")) assert.ok(anchors.has(link.slice(1)), `${file}: ${link}`);
      else assert.ok(fs.existsSync(path.join(root, path.dirname(file), link)), `${file}: ${link}`);
    }
});
