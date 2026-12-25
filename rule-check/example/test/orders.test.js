import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { approveOrder, deleteOrder, listOrders, reset } from "../src/orders.js";

const member = { id: "leo", role: "member", companyId: "acme" };
const manager = { id: "ben", role: "manager", companyId: "acme" };
const admin = { id: "eva", role: "admin", companyId: "acme" };

beforeEach(reset);

test("people see the orders of their own company", () => {
  assert.deepEqual(
    listOrders(member).map((order) => order.id),
    ["A-1", "A-2"],
  );
});

test("a manager approves a submitted order", () => {
  assert.equal(approveOrder(manager, "A-1").status, "approved");
});

test("a member cannot approve", () => {
  assert.throws(() => approveOrder(member, "A-1"), /Not allowed/);
});

test("a draft cannot be approved", () => {
  assert.throws(() => approveOrder(manager, "A-2"), /Not allowed/);
});

test("an admin deletes an order, a manager and a member cannot", () => {
  assert.throws(() => deleteOrder(manager, "A-2"), /Not allowed/);
  assert.throws(() => deleteOrder(member, "A-2"), /Not allowed/);
  deleteOrder(admin, "A-2");
  assert.equal(listOrders(admin).length, 1);
});
