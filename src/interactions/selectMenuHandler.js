const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  LabelBuilder,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle
} = require('discord.js');
const Product = require('../models/Product');
const Order = require('../models/Order');
const { COLORS, ORDER_STATUS, STATUS_LABELS } = require('../config/constants');
const { formatMoney } = require('../utils/format');
const { buildCard, buildNoticeComponents, deferEphemeral, respondV2 } = require('../utils/discordUi');
const { canManageOrder } = require('../permissions/checks');
const { changeStatus, completeOrder } = require('../services/orderService');
const { requireSettings } = require('./commandHandler');
const { recordConversionEvent } = require('../services/conversionService');

async function handleProductSelection(interaction) {
  const product = await Product.findOne({ _id: interaction.values[0], guildId: interaction.guildId, active: true });
  if (!product) throw new Error('This product is no longer available.');
  await Promise.allSettled([
    recordConversionEvent({ guildId: interaction.guildId, userId: interaction.user.id, type: 'PANEL_VIEWED' }),
    recordConversionEvent({ guildId: interaction.guildId, userId: interaction.user.id, productId: product._id, type: 'PRODUCT_SELECTED' })
  ]);
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`order:create:${product.id}`).setLabel('Create order').setStyle(ButtonStyle.Primary)
  );
  await respondV2(interaction, [buildCard({
    accentColor: COLORS.PRIMARY,
    title: `🛍️ ${product.name}`,
    description: product.description,
    sections: [`**Base price** ${formatMoney(product.price, product.currency)}\n**Category** ${product.category}`],
    actions: [row],
    footer: 'The order form will open directly inside Discord.'
  })], { ephemeral: true });
}

async function handleStatusSelection(interaction, client, orderId) {
  const [order, settings, member] = await Promise.all([
    Order.findById(orderId),
    requireSettings(interaction.guildId),
    interaction.guild.members.fetch(interaction.user.id)
  ]);
  if (!order || order.guildId !== interaction.guildId) throw new Error('Order not found.');
  if (!canManageOrder(member, order, settings)) throw new Error('You cannot modify this order.');
  const status = interaction.values[0];
  await deferEphemeral(interaction);
  if (status === ORDER_STATUS.COMPLETED) await completeOrder({ client, order, actorId: interaction.user.id });
  else await changeStatus({ client, order, status, actorId: interaction.user.id, reason: 'Updated through the order control panel' });
  await respondV2(interaction, buildNoticeComponents({
    title: 'Status updated',
    description: `The order is now **${STATUS_LABELS[status]}**.`,
    tone: 'success'
  }));
}

async function handleReviewRating(interaction, orderId) {
  const order = await Order.findById(orderId);
  if (!order || order.guildId !== interaction.guildId) throw new Error('Order not found.');
  if (order.customerId !== interaction.user.id) throw new Error('Only the customer can submit this review.');
  if (order.status !== ORDER_STATUS.COMPLETED) throw new Error('The order must be completed first.');
  const rating = interaction.values[0];
  const modal = new ModalBuilder().setCustomId(`review:modal:${order.id}:${rating}`).setTitle(`Verified review • ${rating}/5`);
  const input = new TextInputBuilder()
      .setCustomId('comment')
      .setStyle(TextInputStyle.Paragraph)
      .setMinLength(3)
      .setMaxLength(2000)
      .setRequired(true);
  modal.addLabelComponents(
    new LabelBuilder()
      .setLabel('Your review')
      .setDescription('Describe your real experience with this order.')
      .setTextInputComponent(input)
  );
  await interaction.showModal(modal);
}

async function handleSelectMenu(interaction, client) {
  if (interaction.customId === 'panel:product') return handleProductSelection(interaction);
  const [scope, action, id] = interaction.customId.split(':');
  if (scope === 'order' && action === 'status_select') return handleStatusSelection(interaction, client, id);
  if (scope === 'review' && action === 'select') return handleReviewRating(interaction, id);
  throw new Error('Unknown DealFlow menu.');
}

function buildReviewRatingMenu(order) {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`review:select:${order.id}`)
      .setPlaceholder('Choose a rating')
      .addOptions([1, 2, 3, 4, 5].map((rating) => ({
        label: `${rating} star${rating > 1 ? 's' : ''}`,
        description: '★'.repeat(rating),
        value: String(rating)
      })))
  );
}

module.exports = { buildReviewRatingMenu, handleSelectMenu };
