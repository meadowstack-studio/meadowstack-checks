---
name: review-permissions
description: Attack an app's permission rules with tests and find the rules no test would miss. Use after adding or changing a role, an action or a screen with data, before a release, and when asked to review permissions, authorization, access control, roles or tenant isolation.
---

# Review permissions: attack the rules, then prove that the tests notice

The usual fault of an app written by a coding agent is a missing check, not an injection.
Somebody reads another company's order, or an action runs with no rule behind it.
Write attacks that must fail, run them, then delete the rules one by one and see whether the tests notice.

## 1. Map what to attack (read, change nothing yet)

- The roles, and which of them are external: a client, a customer, a guest, a supplier.
- The actions of each entity, and the place where each one is allowed or refused on the server.
- What ties a record to somebody: `companyId`, `teamId`, `ownerId`, `clientId`, `requesterId`.
  A record with no such field that external people can reach is a finding by itself.
- The functions, routes and server actions that read or change data without asking about permission.

Then list the rules the app has in its code:

```bash
node "${CLAUDE_PLUGIN_ROOT}/cli.mjs" rules --list
```

If the list misses the app's own functions, name them: `--asks mayEdit --guards stopUnless`.
When it finds no TypeScript, or outside Claude Code, use `npx github:meadowstack-studio/meadowstack-checks#v1.0.1 rules` instead.

Write the attacks as a short table: who, what, against which record, and the refusal you expect.

## 2. Write the attacks

One test file, beside the app's other tests and in their style. Cover what the app has:

1. **Another company**: list, open, change, delete and export a record that belongs to somebody else.
2. **Another role**: each role tries the actions it does not have, on a real record.
3. **Your own record**: the author approves it. A rejection arrives without a reason.
4. **The wrong state**: approve twice, edit what is approved, cancel what has shipped.
5. **Internal data**: an external role reads costs, margins, wages and other clients in every response.
6. **The allowed case**: the same person does the allowed thing, so the refusal comes from the rule and not from a broken test.

Call the same function or route the app uses, signed in as that person. Expect the refusal and unchanged data.
A hidden button proves nothing.

## 3. Prove that the tests notice

```bash
node "${CLAUDE_PLUGIN_ROOT}/cli.mjs" rules
```

It copies the app to the temporary folder, deletes one rule at a time there and runs the app's tests.
It changes no file of the app and sends nothing.
Its second line says when it takes minutes. Then run it in the background, or one folder at a time: `rules src/api`.
A line with MISSED is a rule that can disappear in any later change. Write a test for each and run it again.
For one rule, give its place: `rules src/orders.ts:22`.

## 4. Go through what tests cannot see

Read `${CLAUDE_PLUGIN_ROOT}/checklists/permissions.md`: 21 checks with the way to try each one.
Outside Claude Code it is at https://github.com/meadowstack-studio/meadowstack-checks/blob/v1.0.1/checklists/permissions.md.
They cover sessions, files, the database's own policies, secrets, assistants and history.
Answer each with yes, no, or not checked, and say how you know.

## 5. Report

- The attacks that got through: who, what, which record, and the missing rule.
- The rules that were missed at first, and the test each one has now.
- The checks answered with no or not checked.
- What nobody tested: the real database and the real sign-in, when the tests use stand-ins.

## Fixing a finding

Fix the rule on the server, never by hiding a button. Keep the attack: it is the regression test now.
Do not weaken a rule to make a test pass. When a rule itself looks wrong, ask the person first.
