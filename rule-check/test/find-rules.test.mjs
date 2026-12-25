import assert from "node:assert/strict";
import { test } from "node:test";
import ts from "typescript";
import { findRules, withoutRule } from "../find-rules.mjs";

/** The rules of one file as "kind: the file without it", on one line. */
const without = (text, path = "src/orders.ts", options) => {
  const { rules } = findRules(ts, [{ path, text }], options);
  return rules.map((rule) => {
    const changed = withoutRule(text, rule);
    const { parseDiagnostics } = ts.createSourceFile(path, changed, ts.ScriptTarget.Latest, true);
    assert.deepEqual(parseDiagnostics.map(String), [], `does not parse: ${changed}`);
    return `${rule.kind}: ${changed.replace(/\s+/g, " ").trim()}`;
  });
};
const none = (text, path) => assert.deepEqual(without(text, path), []);

test("a refusal never refuses", () => {
  assert.deepEqual(without(`if (!can(user, "order.approve")) throw new Error("No");`), [
    `refusal: if (false) throw new Error("No");`,
  ]);
  assert.deepEqual(without(`if (user.role !== "admin") return res.status(403).end();`), [
    `refusal: if (false) return res.status(403).end();`,
  ]);
  assert.deepEqual(without(`if (!session) { return Response.json({ error: "Unauthorized" }, { status: 401 }); }`), [
    `refusal: if (false) { return Response.json({ error: "Unauthorized" }, { status: 401 }); }`,
  ]);
  assert.deepEqual(without(`if (!user) { res.status(401).json({}); return; }`), [
    `refusal: if (false) { res.status(401).json({}); return; }`,
  ]);
  assert.deepEqual(without(`if (!session) redirect("/login");`, "app/page.tsx"), [
    `refusal: if (false) redirect("/login");`,
  ]);
});

test("only the part of an “or” that asks about the person goes", () => {
  assert.deepEqual(without(`if (!order || order.companyId !== user.companyId) throw new Error("Not found");`), [
    `refusal: if (!order || false) throw new Error("Not found");`,
  ]);
});

test("a guard goes, by its name or by what it does", () => {
  assert.deepEqual(without(`requireAdmin(user);`), [`guard: ;`]);
  assert.deepEqual(without(`await throwIfNotAllowed(user, "team", "delete");`), [`guard: ;`]);
  const own = `function stop(user) { if (!isOwner(user)) throw new Error("No"); }\nstop(user);`;
  assert.deepEqual(without(own), [
    `refusal: function stop(user) { if (false) throw new Error("No"); } stop(user);`,
    `guard: function stop(user) { if (!isOwner(user)) throw new Error("No"); } ;`,
  ]);
});

test("your own names count when you give them", () => {
  none(`stopUnless(user, "manager");`);
  assert.deepEqual(without(`stopUnless(user, "manager");`, "src/a.ts", { guards: ["stopUnless"] }), [`guard: ;`]);
  assert.deepEqual(without(`if (!approves(user)) throw new Error("No");`, "src/a.ts", { asks: ["approves"] }), [
    `refusal: if (false) throw new Error("No");`,
  ]);
  assert.deepEqual(without(`requireAdmin(user);`, "src/a.ts", { ignore: ["requireAdmin"] }), []);
});

test("middleware leaves the route", () => {
  assert.deepEqual(without(`router.delete("/orders/:id", requireAdmin, remove);`), [
    `middleware: router.delete("/orders/:id", remove);`,
  ]);
  assert.deepEqual(without(`app.use("/admin", requireRole("admin"));`), [`middleware: ;`]);
});

test("every part of an answer is a rule of its own", () => {
  assert.deepEqual(
    without(`const canApprove = (user, order) => order.status === "submitted" && order.ownerId !== user.id;`),
    [
      `condition: const canApprove = (user, order) => true && order.ownerId !== user.id;`,
      `condition: const canApprove = (user, order) => order.status === "submitted" && true;`,
    ],
  );
  assert.deepEqual(without(`export function isAdmin(user) { return user.role === "admin"; }`), [
    `answer: export function isAdmin(user) { return true; }`,
  ]);
  assert.deepEqual(without(`const policies = { "note:delete": (user, note) => note.authorId === user.id };`), [
    `answer: const policies = { "note:delete": (user, note) => true };`,
  ]);
});

test("a query loses whose records it reads", () => {
  assert.deepEqual(without(`db.order.findFirst({ where: { id, companyId } });`), [
    `filter: db.order.findFirst({ where: { id, } });`,
  ]);
  assert.deepEqual(without(`db.order.findMany({ where: { companyId } });`), [
    `filter: db.order.findMany({ where: { } });`,
  ]);
  assert.deepEqual(without(`db.select().from(orders).where(and(eq(orders.id, id), eq(orders.companyId, company)));`), [
    `filter: db.select().from(orders).where(and(eq(orders.id, id), undefined));`,
  ]);
  assert.deepEqual(without(`supabase.from("orders").select().eq("id", id).eq("company_id", company);`), [
    `filter: supabase.from("orders").select().eq("id", id);`,
  ]);
  assert.deepEqual(without(`Order.findOne({ _id: id, companyId });`), [`filter: Order.findOne({ _id: id, });`]);
  assert.deepEqual(without(`query(orders, where("ownerId", "==", user.id), limit(10));`), [
    `filter: query(orders, limit(10));`,
  ]);
  assert.deepEqual(without(`const mine = orders.filter((order) => order.ownerId === user.id);`), [
    `filter: const mine = orders.filter((order) => true);`,
  ]);
});

test("a role gets each action it does not have", () => {
  const table = `const rolePermissions = { member: ["order.read"], admin: ["order.read", "order.delete"] };`;
  assert.deepEqual(without(table), [
    `table: const rolePermissions = { member: [...(["order.read"]), "order.delete"], admin: ["order.read", "order.delete"] };`,
  ]);
});

test("a large table gives each action to one role, and to all of them when asked", () => {
  const actions = Array.from({ length: 12 }, (_, index) => `"a${index}"`);
  const text = `const roles = { a: [], b: [], c: [], admin: [${actions}] };`;
  assert.equal(without(text).length, 12);
  assert.equal(without(text, "src/a.ts", { everyCell: true }).length, 36);
});

test("a check whose result is used is named, not tried", () => {
  const { rules, unsure } = findRules(ts, [{ path: "a.ts", text: `const user = await requireUser(); save(user);` }]);
  assert.deepEqual(rules, []);
  assert.equal(unsure[0].code, "user = await requireUser()");
});

test("what only looks like a rule is left alone", () => {
  none(`if (!name) throw new Error("Name is missing");`);
  none(`if (req.method !== "POST") return res.status(405).send("Method not allowed");`);
  none(`const company = companies.find((company) => company.id === order.companyId);`);
  none(`if (member.role !== role) member.role = role;`);
  none(`const canShare = "share" in navigator; if (canShare) share();`);
  none(`if (!isAllowedFileType(file)) throw new Error("Wrong type");`);
  none(`await checkAndRemoveUser(user, team);`);
  none(`api.interceptors.request.use(authInterceptor);`);
  none(`if (session) redirect(AFTER_LOGIN);`, "app/page.tsx");
  none(`export const Row = () => (canEdit ? <button>Edit</button> : null);`, "src/row.tsx");
  none(`export function useLeaveGuard(dirty) { if (!dirty) return; stay(); }`, "src/use-leave-guard.ts");
});
