const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits
} = require('discord.js');
const Dispute = require('../models/Dispute');
const DealPassport = require('../models/DealPassport');
const { COLORS, ORDER_STATUS } = require('../config/constants');
const { buildCard, v2Payload } = require('../utils/discordUi');
const { recordAudit } = require('./auditService');
const { updateOrderMessage } = require('./orderService');

function disputePermissions(guild, order, settings) {
  const entries = new Map();
  entries.set(guild.roles.everyone.id, { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] });
  for (const id of [order.customerId, order.assignedStaffId, guild.members.me.id].filter(Boolean)) {
    entries.set(id, {
      id,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles]
    });
  }
  for (const id of [settings.managerRoleId, settings.moderatorRoleId].filter(Boolean)) {
    entries.set(id, {
      id,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages]
    });
  }
  return [...entries.values()];
}

function buildModeratorActions(dispute) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`dispute:evidence:${dispute.id}`).setLabel('Request evidence').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`dispute:note:${dispute.id}`).setLabel('Moderator note').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`dispute:close:${dispute.id}:CUSTOMER_FAVOR`).setLabel('Close for customer').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(`dispute:close:${dispute.id}:SELLER_FAVOR`).setLabel('Close for seller').setStyle(ButtonStyle.Danger)
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`dispute:close:${dispute.id}:AGREEMENT`).setLabel('Close by agreement').setStyle(ButtonStyle.Success)
    )
  ];
}

async function openDispute({ client, guild, order, settings, actorId, reason }) {
  if (order.disputeId) throw new Error('A dispute already exists for this order.');
  if ([ORDER_STATUS.COMPLETED, ORDER_STATUS.CANCELLED].includes(order.status)) {
    throw new Error('A dispute cannot be opened from this control because the order is closed.');
  }
  const channel = await guild.channels.create({
    name: `dispute-${order.orderId.toLowerCase()}`,
    type: ChannelType.GuildText,
    parent: settings.disputeCategoryId || settings.orderCategoryId || undefined,
    topic: `DealFlow dispute • ${order.orderId}`,
    permissionOverwrites: disputePermissions(guild, order, settings),
    reason: `Dispute for ${order.orderId}`
  });

  const dispute = await Dispute.create({
    guildId: guild.id,
    orderId: order._id,
    publicOrderId: order.orderId,
    channelId: channel.id,
    openedBy: actorId,
    reason,
    previousOrderStatus: order.status
  });
  const previousStatus = order.status;
  order.disputeId = dispute._id;
  order.status = ORDER_STATUS.DISPUTED;
  order.statusHistory.push({ from: previousStatus, to: ORDER_STATUS.DISPUTED, actorId, reason });
  await order.save();

  const components = [buildCard({
    accentColor: COLORS.DANGER,
    title: `⚖️ Dispute • ${order.orderId}`,
    description: `<@${order.customerId}>${order.assignedStaffId ? ` • <@${order.assignedStaffId}>` : ''}\n\n> ${reason}`,
    sections: [
      `**Customer** <@${order.customerId}>\n**Assigned staff** ${order.assignedStaffId ? `<@${order.assignedStaffId}>` : 'Unassigned'}\n**Product** ${order.productSnapshot.name}`,
      `**Payment** ${order.payment.status}\n**Deadline** ${order.deadline ? `<t:${Math.floor(order.deadline.getTime() / 1000)}:F>` : 'Not set'}\n**Recorded deliveries** ${order.deliveries.length}`,
      '### Neutrality principle\nDealFlow organizes facts and evidence. **Moderators make the decision.**'
    ],
    actions: buildModeratorActions(dispute),
    footer: 'Private channel • Every decision is added to the audit log.'
  })];
  await channel.send(v2Payload(components, {
    allowedMentions: { users: [order.customerId, order.assignedStaffId].filter(Boolean) }
  }));

  await Promise.all([
    recordAudit({ guildId: guild.id, order, actorId, action: 'DISPUTE_OPENED', after: { disputeId: dispute.id, reason } }),
    updateOrderMessage(client, order)
  ]);
  return dispute;
}

async function closeDispute({ client, dispute, order, actorId, outcome }) {
  dispute.status = outcome;
  dispute.closedBy = actorId;
  dispute.closedAt = new Date();
  dispute.resolution = `Closed with outcome ${outcome}`;
  await dispute.save();
  const previousStatus = order.status;
  order.status = dispute.previousOrderStatus;
  order.statusHistory.push({ from: previousStatus, to: order.status, actorId, reason: `Dispute closed: ${outcome}` });
  await order.save();
  if (order.passportId) {
    await DealPassport.updateOne({ _id: order.passportId }, { $set: { disputeResult: outcome } });
  }
  await recordAudit({ guildId: order.guildId, order, actorId, action: 'DISPUTE_CLOSED', after: { outcome } });
  await updateOrderMessage(client, order);
}

module.exports = { buildModeratorActions, closeDispute, openDispute };
