/*
 * Copies of an app in the temporary folder, so that a rule can be deleted without touching the app itself.
 *
 * Source files are real copies: a linked file would lead the tests back to the original. Installed packages and
 * pictures are only linked. In a monorepo everything around the app is linked too, so ../../tsconfig.base.json is
 * where the app expects it.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const LEFT_OUT = new Set([
  ".git",
  ".next",
  ".nuxt",
  ".turbo",
  ".cache",
  ".vercel",
  ".idea",
  "coverage",
  "playwright-report",
  "test-results",
  "storybook-static",
]);
// Caches inside node_modules stay with the original: a copy writes its own.
const CACHES = new Set([".vite", ".vitest", ".cache", ".vite-temp"]);
const MEDIA = /\.(png|jpe?g|gif|webp|avif|ico|mp4|webm|mov|mp3|wav|woff2?|ttf|otf|pdf|zip|gz|glb|psd)$/i;

/** Links a folder or a file. Windows lets only an administrator link to a file, so there the file is copied. */
function link(target, at) {
  if (fs.statSync(target).isDirectory()) fs.symlinkSync(target, at, "junction");
  else if (process.platform === "win32") fs.copyFileSync(target, at);
  else fs.symlinkSync(target, at);
}
/** The path without links. The native call also spells out the short names of Windows, such as RUNNER~1. */
export const realPath = (file) => fs.realpathSync.native(file);
const inside = (folder, file) => {
  const way = path.relative(folder, file);
  return way !== "" && !way.startsWith("..") && !path.isAbsolute(way);
};

/** The folder of the whole repository: the nearest one up with workspaces or .git, or the app itself. */
export function repositoryOf(app) {
  for (let at = app; ; at = path.dirname(at)) {
    if (fs.existsSync(path.join(at, "pnpm-workspace.yaml")) || fs.existsSync(path.join(at, ".git"))) return at;
    const manifest = path.join(at, "package.json");
    if (fs.existsSync(manifest) && JSON.parse(fs.readFileSync(manifest, "utf8")).workspaces) return at;
    if (path.dirname(at) === at) return app;
  }
}

/** Links every installed package. A package that is a folder of the app itself is led to the copy of that folder. */
function linkPackages(from, to, app, copy) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (CACHES.has(entry.name)) continue;
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (entry.isDirectory() && entry.name.startsWith("@")) {
      linkPackages(source, target, app, copy);
      continue;
    }
    if (!fs.existsSync(source)) continue;
    const real = realPath(source);
    const own = entry.isSymbolicLink() && inside(app, real) && !path.relative(app, real).includes("node_modules");
    if (own) fs.symlinkSync(path.join(copy, path.relative(app, real)), target, "junction");
    else link(source, target);
  }
}

function copyFolder(from, to, app, copy) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (LEFT_OUT.has(entry.name)) continue;
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (entry.name === "node_modules") linkPackages(source, target, app, copy);
    else if (entry.isDirectory()) copyFolder(source, target, app, copy);
    else if (!fs.existsSync(source) || (!entry.isFile() && !entry.isSymbolicLink())) continue;
    else if (entry.isSymbolicLink() || MEDIA.test(entry.name)) link(source, target);
    else fs.copyFileSync(source, target);
  }
}

/** Makes one copy and returns the folder of the app in it. */
function copyApp(app, to) {
  const repository = repositoryOf(app);
  const copy = path.join(to, path.basename(repository), path.relative(repository, app));
  let from = repository;
  let at = path.join(to, path.basename(repository));
  for (const next of path.relative(repository, app).split(path.sep).filter(Boolean)) {
    fs.mkdirSync(at, { recursive: true });
    for (const name of fs.readdirSync(from))
      if (name !== next && !LEFT_OUT.has(name) && fs.existsSync(path.join(from, name)))
        link(path.join(from, name), path.join(at, name));
    from = path.join(from, next);
    at = path.join(at, next);
  }
  copyFolder(app, copy, app, copy);
  return copy;
}

/** Several copies at once. `remove` deletes them; links go, what they point to stays. */
export function makeCopies(app, count) {
  const root = realPath(app);
  // Only the owner may read the folder: a copy holds the app's .env files too.
  const home = fs.mkdtempSync(path.join(realPath(os.tmpdir()), "rule-check-"));
  // Windows frees the files of a stopped process a moment later, hence the retries.
  const remove = () => fs.rmSync(home, { recursive: true, force: true, maxRetries: 10 });
  try {
    return {
      folders: Array.from({ length: count }, (_, index) => copyApp(root, path.join(home, String(index + 1)))),
      remove,
    };
  } catch (error) {
    remove();
    throw error;
  }
}
