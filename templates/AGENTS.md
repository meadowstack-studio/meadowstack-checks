# Project instructions (all coding agents)

An internal web app for [what the company does]. React, TypeScript, Vite.
Each rule has one wording, in this file or in the file it points to.

## Layout

- src/components: the only place UI building blocks live. Screens import from here.
- src/screens: one folder per area of work; each screen is a list, record, form or dashboard.
- src/data: loading and saving; screens never call the network directly.
- src/permissions.ts: every rule about who may do what.
- e2e: end-to-end tests. Never edit dist or generated files.

## Commands

| Task        | Command        |
| ----------- | -------------- |
| Install     | npm install    |
| Run the app | npm run dev    |
| All checks  | npm run check  |
| End to end  | npm run e2e    |
| Format      | npm run format |

## Definition of done

1. npm run check passes.
2. The e2e tests of every screen you touched pass.
3. New behaviour has a test.
4. You looked at screenshots at 390px and 1440px, light and dark.
5. No TODOs, no commented-out code.

## Rules

- Build screens from src/components; never add a new table, dialog or form field elsewhere.
- Colours only through the design tokens; no raw colour values in components.
- Every data view shows four states: loading, error with retry, empty, success.
- Ask permissions through can(action, record); never compare roles in a component.
- The server asks again for every action. Each rule has a test that fails without it.
- Every change of state writes an audit entry.
- Every input has a visible label; one h1 per screen; everything works with a keyboard.
- Tables never scroll sideways on a phone.
- Messages say what to do next, in the app's language.

## Where the rules live

| What                      | Where           |
| ------------------------- | --------------- |
| How to build a new screen | docs/screens.md |
| Why a rule is what it is  | docs/decisions/ |
