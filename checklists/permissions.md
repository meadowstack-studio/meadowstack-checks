# Permissions checklist for apps built with AI

21 checks. Each one says why it matters and how to check it. Tick what you have tried, not what you believe.

From https://meadowstack.com/tools/permissions-checklist/

## Who is signed in

- [ ] The server takes the person and their role from a session it validates on every request.
  - Why: A user id or role that the browser sends can be edited before it is sent, so it proves nothing.
  - How to check: Copy a request from the Network tab, change the user id or role in its body or headers and send it again. The server must act as the person who is signed in, or refuse.
- [ ] The development sign-in, the seeded people and any switch that turns you into someone else are gone.
  - Why: A sign-in that takes any password, or a switch to another person, is not authentication.
  - How to check: Search the code for the stub sign-in, the person switcher and the seeded passwords, then try a seeded account on the production build. It must not get in.
- [ ] Signing out ends the session on the server, not only in the browser.
  - Why: A session the server still accepts after sign-out works for anyone who copied it.
  - How to check: While signed in, copy a request from the Network tab as cURL, which carries the session. Sign out, run the command in a terminal and expect a refusal (401).

## Every action is checked on the server

- [ ] Every action the screen hides from a role is refused by the api for that role.
  - Why: A hidden button or a disabled field is not a rule: anyone with the developer tools or a script can call the api directly.
  - How to check: As an admin, copy the request behind an admin-only action, such as deleting a record. Send it signed in as the lowest role and expect a refusal (403), with nothing changed.
- [ ] The server validates every input again and works out prices and totals itself.
  - Why: A rule that lives only in the form, such as a required field or a positive quantity, is skipped by a request sent by hand.
  - How to check: Send a save request by hand with a negative quantity, a lower price and an empty required field. Expect a refusal with a message, and nothing saved.
- [ ] The api refuses the steps the workflow does not allow, such as approving your own record.
  - Why: The screen offers only the next allowed step, but a request can ask for any step at any time.
  - How to check: As the author of a record, send its approve request by hand, then approve a record that is already approved and reject one without a reason. All three must be refused.
- [ ] A test calls every action as each role that may not take it and expects a refusal.
  - Why: Asked for a feature, a coding agent often adds the check to the interface only, and a test finds the missing server check before people do.
  - How to check: Find the test, or ask your coding agent to write it: for every action, sign in as each role without the permission, call the api and assert a refusal. Make sure it runs in CI.

## One company's data stays with it

- [ ] A record of another company cannot be read, changed or deleted through its id.
  - Why: The screen lists only your company's records, but an api that skips the ownership check answers for any id it is given.
  - How to check: Signed in to company A, take the id of a company B record and request it directly, for example `GET /api/orders/123`. Then send an update and a delete for it. Expect 404 or 403 each time, and no change in company B.
- [ ] Lists, search, counts and exports return only the signed-in company's records.
  - Why: Filtering in the browser still sends every company's records to it, where the Network tab shows them all.
  - How to check: Signed in to company A, load a list, run a search and an export with the Network tab open. No response may contain a company B record, even one the screen does not show.
- [ ] The database enforces the same rules with row-level security, and the api's database role cannot skip them.
  - Why: A superuser, a role with `BYPASSRLS` and a table's owner (unless row-level security is forced) skip the policies, and then they protect nobody.
  - How to check: In PostgreSQL, check that the api's role has `rolsuper` and `rolbypassrls` false in `pg_roles`, and that every table with app data has row-level security on, forced where that role owns the table. A query as that role without a signed-in person must return no rows.
- [ ] Uploaded files are served only after the record's permission check, through links that expire.
  - Why: A file address that works for anyone who has it skips every rule its record has.
  - How to check: Copy a file's download address and open it in a private window where you are signed out, then again after the link should have expired. Both must be refused.

## What each role can see and change

- [ ] External roles, such as a client or a guest, never receive internal costs, margins or other clients' records.
  - Why: Roles change the data, not only the menu: a column the screen hides still leaks when the response carries it.
  - How to check: Sign in as an external role and read the responses in the Network tab for lists, details, notifications, search and the assistant. Internal fields must be missing from the data, not just hidden on screen.
- [ ] Only admins can change roles, and nobody can raise their own.
  - Why: If people can edit their own role through the api, every other rule on this list is one request away.
  - How to check: As the lowest role, send the request that changes a person's role by hand, with your own id and the admin role. Expect a refusal, and the same role after you sign in again.

## Secrets and keys

- [ ] No secret is in the code, the repository's history or anything the browser downloads.
  - Why: Everything sent to the browser is public, and with Vite every variable whose name starts with `VITE_` is compiled into the bundle.
  - How to check: Build for production and search the output for the first characters of each key: the database password, service keys, the model key, webhook secrets. Then run a secret scanner over the repository's history.
- [ ] Secrets live only in the server's environment variables, one key per purpose and environment, and any leaked key has been rotated.
  - Why: A key that has been in a commit, a log or a chat with a coding agent is leaked, whatever the repository's visibility.
  - How to check: In the host's settings, check that test and live keys differ and that each service has its own. Rotate every key that was ever committed, logged or pasted into a chat.

## AI, integrations and the MCP server

- [ ] The browser never calls the AI model: your server does, with a key the browser never sees.
  - Why: A model key that the page holds can be copied by anyone who opens it.
  - How to check: Use the assistant with the Network tab open. Requests go to your own api, never straight to the model's provider, and no response or file contains the model key.
- [ ] A change from the assistant, a script or the MCP server waits for a person's yes and runs as that person, with the same checks.
  - Why: An assistant that writes with wider rights than the person skips every permission that person has.
  - How to check: Signed in as a role that may not edit a record, ask the assistant to change it. Expect a refusal, or a proposal that the api refuses when you confirm it.
- [ ] The assistant's answers and the MCP server's tools return only what the person may see.
  - Why: An assistant that reads with an admin's rights can repeat another company's records or internal costs in an answer.
  - How to check: As an external role, ask the assistant about another client's records and about costs and margins, and call the MCP server's read tools with that person's key. Nothing may come back that their own pages do not show.
- [ ] Keys for integrations and the MCP server have the least rights that work, can be revoked, and every call is logged.
  - Why: Reading is the default and writing a separate choice, so a leaked key can do little, and the log shows what it did.
  - How to check: Make a read-only key and call a write tool with it: refused. Revoke the key and call again: refused. Then find both calls in the log with the key's owner, the tool and the result.

## History and audit

- [ ] Every change of state writes a history entry: who, what, when and, where one is required, the reason.
  - Why: A change that writes no entry is a bug, and without the entry nobody can say who did what.
  - How to check: Edit, approve and reject a record and change a person's role, then read the history: one entry for each, with the person, the time and the reason for the rejection.
- [ ] History is written in the same transaction as the change, and the app's database role cannot edit or delete it.
  - Why: A history that the app can rewrite, or that can disagree with the data, proves nothing.
  - How to check: As the api's database role, try to update and to delete a history row: both must be refused (revoke update and delete on the table). In a test, make the history write fail and expect the change itself to roll back.
