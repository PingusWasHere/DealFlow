const {
  LabelBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle
} = require('discord.js');
const GuildSettings = require('../models/GuildSettings');
const Product = require('../models/Product');
const Order = require('../models/Order');
const Dispute = require('../models/Dispute');
const PaymentIntent = require('../models/PaymentIntent');
const PaymentSettings = require('../models/PaymentSettings');
const Quote = require('../models/Quote');
const { COLORS } = require('../config/constants');
const { canManageOrder, canViewOrder, isManager, isModerator } = require('../permissions/checks');
const {
  buildCard,
  buildFlowPulseComponents,
  buildNoticeComponents,
  buildPaymentStatusComponents,
  buildStatusMenu,
  deferEphemeral,
  respondV2,
  v2EditPayload,
  v2Payload
} = require('../utils/discordUi');
const { buildQuoteComponents } = require('../utils/commerceUi');
const { acceptLatestDelivery } = require('../services/deliveryService');
const { completeOrder } = require('../services/orderService');
const { closeDispute } = require('../services/disputeService');
const { autoAssignStaff } = require('../services/assignmentService');
const { refreshFlowPulse } = require('../services/flowPulseService');
const { verifyPaymentIntent } = require('../services/paymentService');
const { respondToQuote } = require('../services/commerceService');
const { updateOrderMessage } = require('../services/orderService');
const { recordConversionEvent } = require('../services/conversionService');
const { buildReviewRatingMenu } = require('./selectMenuHandler');

function textLabel(customId, label, style, options = {}) {
  const input = new TextInputBuilder()
    .setCustomId(customId)
    .setLabel(label)
    .setStyle(style)
    .setRequired(options.required ?? true);
  if (options.placeholder) input.setPlaceholder(options.placeholder);
  if (options.maxLength) input.setMaxLength(options.maxLength);
  if (options.minLength) input.setMinLength(options.minLength);
  const labelComponent = new LabelBuilder().setLabel(label).setTextInputComponent(input);
  if (options.description) labelComponent.setDescription(options.description);
  return labelComponent;
}

async function showCreateOrderModal(interaction, productId) {
  const product = await Product.findOne({ _id: productId, guildId: interaction.guildId, active: true });
  if (!product) throw new Error('This product is no longer available.');
  await recordConversionEvent({ guildId: interaction.guildId, userId: interaction.user.id, productId: product._id, type: 'MODAL_OPENED' }).catch(() => null);
  const modal = new ModalBuilder()
    .setCustomId(`order:create_modal:${product.id}`)
    .setTitle(`Order • ${product.name}`.slice(0, 45))
    .addLabelComponents(
      textLabel('description', 'Project description', TextInputStyle.Paragraph, { minLength: 10, maxLength: 4000, placeholder: 'Describe the expected result precisely.', description: 'Explain the deliverable, style, and constraints.' }),
      textLabel('budget', 'Budget', TextInputStyle.Short, { required: false, maxLength: 100, placeholder: 'Example: €25' }),
      textLabel('deadline', 'Preferred deadline', TextInputStyle.Short, { required: false, maxLength: 100, placeholder: '2026-07-15 18:00' }),
      textLabel('references', 'Reference links', TextInputStyle.Paragraph, { required: false, maxLength: 1000 }),
      textLabel('additional', 'Additional information', TextInputStyle.Paragraph, { required: false, maxLength: 2000 })
    );
  await interaction.showModal(modal);
}

async function showProgressModal(interaction, order) {
  const modal = new ModalBuilder().setCustomId(`order:progress_modal:${order.id}`).setTitle(`Progress • ${order.orderId}`);
  modal.addLabelComponents(textLabel('progress', 'Progress from 0 to 100', TextInputStyle.Short, {
    minLength: 1,
    maxLength: 3,
    placeholder: String(order.progress),
    description: 'The value immediately updates the main order panel.'
  }));
  await interaction.showModal(modal);
}

async function showNoteModal(interaction, order) {
  const modal = new ModalBuilder().setCustomId(`order:note_modal:${order.id}`).setTitle(`Note • ${order.orderId}`);
  modal.addLabelComponents(textLabel('content', 'Note content', TextInputStyle.Paragraph, { minLength: 2, maxLength: 2000 }));
  await interaction.showModal(modal);
}

async function showDisputeModal(interaction, order) {
  const modal = new ModalBuilder().setCustomId(`dispute:modal:${order.id}`).setTitle(`Dispute • ${order.orderId}`);
  modal.addLabelComponents(textLabel('reason', 'Reason and important facts', TextInputStyle.Paragraph, {
    minLength: 10,
    maxLength: 2000,
    description: 'Stay factual: agreement, dates, delivery, and the issue encountered.'
  }));
  await interaction.showModal(modal);
}

async function showRevisionModal(interaction, order) {
  const modal = new ModalBuilder().setCustomId(`revision:modal:${order.id}`).setTitle(`Revision • ${order.orderId}`);
  modal.addLabelComponents(
    textLabel('reason', 'Revision reason', TextInputStyle.Short, { minLength: 3, maxLength: 500 }),
    textLabel('changes', 'Requested changes', TextInputStyle.Paragraph, { minLength: 3, maxLength: 2000 }),
    textLabel('new_deadline', 'Proposed deadline', TextInputStyle.Short, { required: false, maxLength: 100, placeholder: '2026-07-20 18:00' })
  );
  await interaction.showModal(modal);
}

async function handlePanelButton(interaction, action) {
  const settings = await GuildSettings.findOne({ guildId: interaction.guildId });
  if (!settings) throw new Error('DealFlow is not configured.');
  if (action === 'terms') {
    return respondV2(interaction, [buildCard({
      accentColor: COLORS.PRIMARY,
      title: '📜 Shop terms',
      description: settings.terms,
      footer: 'These terms are displayed directly by DealFlow inside Discord.'
    })], { ephemeral: true });
  }
  if (action === 'contact') {
    const mention = settings.staffRoleId ? `<@&${settings.staffRoleId}>` : 'the server staff';
    return respondV2(interaction, buildNoticeComponents({
      title: 'Contact staff',
      description: `Contact ${mention} in an authorized channel, or select a product to create a private order.`,
      tone: 'info'
    }), { ephemeral: true, allowedMentions: { parse: [] } });
  }
  if (action === 'prices') {
    const products = await Product.find({ guildId: interaction.guildId, active: true }).sort({ name: 1 }).limit(25);
    const lines = products.map((product) => `• **${product.name}** — ${product.price} ${product.currency}`);
    return respondV2(interaction, [buildCard({
      accentColor: COLORS.PURPLE,
      title: '💳 Prices',
      description: lines.join('\n') || 'No active products.',
      footer: 'Final prices can be confirmed by staff in the private order channel.'
    })], { ephemeral: true });
  }
}

async function handleOrderButton(interaction, client, action, orderId) {
  const [order, settings, member] = await Promise.all([
    Order.findById(orderId),
    GuildSettings.findOne({ guildId: interaction.guildId }),
    interaction.guild.members.fetch(interaction.user.id)
  ]);
  if (!order || order.guildId !== interaction.guildId) throw new Error('Order not found.');
  if (!settings || !canViewOrder(member, order, settings)) throw new Error('Access denied.');

  if (action === 'status') {
    if (!canManageOrder(member, order, settings)) throw new Error('Assigned staff access is required.');
    return respondV2(interaction, [buildCard({
      accentColor: COLORS.PRIMARY,
      title: `🔄 Update ${order.orderId}`,
      description: 'Choose the new status. The change will be added to the audit log.',
      actions: [buildStatusMenu(order)]
    })], { ephemeral: true });
  }
  if (action === 'pulse') {
    if (!canManageOrder(member, order, settings)) throw new Error('FlowPulse diagnostics are restricted to assigned staff and managers.');
    await deferEphemeral(interaction);
    const pulse = await refreshFlowPulse(order);
    return respondV2(interaction, buildFlowPulseComponents(order, pulse));
  }
  if (action === 'autoassign') {
    if (!isManager(member, settings)) throw new Error('Manager access is required for automatic assignment.');
    await deferEphemeral(interaction);
    const result = await autoAssignStaff({ client, order, actorId: interaction.user.id });
    return respondV2(interaction, buildNoticeComponents({
      title: 'FlowPulse assignment applied',
      description: `<@${result.staffId}> is now handling **${order.orderId}**.`,
      tone: 'purple',
      details: [`Previous workload: ${result.activeCount}/${result.maximum} • Selection score: ${result.score}`]
    }), { allowedMentions: { parse: [] } });
  }
  if (action === 'progress') {
    if (!canManageOrder(member, order, settings)) throw new Error('Assigned staff access is required.');
    return showProgressModal(interaction, order);
  }
  if (action === 'note') return showNoteModal(interaction, order);
  if (action === 'complete') {
    if (!canManageOrder(member, order, settings)) throw new Error('Assigned staff access is required.');
    await deferEphemeral(interaction);
    const passport = await completeOrder({ client, order, actorId: interaction.user.id });
    return respondV2(interaction, buildNoticeComponents({
      title: 'Order completed',
      description: `Deal Passport generated: \`${passport.verificationCode}\`.`,
      tone: 'purple'
    }));
  }
}

async function handleDeliveryButton(interaction, client, orderId) {
  const order = await Order.findById(orderId);
  if (!order || order.guildId !== interaction.guildId) throw new Error('Order not found.');
  if (order.customerId !== interaction.user.id) throw new Error('Only the customer can accept the delivery.');
  await deferEphemeral(interaction);
  await acceptLatestDelivery({ client, order, actorId: interaction.user.id });
  await respondV2(interaction, buildNoticeComponents({
    title: 'Delivery accepted',
    description: 'The confirmation was recorded in the order history.',
    tone: 'success'
  }));
}

async function handleReviewButton(interaction, orderId) {
  const order = await Order.findById(orderId);
  if (!order || order.guildId !== interaction.guildId) throw new Error('Order not found.');
  if (order.customerId !== interaction.user.id) throw new Error('Only the customer can submit this review.');
  if (order.reviewId) throw new Error('A verified review already exists.');
  await respondV2(interaction, [buildCard({
    accentColor: COLORS.PURPLE,
    title: '⭐ Verified review',
    description: 'Choose a rating. Your comment will then be linked to the Deal Passport.',
    actions: [buildReviewRatingMenu(order)],
    footer: 'Only the customer for this order can perform this action.'
  })], { ephemeral: true });
}

async function handlePaymentButton(interaction, client, action, intentId) {
  const intent = await PaymentIntent.findById(intentId);
  if (!intent || intent.guildId !== interaction.guildId) throw new Error('Payment intent not found.');
  const [order, shopSettings, member] = await Promise.all([
    Order.findById(intent.orderId),
    GuildSettings.findOne({ guildId: interaction.guildId }),
    interaction.guild.members.fetch(interaction.user.id)
  ]);
  if (!order || !shopSettings || !canViewOrder(member, order, shopSettings)) throw new Error('You cannot access this payment.');

  if (action === 'declare') {
    const modal = new ModalBuilder()
      .setCustomId(`payment:tx_modal:${intent.id}`)
      .setTitle(`Payment • ${intent.publicOrderId}`)
      .addLabelComponents(textLabel('transaction_hash', 'Transaction hash', TextInputStyle.Short, {
        minLength: 66,
        maxLength: 66,
        placeholder: '0x…',
        description: 'Paste the EVM transaction hash. DealFlow will verify it on-chain.'
      }));
    return interaction.showModal(modal);
  }

  const paymentSettings = await PaymentSettings.findOne({ guildId: interaction.guildId });
  if (!paymentSettings) throw new Error('Payment settings are missing.');
  await deferEphemeral(interaction);
  if (intent.txHash) {
    const result = await verifyPaymentIntent({
      client,
      intent,
      txHash: intent.txHash,
      actorId: interaction.user.id
    });
    return respondV2(interaction, buildPaymentStatusComponents(result.intent, result.settings));
  }
  return respondV2(interaction, buildPaymentStatusComponents(intent, paymentSettings));
}

async function handleQuoteButton(interaction, client, action, quoteId) {
  const quote = await Quote.findById(quoteId);
  if (!quote || quote.guildId !== interaction.guildId) throw new Error('Quote not found.');
  const order = await Order.findById(quote.orderId);
  if (!order || order.customerId !== interaction.user.id) throw new Error('Only the quoted customer can answer this quote.');
  await deferEphemeral(interaction);
  await respondToQuote({ quote, order, actorId: interaction.user.id, accepted: action === 'accept' });
  await Promise.all([
    updateOrderMessage(client, order),
    interaction.message?.edit(v2EditPayload(buildQuoteComponents(quote))).catch(() => null)
  ]);
  await respondV2(interaction, buildNoticeComponents({
    title: action === 'accept' ? 'Quote accepted' : 'Quote rejected',
    description: action === 'accept'
      ? `The total of **${quote.total} ${quote.currency}** is now locked into order **${order.orderId}**.`
      : `Quote **${quote.quoteId}** was rejected. Staff can send a revised version.`,
    tone: action === 'accept' ? 'success' : 'warning'
  }));
}

async function handleRevisionButton(interaction, orderId) {
  const order = await Order.findById(orderId);
  if (!order || order.guildId !== interaction.guildId) throw new Error('Order not found.');
  if (order.customerId !== interaction.user.id) throw new Error('Only the customer can request a revision from this delivery control.');
  return showRevisionModal(interaction, order);
}

async function handleDisputeButton(interaction, action, parts) {
  if (action === 'open') {
    const order = await Order.findById(parts[2]);
    if (!order || order.guildId !== interaction.guildId) throw new Error('Order not found.');
    return showDisputeModal(interaction, order);
  }

  const dispute = await Dispute.findById(parts[2]);
  if (!dispute || dispute.guildId !== interaction.guildId) throw new Error('Dispute not found.');
  const [settings, member, order] = await Promise.all([
    GuildSettings.findOne({ guildId: interaction.guildId }),
    interaction.guild.members.fetch(interaction.user.id),
    Order.findById(dispute.orderId)
  ]);
  if (!isModerator(member, settings)) throw new Error('Moderator access is required.');

  if (action === 'close') {
    await deferEphemeral(interaction);
    await closeDispute({ client: interaction.client, dispute, order, actorId: interaction.user.id, outcome: parts[3] });
    const channel = await interaction.client.channels.fetch(dispute.channelId).catch(() => null);
    if (channel?.isTextBased()) {
      await channel.send(v2Payload(buildNoticeComponents({
        title: 'Dispute closed',
        description: `Decision recorded by <@${interaction.user.id}>: **${parts[3]}**.`,
        tone: 'success'
      }), { suppressNotifications: true, allowedMentions: { parse: [] } }));
    }
    return respondV2(interaction, buildNoticeComponents({
      title: 'Dispute closed',
      description: 'The decision was recorded in the audit log.',
      tone: 'success'
    }));
  }
  if (action === 'evidence') {
    await respondV2(interaction, buildNoticeComponents({
      title: 'Evidence requested',
      description: `<@${order.customerId}>${order.assignedStaffId ? ` • <@${order.assignedStaffId}>` : ''}\nPlease provide your evidence in this private channel.`,
      tone: 'warning'
    }), { allowedMentions: { users: [order.customerId, order.assignedStaffId].filter(Boolean) } });
    return;
  }
  if (action === 'note') {
    const modal = new ModalBuilder().setCustomId(`dispute:note_modal:${dispute.id}`).setTitle(`Moderator note • ${order.orderId}`);
    modal.addLabelComponents(textLabel('content', 'Internal note', TextInputStyle.Paragraph, { minLength: 2, maxLength: 2000 }));
    return interaction.showModal(modal);
  }
}

async function handleButton(interaction, client) {
  const parts = interaction.customId.split(':');
  const [scope, action] = parts;
  if (scope === 'panel') return handlePanelButton(interaction, action);
  if (scope === 'order' && action === 'create') return showCreateOrderModal(interaction, parts[2]);
  if (scope === 'order') return handleOrderButton(interaction, client, action, parts[2]);
  if (scope === 'delivery' && action === 'accept') return handleDeliveryButton(interaction, client, parts[2]);
  if (scope === 'review' && action === 'request') return handleReviewButton(interaction, parts[2]);
  if (scope === 'payment') return handlePaymentButton(interaction, client, action, parts[2]);
  if (scope === 'quote') return handleQuoteButton(interaction, client, action, parts[2]);
  if (scope === 'revision' && action === 'request') return handleRevisionButton(interaction, parts[2]);
  if (scope === 'dispute') return handleDisputeButton(interaction, action, parts);
  throw new Error('Unknown DealFlow button.');
}

module.exports = { handleButton };
