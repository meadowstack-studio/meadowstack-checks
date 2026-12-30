# Meadowstack checks

Free checks for business apps written with a coding agent: orders, approvals, records, any app where people have roles.

- **[Rule check](#which-permission-rules-would-nobody-miss)** deletes your permission rules one by one and shows which ones no test notices.
- **[Screen check](#which-screens-are-hard-to-read)** measures a page and lists faint text, cut names, small targets and 16 more faults.
- **[21 permission checks](checklists/permissions.md)**, each with the way to try it.
- **[AGENTS.md template](templates/AGENTS.md)**: the rules a coding agent needs before it writes such an app.
- **[Two skills for Claude Code](#in-claude-code)**: one attacks the permissions, one plans roles and screens before any code.

The checks run on your computer and [send nothing](#what-runs-and-what-is-sent). MIT licence.

## Which permission rules would nobody miss?

A coding agent that tidies a file can drop a check, and the app still works for everybody who tries it.
A test should notice. This check tells you whether yours do.

Run it in the folder of your app:

```bash
# list the rules it found, run nothing
npx github:meadowstack-studio/meadowstack-checks#v1.0.1 rules --list

# delete them one by one and run your tests after each
npx github:meadowstack-studio/meadowstack-checks#v1.0.1 rules
```

This is the result for the small app in [rule-check/example](rule-check/example), whose tests all pass:

```
noticed  src/orders.js:12       if (!can(user, action, order))
MISSED   src/orders.js:17       order.companyId !== user.companyId
noticed  src/orders.js:22       .filter((order) => order.companyId === user.companyId)
noticed  src/orders.js:27       check(user, "order.approve", order);
noticed  src/orders.js:34       check(user, "order.delete", order);
noticed  src/permissions.js:4   member also gets "order.approve"
noticed  src/permissions.js:4   member also gets "order.delete"
noticed  src/permissions.js:5   manager also gets "order.delete"
noticed  src/permissions.js:10  if (!roleActions[user.role].includes(action))
noticed  src/permissions.js:11  order.status === "submitted"
MISSED   src/permissions.js:11  order.ownerId !== user.id

9 of 11 rules noticed.
```

Without line 17, people open the orders of another company. Without the second one, they approve their own.
Both can disappear today and every test stays green.
The check ends with a prompt for your coding agent that has the missing tests written.

### How it works

1. It copies the app to the temporary folder. Your own files stay as they are.
2. Your tests have to pass in the untouched copy.
3. It takes out one rule and runs the tests. When none fails, the rule is missed.

33 rules and tests of 6 seconds take about a minute and a half.

It knows a rule by its form and its words, in JavaScript and TypeScript:

| In the code                                   | What happens to it              |
| --------------------------------------------- | ------------------------------- |
| `if (!can(user, "order.approve")) throw …`    | it never refuses                |
| `requireAdmin(user);`                         | the call goes                   |
| `router.delete("/:id", requireAdmin, remove)` | the guard goes from the route   |
| `order.status === "draft" && isMine`          | one condition always holds      |
| `return user.role === "admin";`               | the answer is always yes        |
| `where: { id, companyId }`                    | the company goes from the query |
| `member: ["order.read"]`                      | the role gets one action more   |

### Options

| Option                                 | What it is for                                                                |
| -------------------------------------- | ----------------------------------------------------------------------------- |
| `rules src/orders.ts src/api`          | only these files and folders; `src/orders.ts:22` is one rule                  |
| `--test "vitest related {file} --run"` | the command that runs your tests; `{file}` is the changed file and saves time |
| `--asks mayEdit --guards stopUnless`   | your own functions that answer yes or no, and those that refuse               |
| `--ignore isAdminPage`                 | names that are no permission rules in your app                                |
| `--every-cell`                         | every gap in a large table of roles, one by one                               |
| `--workers 1`                          | one copy at a time, when tests share a database or a port                     |
| `--timeout 600`                        | the longest run of the tests, in seconds                                      |
| `--json`                               | the result as JSON                                                            |

Without `--test` it runs Vitest or Jest when the app has one, else `npm test`.
It ends with 0 when every rule was noticed, 1 when one was missed and 2 when it could not run.

### What it cannot see

- It goes by words, so read `--list` first. A rule under an unusual name is not there until you name it with `--asks` or `--guards`.
- Wrappers such as `withAuth(handler)`, SQL in strings and the database's own policies are not tried.
- A test that fails by chance counts as noticed. Run a doubtful rule once more by its line.
- A noticed rule has a test. That does not say the rule is right, or that none is missing.
- Your tests run many times. When they use a real database, they use it here as well.

The idea is mutation testing, narrowed to permissions. To try every line of your code, use [Stryker](https://stryker-mutator.io).

## Which screens are hard to read?

**In the browser.** Open your page, copy the whole of [screen-check.js](screen-check/screen-check.js) into the console and press Enter.
Chrome asks you to type `allow pasting` the first time.
`screenCheck.outline(2)` frames the elements of finding 2 and `copy(screenCheck.prompt())` copies the findings as a task for your coding agent.

**In the terminal.** This uses the Playwright your app already has:

```bash
npx github:meadowstack-studio/meadowstack-checks#v1.0.1 screen \
  http://localhost:5173/orders --width 390,1440 --dark
```

This is the result for [one small page](screen-check/example/orders.html) with four faults:

```
  Faint text (3×)  [contrast]
    #A1A1AA on #FFFFFF at 14px is 2.56:1. Needs 4.5:1.
    thead > tr > th  “Order”
    thead > tr > th  “Customer”
    thead > tr > th  “Total”
    Change the colour in the token or variable these texts share. #76767C reaches 4.5:1.

  Cut text with no way to read the rest  [cut-text]
    the end is cut off and nothing shows it. Needs the whole text on hover, on focus and on a tap.
    tr > td > div.customer  “Harbour Lane Furniture”
    Show the whole text in a tooltip when it is really cut. When every row is cut, widen the column.

  Numbers in a table that do not line up  [table-numbers]
    column “Total”: not aligned to the right, figures of different widths. Needs right-aligned, with figures of one width.
    tbody > tr > td  “$1,420.00”
    Give the column text-align: right and font-variant-numeric: tabular-nums, its header as well.

  Control with no name  [no-name]
    a control without a word. Needs a name for people who hear the page.
    main > button.new
    Add an aria-label that says what it does.
```

Pages behind a sign-in need `--storage-state`, a [state saved by Playwright](https://playwright.dev/docs/auth).
`--skip contrast,one-h1` leaves rules out and `--scale 12,14,16,20,28` checks the text sizes against your own.

**In your tests.**

```bash
npm install --save-dev github:meadowstack-studio/meadowstack-checks#v1.0.1
```

```js
import { expect, test } from "@playwright/test";
import { checkScreen } from "meadowstack-checks/playwright";

test("orders read well", async ({ page }) => {
  await page.goto("/orders");
  expect(await checkScreen(page)).toEqual([]);
});
```

### The 19 rules

| Rule              | What it finds                                                 | From     |
| ----------------- | ------------------------------------------------------------- | -------- |
| `contrast`        | text under 4.5:1 against its background, large text under 3:1 | WCAG AA  |
| `target-size`     | a control under 24 × 24px with no room around it              | WCAG AA  |
| `overflow`        | a page wider than the window; WCAG measures it at 320px       | WCAG AA  |
| `label-in-name`   | a name for screen readers that leaves out the visible words   | WCAG A   |
| `no-name`         | a button, link or field with no name                          | WCAG A   |
| `hidden-focus`    | something invisible that takes the keyboard's focus           | WCAG AA  |
| `touch-target`    | a control under 44 × 44px in a window narrower than 640px     | WCAG AAA |
| `reduced-motion`  | movement that goes on when the person asked for less          | WCAG AAA |
| `heading-order`   | an `h3` right after an `h1`                                   | practice |
| `one-h1`          | no main heading, or more than one                             | practice |
| `landmark-unique` | two navigations with the same name                            | practice |
| `small-text`      | words under 12px                                              | ours     |
| `cut-text`        | a name cut with an ellipsis and no way to read the rest       | ours     |
| `table-numbers`   | amounts that do not line up under each other                  | ours     |
| `sticky-head`     | a table of more than 20 rows whose header scrolls away        | ours     |
| `table-scroll`    | a table that scrolls sideways on a wide screen                | ours     |
| `row-heights`     | a field and a button of different heights in one row          | ours     |
| `nested-radius`   | a picture whose corner does not follow the frame around it    | ours     |
| `type-scale`      | a text size outside the ones you allow, with `--scale` only   | ours     |

### What it cannot see

- It reads the page as it stands: one width, one theme, what is open. Open the dialog before you check it.
- Text on a picture or a gradient is counted, never judged.
- Shadow roots, frames and movement made by scripts are not read.
- It measures with the fonts of the computer it runs on. Figures can line up on a Linux server and not on a Mac.
- It does not replace [axe](https://github.com/dequelabs/axe-core) or a person with a keyboard and a screen reader.

## In Claude Code

```
/plugin marketplace add meadowstack-studio/meadowstack-checks
/plugin install meadowstack-checks@meadowstack
```

- `/meadowstack-checks:review-permissions` maps the roles, writes attacks as tests, and proves with the rule check that the tests notice.
- `/meadowstack-checks:plan-screens` asks seven questions at most, then writes one page: records, states, permissions and screens.

Three things to ask once it is installed:

- "Review the permissions of this app and find the rules no test would miss."
- "Which rules in `src/orders.ts` could disappear without a failing test?"
- "We need an app for purchase requests with approvals. Plan the roles and screens before any code."

Codex reads the same skills from `.agents/skills` in your repository. Copy the two folders in [skills](skills) there.
Any agent can follow [AGENTS.md](templates/AGENTS.md). [CLAUDE.md](templates/CLAUDE.md) points Claude Code to it.

## What runs and what is sent

- The rule check runs your own test command, in copies in the temporary folder. The copies include your `.env` files and are deleted at the end.
- The screen check opens the addresses you give it in Chromium. In the console it only reads the page.
- Both send nothing: no usage data, no code, no result.
- `npx` downloads this repository from GitHub and TypeScript from npm.
- The skills are text files for your coding agent. They tell it to run the rule check and to write tests in your app.

Needs Node 20.11 or newer. Tested on Linux with Node 20, 22 and 24, on Windows with Node 22 and 24, and on macOS with Node 24.

## Who makes it

[Meadowstack](https://meadowstack.com) is a React framework for business apps that Claude Code, Cursor and Codex build on.
It is paid. These checks are free and work with any app.

A rule was missed or a finding is wrong? [Open an issue](https://github.com/meadowstack-studio/meadowstack-checks/issues) with the shortest code that shows it.

The [MIT licence](LICENSE) covers the code and the texts here. The Meadowstack name and logo stay ours.
