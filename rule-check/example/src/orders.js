import { can } from "./permissions.js";

const start = [
  { id: "A-1", companyId: "acme", ownerId: "mia", status: "submitted", total: 420 },
  { id: "A-2", companyId: "acme", ownerId: "leo", status: "draft", total: 90 },
  { id: "B-1", companyId: "borealis", ownerId: "ida", status: "submitted", total: 1300 },
];
let orders = structuredClone(start);
export const reset = () => (orders = structuredClone(start));

function check(user, action, order) {
  if (!can(user, action, order)) throw new Error("Not allowed");
}

function find(user, id) {
  const order = orders.find((one) => one.id === id);
  if (!order || order.companyId !== user.companyId) throw new Error("Not found");
  return order;
}

export function listOrders(user) {
  return orders.filter((order) => order.companyId === user.companyId);
}

export function approveOrder(user, id) {
  const order = find(user, id);
  check(user, "order.approve", order);
  order.status = "approved";
  return order;
}

export function deleteOrder(user, id) {
  const order = find(user, id);
  check(user, "order.delete", order);
  orders = orders.filter((one) => one !== order);
}
