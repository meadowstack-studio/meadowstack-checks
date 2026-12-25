# Templates

Two files for the root of your app. An agent reads them before every task.

1. Copy `AGENTS.md`. Cursor, Codex and most other agents read it.
2. Copy `CLAUDE.md` as well when somebody uses Claude Code. It points to `AGENTS.md`, so each rule has one place.
3. Change the first paragraph, the layout and the commands to what your app really has.
4. Take out the lines that point to files you do not have.

Keep `AGENTS.md` under about 100 lines. When you correct the agent twice for the same thing, add it as a rule.

The reasons behind each part: [AGENTS.md for React business apps](https://meadowstack.com/guides/agents-md-for-react-business-apps/).
