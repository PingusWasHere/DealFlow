const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MediaGalleryBuilder } = require('discord.js');
const { COLORS, ORDER_STATUS } = require('../config/constants');
const { buildCard, v2Payload } = require('../utils/discordUi');
const { recordAudit } = require('./auditService');
const { postHistory, updateOrderMessage } = require('./orderService');
const { recordConversionEvent } = require('./conversionService');

const ALLOWED_EXTENSIONS = new Set([
  '7z', 'ai', 'blend', 'gif', 'jpeg', 'jpg', 'json', 'pdf', 'png', 'psd',
  'rar', 'rbxl', 'rbxm', 'txt', 'webp', 'zip'
]);
const MAX_FILE_SIZE = 25 * 1024 * 1024;

function validateAttachment(attachment) {
  if (!attachment) return;
  const extension = attachment.name.split('.').pop()?.toLowerCase();
  if (!extension || !ALLOWED_EXTENSIONS.has(extension)) {
    throw new Error('This file type is not allowed for a delivery.');
  }
  if (attachment.size > MAX_FILE_SIZE) {
    throw new Error('The file exceeds the 25 MB DealFlow limit.');
  }
}

async function sendDelivery({ client, order, actorId, attachment, text, isFinal }) {
  if (!attachment && !text) throw new Error('Add a delivery file or delivery text.');
  validateAttachment(attachment);

  const version = order.deliveries.length + 1;
  const thread = await client.channels.fetch(order.deliveryThreadId).catch(() => null);
  if (!thread?.isTextBased()) throw new Error('The delivery thread could not be found.');

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`delivery:accept:${order.id}`).setLabel('Accept delivery').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`revision:request:${order.id}`).setLabel('Request revision').setStyle(ButtonStyle.Secondary)
  );
  const extension = attachment?.name.split('.').pop()?.toLowerCase();
  const previewable = attachment && ['gif', 'jpeg', 'jpg', 'png', 'webp'].includes(extension);
  const media = previewable
    ? [new MediaGalleryBuilder().addItems((item) => item.setURL(attachment.url).setDescription(`Preview of ${attachment.name}`))]
    : [];
  const components = [buildCard({
    accentColor: isFinal ? COLORS.SUCCESS : COLORS.PRIMARY,
    title: `📦 Delivery v${version}${isFinal ? ' • Final' : ''}`,
    description: `<@${order.customerId}> ${text || 'A new delivery is available.'}`,
    sections: [
      `**Order** ${order.orderId}\n**Delivered by** <@${actorId}>\n**File** ${attachment ? `[${attachment.name}](${attachment.url})` : 'Text delivery'}`
    ],
    media,
    actions: [row],
    footer: 'Every version and confirmation remains recorded in the order history.'
  })];
  const message = await thread.send(v2Payload(components, {
    allowedMentions: { users: [order.customerId] }
  }));

  order.deliveries.push({
    authorId: actorId,
    messageId: message.id,
    fileName: attachment?.name,
    fileUrl: attachment?.url,
    fileSize: attachment?.size,
    text,
    version,
    isFinal
  });
  const beforeStatus = order.status;
  order.status = isFinal ? ORDER_STATUS.READY_FOR_DELIVERY : order.status;
  order.statusHistory.push({
    from: beforeStatus,
    to: order.status,
    actorId,
    reason: `Delivery v${version} sent`
  });
  await order.save();

  await Promise.all([
    recordAudit({ guildId: order.guildId, order, actorId, action: 'DELIVERY_UPLOADED', after: { version, isFinal, fileName: attachment?.name } }),
    postHistory(client, order, `📦 Delivery **v${version}** sent by <@${actorId}>${isFinal ? ' • final version' : ''}.`),
    updateOrderMessage(client, order)
  ]);
  return order.deliveries.at(-1);
}

async function acceptLatestDelivery({ client, order, actorId }) {
  const delivery = order.deliveries.at(-1);
  if (!delivery) throw new Error('No delivery is available.');
  if (delivery.acceptedAt) throw new Error('This delivery has already been accepted.');
  delivery.acceptedAt = new Date();
  const before = order.status;
  order.status = ORDER_STATUS.DELIVERED;
  order.statusHistory.push({ from: before, to: order.status, actorId, reason: `Delivery v${delivery.version} accepted` });
  await order.save();
  await Promise.all([
    recordAudit({ guildId: order.guildId, order, actorId, action: 'DELIVERY_ACCEPTED', after: { version: delivery.version } }),
    postHistory(client, order, `✅ Delivery **v${delivery.version}** accepted by <@${actorId}>.`),
    updateOrderMessage(client, order)
  ]);
  await recordConversionEvent({ guildId: order.guildId, userId: order.customerId, orderId: order._id, productId: order.productId, type: 'DELIVERY_ACCEPTED', value: order.price.amount, currency: order.price.currency }).catch(() => null);
}

module.exports = { acceptLatestDelivery, sendDelivery, validateAttachment };
