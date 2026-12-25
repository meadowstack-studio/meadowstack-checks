---
name: plan-screens
description: Talk through what a business app or a new part of it must do before any code (who uses it, what they work on, who may do what, which screens) and write it down as one page. Use when somebody describes an app or a feature in their own words, such as "we need an app for orders".
---

# Plan the screens: a short conversation, then one page

People describe an app in the words of their trade. Turn that into the four things every later step needs:
the entities, their states, the permissions and the screens. Write no screen code in this skill.

## 1. Ask

One message, seven questions at most. Skip what was already said.

1. Who uses it, by role: who asks, who decides, who only reads? Is anybody from outside the company?
2. What do they work on, and which three to six facts does each thing have?
3. What happens to each thing, in order: draft, submitted, approved, shipped, paid? Who moves it on, and what follows a rejection?
4. What must each role never see: costs, margins, wages, other clients' records?
5. Does anything leave the app as paper or a file?
6. Which numbers does somebody look at every week?
7. Which language do people work in?

Wait for the answers. Where one is missing, take the smaller option and say so.

## 2. Write one page

Save it as `docs/plan.md`, or where the app keeps such notes.

**Entities.** The name people use, the facts, the states in order, and who moves each state on.

**Permissions.** A table with roles as rows and actions as columns: yes, no, or the condition.
Name actions by entity and verb, such as `order.approve`. Add the rules about the record itself:

- it belongs to the person's company;
- nobody approves their own;
- only a draft can be edited or deleted.

A fact some role must never see, such as a margin, gets an action of its own: `margin.read`.
Every action in this table needs a check on the server and a test that expects the refusal.

**Screens.** One row each: name, type, who opens it, and its one main action.

| People say                       | Type      | What it needs                                           |
| -------------------------------- | --------- | ------------------------------------------------------- |
| "all orders", "a list of"        | list      | search, filters, the record one click away              |
| "what waits for me"              | queue     | one item with its facts and the decision                |
| "the order", "the customer"      | record    | its state, the facts, the history, the next step        |
| "new", "edit"                    | form      | a visible label on every field, one submit button       |
| "how are we doing"               | overview  | three to five figures, then what needs attention        |
| "the board", "the calendar"      | workspace | changes in place, and a way to do each one by keyboard  |
| "messages", "requests that came" | inbox     | a list beside the thread                                |
| "settings"                       | settings  | one section for each subject, saved where it is changed |

Every screen with data has four states: loading, an error with a retry, empty with the next step, and the data.

**The rest.** What leaves the app as paper or a file, how each weekly figure is counted, and the language.

## 3. Show it and ask once

Reply with the permission table, the screens, and every choice you made where nobody answered.
Ask for one yes. Build only after it, one screen at a time, and start with the record everything else hangs on.

## Done when

- Every state but the last has somebody who moves it on, and every action has a role that may take it.
- No role from outside the company holds an action about costs, margins or wages.
- Each screen has one main action and a type from the table.
