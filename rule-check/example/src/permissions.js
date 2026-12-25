// Who may do what with a purchase order. Every action in orders.js asks here.

const roleActions = {
  member: ["order.read", "order.create"],
  manager: ["order.read", "order.create", "order.approve"],
  admin: ["order.read", "order.create", "order.approve", "order.delete"],
};

export function can(user, action, order) {
  if (!roleActions[user.role].includes(action)) return false;
  if (action === "order.approve") return order.status === "submitted" && order.ownerId !== user.id;
  return true;
}
