const GuildSettings = require('../models/GuildSettings');
const Product = require('../models/Product');
const Order = require('../models/Order');
const Dispute = require('../models/Dispute');
const PaymentIntent = require('../models/PaymentIntent');
const PaymentSettings = require('../models/PaymentSettings');
const CustomerProfile = require('../models/CustomerProfile');
const { canManageOrder, canViewOrder, isModerator } = require('../permissions/checks');
const { buildNoticeComponents, buildPaymentStatusComponents, deferEphemeral, respondV2 } = require('../utils/discordUi');
const { addNote, createOrder, setProgress, updateOrderMessage } = require('../services/orderService');
const { openDispute } = require('../services/disputeService');
const { createVerifiedReview } = require('../services/reviewService');
const { createOrderSchema, noteSchema, parseDeadline, progressSchema, reviewSchema } = require('../validators/orderValidators');
const { recordAudit } = require('../services/auditService');
const { verifyPaymentIntent } = require('../services/paymentService');
const { recordConversionEvent } = require('../services/conversionService');

async function handleCreateOrder(interaction, productId) {
  const [settings, product, customer] = await Promise.all([
    GuildSettings.findOne({ guildId: interaction.guildId }),
    Product.findOne({ _id: productId, guildId: interaction.guildId, active: true }),
    interaction.guild.members.fetch(interaction.user.id)
  ]);
  if (!settings) throw new Error('DealFlow is not configured.');
  if (!product) throw new Error('This product is no longer available.');
  const profile = await CustomerProfile.findOne({ guildId: interaction.guildId, userId: interaction.user.id });
  if (profile?.blocked) throw new Error('This shop has disabled new orders for your customer profile.');
  if (product.roleRestrictions?.length && !product.roleRestrictions.some((roleId) => customer.roles.cache.has(roleId))) {
    throw new Error('You do not have a role required to order this product.');
  }

  const activeCount = await Order.countDocuments({
    guildId: interaction.guildId,
    customerId: interaction.user.id,
    status: { $nin: ['COMPLETED', 'CANCELLED'] },
    deletedAt: null
  });
  if (activeCount >= 5) throw new Error('You already have five active orders. Complete one before creating another.');

  const raw = {
    description: interaction.fields.getTextInputValue('description'),
    budget: interaction.fields.getTextInputValue('budget'),
    deadline: interaction.fields.getTextInputValue('deadline'),
    references: interaction.fields.getTextInputValue('references'),
    additional: interaction.fields.getTextInputValue('additional')
  };
  const { value, error } = createOrderSchema.validate(raw, { abortEarly: false });
  if (error) throw new Error(`Invalid form: ${error.message}`);
  const deadline = parseDeadline(value.deadline);

  await recordConversionEvent({ guildId: interaction.guildId, userId: interaction.user.id, productId: product._id, type: 'MODAL_SUBMITTED' }).catch(() => null);

  await deferEphemeral(interaction);
  const order = await createOrder({
    guild: interaction.guild,
    customer,
    product,
    settings,
    deadline,
    request: {
      description: value.description,
      budget: value.budget,
      referenceLinks: value.references,
      additionalInformation: value.additional
    }
  });
  if (profile?.pendingAttribution?.expiresAt > new Date()) {
    order.commerce.couponCode = profile.pendingAttribution.couponCode;
    order.commerce.campaignCode = profile.pendingAttribution.campaignCode;
    order.commerce.affiliateCode = profile.pendingAttribution.affiliateCode;
    profile.pendingAttribution = { couponCode: null, campaignCode: null, affiliateCode: null, expiresAt: null };
    await Promise.all([order.save(), profile.save()]);
  }
  await respondV2(interaction, buildNoticeComponents({
    title: 'Order created',
    description: `Order **${order.orderId}** is available in <#${order.channelId}>.`,
    tone: 'success'
  }));
}

async function handleProgress(interaction, client, orderId) {
  const [order, settings, member] = await Promise.all([
    Order.findById(orderId),
    GuildSettings.findOne({ guildId: interaction.guildId }),
    interaction.guild.members.fetch(interaction.user.id)
  ]);
  if (!order || !settings || !canManageOrder(member, order, settings)) throw new Error('Access denied.');
  const { value, error } = progressSchema.validate(interaction.fields.getTextInputValue('progress'));
  if (error) throw new Error('Progress must be an integer between 0 and 100.');
  await deferEphemeral(interaction);
  await setProgress({ client, order, progress: value, actorId: interaction.user.id });
  await respondV2(interaction, buildNoticeComponents({ title: 'Progress updated', description: `The order is now at **${value}%**.`, tone: 'success' }));
}

async function handleNote(interaction, client, orderId) {
  const [order, settings, member] = await Promise.all([
    Order.findById(orderId),
    GuildSettings.findOne({ guildId: interaction.guildId }),
    interaction.guild.members.fetch(interaction.user.id)
  ]);
  if (!order || !settings || !canViewOrder(member, order, settings)) throw new Error('Access denied.');
  const { value, error } = noteSchema.validate(interaction.fields.getTextInputValue('content'));
  if (error) throw new Error('The note is invalid.');
  const internal = order.customerId !== interaction.user.id;
  if (internal && !canManageOrder(member, order, settings)) throw new Error('Only the assigned staff member can add an internal note.');
  await deferEphemeral(interaction);
  await addNote({ client, order, actorId: interaction.user.id, content: value, internal });
  await respondV2(interaction, buildNoticeComponents({
    title: 'Note saved',
    description: internal ? 'The note is visible only in the internal staff thread.' : 'The note was added to the order history.',
    tone: 'success'
  }));
}

async function handleDispute(interaction, client, orderId) {
  const [order, settings, member] = await Promise.all([
    Order.findById(orderId),
    GuildSettings.findOne({ guildId: interaction.guildId }),
    interaction.guild.members.fetch(interaction.user.id)
  ]);
  if (!order || !settings || !canViewOrder(member, order, settings)) throw new Error('Access denied.');
  const { value: reason, error } = noteSchema.validate(interaction.fields.getTextInputValue('reason'));
  if (error || reason.length < 10) throw new Error('Describe the dispute using at least 10 characters.');
  await deferEphemeral(interaction);
  const dispute = await openDispute({ client, guild: interaction.guild, order, settings, actorId: interaction.user.id, reason });
  await respondV2(interaction, buildNoticeComponents({ title: 'Dispute opened', description: `The private case is available in <#${dispute.channelId}>.`, tone: 'warning' }));
}

async function handleReview(interaction, client, orderId, ratingValue) {
  const order = await Order.findById(orderId);
  if (!order || order.guildId !== interaction.guildId) throw new Error('Order not found.');
  const rating = Number(ratingValue);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new Error('Invalid rating.');
  const { value: comment, error } = reviewSchema.validate(interaction.fields.getTextInputValue('comment'));
  if (error) throw new Error('The review comment is invalid.');
  await deferEphemeral(interaction);
  await createVerifiedReview({ client, order, customerId: interaction.user.id, rating, comment });
  await respondV2(interaction, buildNoticeComponents({
    title: 'Verified review published',
    description: 'Your review is now linked to the order Deal Passport.',
    tone: 'success'
  }));
}

async function handleModeratorNote(interaction, disputeId) {
  const [dispute, settings, member] = await Promise.all([
    Dispute.findById(disputeId),
    GuildSettings.findOne({ guildId: interaction.guildId }),
    interaction.guild.members.fetch(interaction.user.id)
  ]);
  if (!dispute || !settings || !isModerator(member, settings)) throw new Error('Moderator access is required.');
  const { value, error } = noteSchema.validate(interaction.fields.getTextInputValue('content'));
  if (error) throw new Error('The note is invalid.');
  dispute.moderatorNotes.push({ authorId: interaction.user.id, content: value });
  await dispute.save();
  await recordAudit({ guildId: dispute.guildId, order: { _id: dispute.orderId, orderId: dispute.publicOrderId }, actorId: interaction.user.id, action: 'DISPUTE_MODERATOR_NOTE_ADDED' });
  await respondV2(interaction, buildNoticeComponents({
    title: 'Moderator note saved',
    description: 'The private note was added to the dispute case.',
    tone: 'success'
  }), { ephemeral: true });
}

async function handlePaymentTransaction(interaction, client, intentId) {
  const intent = await PaymentIntent.findById(intentId);
  if (!intent || intent.guildId !== interaction.guildId) throw new Error('Payment intent not found.');
  const [order, shopSettings, paymentSettings, member] = await Promise.all([
    Order.findById(intent.orderId),
    GuildSettings.findOne({ guildId: interaction.guildId }),
    PaymentSettings.findOne({ guildId: interaction.guildId }),
    interaction.guild.members.fetch(interaction.user.id)
  ]);
  if (!order || !shopSettings || !paymentSettings || !canViewOrder(member, order, shopSettings)) {
    throw new Error('You cannot access this payment.');
  }
  await deferEphemeral(interaction);
  const result = await verifyPaymentIntent({
    client,
    intent,
    txHash: interaction.fields.getTextInputValue('transaction_hash'),
    actorId: interaction.user.id
  });
  await respondV2(interaction, buildPaymentStatusComponents(result.intent, result.settings));
}

async function handleRevisionRequest(interaction, client, orderId) {
  const order = await Order.findById(orderId);
  if (!order || order.guildId !== interaction.guildId) throw new Error('Order not found.');
  if (order.customerId !== interaction.user.id) throw new Error('Only the customer can request this revision.');
  const reason = interaction.fields.getTextInputValue('reason').trim();
  const changes = interaction.fields.getTextInputValue('changes').trim();
  const deadlineValue = interaction.fields.getTextInputValue('new_deadline').trim();
  if (reason.length < 3 || changes.length < 3) throw new Error('Provide a clear revision reason and requested changes.');
  await deferEphemeral(interaction);
  const revision = {
    number: order.revisions.length + 1,
    requestedBy: interaction.user.id,
    reason,
    requestedChanges: changes,
    newDeadline: deadlineValue ? parseDeadline(deadlineValue) : null
  };
  order.revisions.push(revision);
  order.status = 'REVISION_REQUESTED';
  order.statusHistory.push({ to: order.status, actorId: interaction.user.id, reason: `Revision #${revision.number} requested` });
  await order.save();
  await Promise.all([
    recordAudit({ guildId: order.guildId, order, actorId: interaction.user.id, action: 'REVISION_REQUESTED', after: revision }),
    updateOrderMessage(client, order)
  ]);
  await respondV2(interaction, buildNoticeComponents({ title: 'Revision requested', description: `Revision **#${revision.number}** was sent to the assigned staff member.`, tone: 'warning' }));
}

async function handleModal(interaction, client) {
  const parts = interaction.customId.split(':');
  const [scope, action] = parts;
  if (scope === 'order' && action === 'create_modal') return handleCreateOrder(interaction, parts[2]);
  if (scope === 'order' && action === 'progress_modal') return handleProgress(interaction, client, parts[2]);
  if (scope === 'order' && action === 'note_modal') return handleNote(interaction, client, parts[2]);
  if (scope === 'dispute' && action === 'modal') return handleDispute(interaction, client, parts[2]);
  if (scope === 'dispute' && action === 'note_modal') return handleModeratorNote(interaction, parts[2]);
  if (scope === 'review' && action === 'modal') return handleReview(interaction, client, parts[2], parts[3]);
  if (scope === 'payment' && action === 'tx_modal') return handlePaymentTransaction(interaction, client, parts[2]);
  if (scope === 'revision' && action === 'modal') return handleRevisionRequest(interaction, client, parts[2]);
  throw new Error('Unknown DealFlow modal.');
}

module.exports = { handleModal };
