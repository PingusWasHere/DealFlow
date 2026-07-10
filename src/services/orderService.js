const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits
} = require('discord.js');
const GuildSettings = require('../models/GuildSettings');
const Order = require('../models/Order');
const StaffMember = require('../models/StaffMember');
const { ORDER_STATUS } = require('../config/constants');
const {
  buildNoticeComponents,
  buildOrderComponents,
  buildPassportComponents,
  v2EditPayload,
  v2Payload
} = require('../utils/discordUi');
const { safeChannelName } = require('../utils/format');
const logger = require('../config/logger');
const { recordAudit } = require('./auditService');
const { createPassport } = require('./passportService');
const { refreshFlowPulse } = require('./flowPulseService');
const { recordConversionEvent } = require('./conversionService');
const { releaseProductInventory, reserveProductInventory } = require('./inventoryService');

async function nextOrderId(guildId) {
  const settings = await GuildSettings.findOneAndUpdate(
    { guildId },
    { $inc: { orderSequence: 1 } },
    { new: true }
  );
  if (!settings) throw new Error('DealFlow must be configured with /shop setup before accepting orders.');
  return `DF-${String(settings.orderSequence).padStart(4, '0')}`;
}

function buildPermissionOverwrites(guild, customerId, settings) {
  const overwrites = new Map();
  overwrites.set(guild.roles.everyone.id, {
    id: guild.roles.everyone.id,
    deny: [PermissionFlagsBits.ViewChannel]
  });
  overwrites.set(customerId, {
    id: customerId,
    allow: [
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.ReadMessageHistory,
      PermissionFlagsBits.AttachFiles,
      PermissionFlagsBits.UseApplicationCommands
    ]
  });
  overwrites.set(guild.members.me.id, {
    id: guild.members.me.id,
    allow: [
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.ReadMessageHistory,
      PermissionFlagsBits.ManageChannels,
      PermissionFlagsBits.ManageThreads,
      PermissionFlagsBits.AttachFiles
    ]
  });

  for (const roleId of [settings.staffRoleId, settings.managerRoleId, settings.moderatorRoleId].filter(Boolean)) {
    overwrites.set(roleId, {
      id: roleId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.ManageMessages
      ]
    });
  }
  return [...overwrites.values()];
}

async function createOrder({ guild, customer, product, settings, request, deadline }) {
  const orderId = await nextOrderId(guild.id);
  let channel;
  let order;
  let inventoryReservation;

  try {
    channel = await guild.channels.create({
      name: safeChannelName(`order-${orderId}-${customer.user.username}`),
      type: ChannelType.GuildText,
      parent: settings.orderCategoryId || undefined,
      topic: `DealFlow ${orderId} • Customer ${customer.id}`,
      permissionOverwrites: buildPermissionOverwrites(guild, customer.id, settings),
      reason: `Creating order ${orderId}`
    });

    order = await Order.create({
      guildId: guild.id,
      orderId,
      channelId: channel.id,
      customerId: customer.id,
      productId: product._id,
      productSnapshot: {
        name: product.name,
        category: product.category,
        basePrice: product.price,
        currency: product.currency
      },
      request,
      price: { amount: product.price, currency: product.currency },
      deadline,
      statusHistory: [{ to: ORDER_STATUS.REQUEST_RECEIVED, actorId: customer.id, reason: 'Order created' }]
    });
    inventoryReservation = await reserveProductInventory({ guildId: guild.id, productId: product._id, orderId: order._id });
    if (inventoryReservation) {
      order.commerce.inventoryReservation = inventoryReservation;
      await order.save();
    }
    await refreshFlowPulse(order).catch((error) => {
      logger.warn({ err: error, orderId: order.orderId }, 'Initial FlowPulse calculation failed');
    });

    const message = await channel.send(v2Payload(buildOrderComponents(order), {
      allowedMentions: { users: [customer.id] }
    }));

    const [historyThread, deliveryThread, staffThread] = await Promise.all([
      channel.threads.create({ name: `History • ${orderId}`, type: ChannelType.PublicThread, reason: 'DealFlow order history' }),
      channel.threads.create({ name: `Deliveries • ${orderId}`, type: ChannelType.PublicThread, reason: 'DealFlow deliveries' }),
      channel.threads.create({ name: `Staff notes • ${orderId}`, type: ChannelType.PrivateThread, invitable: false, reason: 'DealFlow internal notes' })
    ]);

    order.messageId = message.id;
    order.historyThreadId = historyThread.id;
    order.deliveryThreadId = deliveryThread.id;
    order.staffThreadId = staffThread.id;
    await order.save();
    await historyThread.send(v2Payload(buildNoticeComponents({
      title: 'Order created',
      description: `Order **${orderId}** was created by <@${customer.id}>.`,
      tone: 'success'
    }), {
      suppressNotifications: true,
      allowedMentions: { parse: [] }
    }));

    await recordAudit({
      guildId: guild.id,
      order,
      actorId: customer.id,
      action: 'ORDER_CREATED',
      after: { product: product.name, price: product.price, deadline }
    });
    await recordConversionEvent({ guildId: guild.id, userId: customer.id, orderId: order._id, productId: product._id, type: 'ORDER_CREATED', value: product.price, currency: product.currency }).catch(() => null);
    return order;
  } catch (error) {
    if (inventoryReservation) await releaseProductInventory(inventoryReservation, order?._id).catch(() => null);
    if (order?._id) await Order.deleteOne({ _id: order._id }).catch(() => null);
    if (channel?.deletable) await channel.delete('Rolling back DealFlow order creation after an error').catch(() => null);
    throw error;
  }
}

async function updateOrderMessage(client, order) {
  if (!order.channelId || !order.messageId) return;
  await refreshFlowPulse(order).catch((error) => {
    logger.warn({ err: error, orderId: order.orderId }, 'FlowPulse refresh failed');
  });
  const channel = await client.channels.fetch(order.channelId).catch(() => null);
  if (!channel?.isTextBased()) return;
  const message = await channel.messages.fetch(order.messageId).catch(() => null);
  if (!message) return;
  await message.edit(v2EditPayload(buildOrderComponents(order)));
}

async function postHistory(client, order, content) {
  if (!order.historyThreadId) return;
  const thread = await client.channels.fetch(order.historyThreadId).catch(() => null);
  if (thread?.isTextBased()) {
    await thread.send(v2Payload(buildNoticeComponents({
      title: 'Order history',
      description: content,
      tone: 'info'
    }), {
      suppressNotifications: true,
      allowedMentions: { parse: [] }
    })).catch(() => null);
  }
}

async function changeStatus({ client, order, status, actorId, reason = null }) {
  if ([ORDER_STATUS.COMPLETED, ORDER_STATUS.CANCELLED].includes(order.status)) {
    throw new Error('This order is closed and its status can no longer be changed.');
  }
  const before = order.status;
  order.status = status;
  order.statusLabelOverride = null;
  order.statusHistory.push({ from: before, to: status, actorId, reason });
  if (status === ORDER_STATUS.COMPLETED) {
    order.completedAt = new Date();
    order.progress = 100;
  }
  await order.save();
  await Promise.all([
    recordAudit({ guildId: order.guildId, order, actorId, action: 'ORDER_STATUS_CHANGED', before, after: status, metadata: { reason } }),
    updateOrderMessage(client, order),
    postHistory(client, order, `🔄 Status: **${before}** → **${status}** by <@${actorId}>${reason ? ` • ${reason}` : ''}`)
  ]);
  return order;
}

async function setProgress({ client, order, progress, actorId }) {
  const before = order.progress;
  order.progress = progress;
  await order.save();
  await Promise.all([
    recordAudit({ guildId: order.guildId, order, actorId, action: 'ORDER_PROGRESS_CHANGED', before, after: progress }),
    updateOrderMessage(client, order),
    postHistory(client, order, `📈 Progress: **${before}%** → **${progress}%** by <@${actorId}>`)
  ]);
}

async function addNote({ client, order, actorId, content, internal }) {
  const note = { authorId: actorId, content, createdAt: new Date() };
  if (internal) order.staffNotes.push(note);
  else order.customerNotes.push(note);
  await order.save();

  const threadId = internal ? order.staffThreadId : order.historyThreadId;
  const thread = threadId ? await client.channels.fetch(threadId).catch(() => null) : null;
  if (thread?.isTextBased()) {
    await thread.send(v2Payload(buildNoticeComponents({
      title: internal ? 'Internal note' : 'Customer note',
      description: `**Author** <@${actorId}>\n\n${content}`,
      tone: internal ? 'warning' : 'info'
    }), { suppressNotifications: true, allowedMentions: { parse: [] } }));
  }

  await recordAudit({
    guildId: order.guildId,
    order,
    actorId,
    action: internal ? 'STAFF_NOTE_ADDED' : 'CUSTOMER_NOTE_ADDED',
    metadata: { noteId: note._id }
  });
}

async function assignStaff({ client, order, staffId, actorId }) {
  const before = order.assignedStaffId;
  order.assignedStaffId = staffId;
  await order.save();
  await StaffMember.updateOne(
    { guildId: order.guildId, userId: staffId },
    { $setOnInsert: { specialties: [], languages: [] } },
    { upsert: true }
  );

  const staffThread = order.staffThreadId ? await client.channels.fetch(order.staffThreadId).catch(() => null) : null;
  if (staffThread?.members) await staffThread.members.add(staffId).catch(() => null);

  await Promise.all([
    recordAudit({ guildId: order.guildId, order, actorId, action: 'STAFF_ASSIGNED', before, after: staffId }),
    updateOrderMessage(client, order),
    postHistory(client, order, `👤 Order assigned to <@${staffId}> by <@${actorId}>.`)
  ]);
}

async function completeOrder({ client, order, actorId }) {
  await changeStatus({ client, order, status: ORDER_STATUS.COMPLETED, actorId, reason: 'Order completed' });
  const passport = await createPassport(order, order.assignedStaffId || actorId);
  order.passportId = passport._id;
  await order.save();
  if (order.assignedStaffId) {
    await StaffMember.updateOne(
      { guildId: order.guildId, userId: order.assignedStaffId },
      { $inc: { 'stats.completedOrders': 1 } },
      { upsert: true }
    );
  }

  const channel = await client.channels.fetch(order.channelId).catch(() => null);
  if (channel?.isTextBased()) {
    const reviewRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`review:request:${order.id}`)
        .setLabel('Leave a verified review')
        .setStyle(ButtonStyle.Primary)
    );
    const components = buildPassportComponents(passport, order);
    components[0].addActionRowComponents(reviewRow);
    await channel.send(v2Payload(components, {
      allowedMentions: { users: [order.customerId] }
    }));
  }
  await recordConversionEvent({ guildId: order.guildId, userId: order.customerId, orderId: order._id, productId: order.productId, type: 'ORDER_COMPLETED', value: order.price.amount, currency: order.price.currency }).catch(() => null);
  return passport;
}

module.exports = {
  addNote,
  assignStaff,
  changeStatus,
  completeOrder,
  createOrder,
  nextOrderId,
  postHistory,
  setProgress,
  updateOrderMessage
};
