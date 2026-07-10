const { PermissionFlagsBits } = require('discord.js');

function hasRole(member, roleId) {
  return Boolean(roleId && member.roles?.cache?.has(roleId));
}

function isAdministrator(member) {
  return member.permissions?.has(PermissionFlagsBits.Administrator) || false;
}

function canConfigureShop(member) {
  return isAdministrator(member) || member.permissions?.has(PermissionFlagsBits.ManageGuild);
}

function isManager(member, settings) {
  return isAdministrator(member) || canConfigureShop(member) || hasRole(member, settings?.managerRoleId);
}

function isModerator(member, settings) {
  return isManager(member, settings) || hasRole(member, settings?.moderatorRoleId);
}

function isStaff(member, settings) {
  return isManager(member, settings) || hasRole(member, settings?.staffRoleId);
}

function canManageOrder(member, order, settings) {
  return isManager(member, settings) || order.assignedStaffId === member.id;
}

function canViewOrder(member, order, settings) {
  return order.customerId === member.id || canManageOrder(member, order, settings) || isModerator(member, settings);
}

module.exports = {
  canConfigureShop,
  canManageOrder,
  canViewOrder,
  isAdministrator,
  isManager,
  isModerator,
  isStaff
};
