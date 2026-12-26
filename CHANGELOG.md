# Changelog

## 1.0.1

The rule check runs on Windows, without WSL and without administrator rights.

- Pictures and files around the app are copied there, because Windows lets only an administrator link to a file.
- Tests that never end are stopped together with everything they started.
- A path may be written with backslashes: `rules src\orders.ts:22`.

## 1.0.0

The first version: the rule check, the screen check with 19 rules, 21 permission checks, the `AGENTS.md` template and two skills for Claude Code.
