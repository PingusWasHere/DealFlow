const {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  FileBuilder,
  StringSelectMenuBuilder
} = require('discord.js');
const GuildSettings = require('../models/GuildSettings');
const Product = require('../models/Product');
const StaffMember = require('../models/StaffMember');
const Order = require('../models/Order');
const DealPassport = require('../models/DealPassport');
const Review = require('../models/Review');
const PaymentSettings = require('../models/PaymentSettings');
const CommerceSettings = require('../models/CommerceSettings');
const WalletTransaction = require('../models/WalletTransaction');
const Invoice = require('../models/Invoice');
const Dispute = require('../models/Dispute');
const { COLORS, ORDER_STATUS, PAYMENT_STATUS, STATUS_LABELS } = require('../config/constants');
const {
  buildCard,
  buildFlowPulseComponents,
  buildNoticeComponents,
  buildOrderComponents,
  buildPaymentStatusComponents,
  buildPassportComponents,
  buildWalletTrackerComponents,
  deferEphemeral,
  respondV2,
  v2Payload
} = require('../utils/discordUi');
const { formatMoney } = require('../utils/format');
const { canConfigureShop, canManageOrder, canViewOrder, isManager, isModerator } = require('../permissions/checks');
const { setupShop } = require('../services/shopService');
const { assignStaff, changeStatus, completeOrder, postHistory, setProgress, updateOrderMessage } = require('../services/orderService');
const { sendDelivery } = require('../services/deliveryService');
const { autoAssignStaff } = require('../services/assignmentService');
const { refreshFlowPulse } = require('../services/flowPulseService');
const {
  configurePaymentSettings,
  createPaymentIntent,
  getLatestIntentForOrder,
  getWalletOverview,
  verifyPaymentIntent
} = require('../services/paymentService');
const { getMonthlyStats, getOverview, getProductStats, getStaffStats } = require('../services/statsService');
const { recordAudit } = require('../services/auditService');
const { parseDeadline } = require('../validators/orderValidators');
const { sealLegacyPassport, signPassport, verifyPassportIntegrity } = require('../services/passportService');
const { handleCommerceCommand } = require('./commerceCommandHandler');
const { handleSupportCommand } = require('./supportCommandHandler');
const { recordConversionEvent } = require('../services/conversionService');
const { adjustLoyalty, awardOrderLoyalty, syncCustomerProfile } = require('../services/customerService');
const { settleAffiliateForOrder } = require('../services/growthService');
const { releaseProductInventory } = require('../services/inventoryService');
const { exportCommerceData } = require('../services/exportService');

const COMMERCE_COMMANDS = new Set([
  'commerce', 'currency', 'coupon', 'quote', 'milestone', 'invoice', 'conversion',
  'customer', 'loyalty', 'inventory', 'subscription', 'campaign', 'affiliate', 'revision', 'workflow'
]);

async function getMember(interaction) {
  if (!interaction.inGuild()) return null;
  return interaction.guild.members.fetch(interaction.user.id);
}

async function requireSettings(guildId) {
  const settings = await GuildSettings.findOne({ guildId });
  if (!settings) throw new Error('DealFlow is not configured. Use /shop setup.');
  return settings;
}

async function findOrder(guildId, publicOrderId) {
  const order = await Order.findOne({ guildId, orderId: publicOrderId.toUpperCase(), deletedAt: null });
  if (!order) throw new Error('Order not found.');
  return order;
}

function assertGuild(interaction) {
  if (!interaction.inGuild()) throw new Error('This command must be used in a Discord server.');
}

async function handleShop(interaction) {
  assertGuild(interaction);
  const member = await getMember(interaction);
  if (!canConfigureShop(member)) throw new Error('The Manage Server permission is required.');

  await deferEphemeral(interaction);
  const settings = await setupShop({
    guild: interaction.guild,
    actorId: interaction.user.id,
    options: {
      shopName: interaction.options.getString('name', true),
      staffRole: interaction.options.getRole('staff_role'),
      managerRole: interaction.options.getRole('manager_role'),
      moderatorRole: interaction.options.getRole('moderator_role'),
      orderCategory: interaction.options.getChannel('order_category'),
      disputeCategory: interaction.options.getChannel('dispute_category'),
      managementChannel: interaction.options.getChannel('management_channel'),
      reviewChannel: interaction.options.getChannel('review_channel'),
      terms: interaction.options.getString('terms')
    }
  });

  await respondV2(interaction, buildNoticeComponents({
    title: 'DealFlow is configured',
    description: `**${settings.shopName}** can now create products and publish an order panel.`,
    tone: 'success',
    details: [
      `**Orders** <#${settings.orderCategoryId}>\n**Disputes** <#${settings.disputeCategoryId}>`,
      `**Management** <#${settings.managementChannelId}>\n**Verified reviews** <#${settings.reviewChannelId}>`
    ]
  }));
}

async function handleProduct(interaction) {
  assertGuild(interaction);
  const settings = await requireSettings(interaction.guildId);
  const member = await getMember(interaction);
  const subcommand = interaction.options.getSubcommand();

  if (subcommand === 'create') {
    if (!isManager(member, settings)) throw new Error('Only managers can create products.');
    await deferEphemeral(interaction);
    const product = await Product.create({
      guildId: interaction.guildId,
      name: interaction.options.getString('name', true),
      description: interaction.options.getString('description', true),
      price: interaction.options.getNumber('price', true),
      currency: (interaction.options.getString('currency') || 'EUR').toUpperCase(),
      category: interaction.options.getString('category') || 'General',
      productType: interaction.options.getString('product_type') || 'SERVICE',
      subscriptionIntervalDays: interaction.options.getInteger('subscription_days'),
      createdBy: interaction.user.id
    });
    await recordAudit({ guildId: interaction.guildId, actorId: interaction.user.id, action: 'PRODUCT_CREATED', after: product.toObject() });
    await respondV2(interaction, buildNoticeComponents({
      title: 'Product created',
      description: `**${product.name}** is now available for ${formatMoney(product.price, product.currency)}.`,
      tone: 'success'
    }));
    return;
  }

  if (subcommand === 'edit') {
    if (!isManager(member, settings)) throw new Error('Only managers can edit products.');
    await deferEphemeral(interaction);
    const product = await Product.findOne({ _id: interaction.options.getString('product_id', true), guildId: interaction.guildId });
    if (!product) throw new Error('Product not found.');
    const fields = ['name', 'description', 'category'];
    for (const field of fields) {
      const value = interaction.options.getString(field);
      if (value !== null) product[field] = value;
    }
    const price = interaction.options.getNumber('price');
    const active = interaction.options.getBoolean('active');
    if (price !== null) product.price = price;
    if (active !== null) product.active = active;
    await product.save();
    await recordAudit({ guildId: interaction.guildId, actorId: interaction.user.id, action: 'PRODUCT_UPDATED', after: product.toObject() });
    await respondV2(interaction, buildNoticeComponents({ title: 'Product updated', description: `**${product.name}** was updated successfully.`, tone: 'success' }));
    return;
  }

  const products = await Product.find({ guildId: interaction.guildId, active: true }).sort({ category: 1, name: 1 }).limit(50);
  const description = products.length
    ? products.map((product) => `• **${product.name}** — ${formatMoney(product.price, product.currency)}\n  ${product.description}\n  -# Product ID: ${product.id}`).join('\n')
    : 'No active products.';
  await respondV2(interaction, [buildCard({
    accentColor: COLORS.PRIMARY,
    title: '🛍️ DealFlow products',
    description,
    footer: `${products.length} active product${products.length === 1 ? '' : 's'}`
  })], { ephemeral: true });
}

async function handlePanel(interaction) {
  assertGuild(interaction);
  const settings = await requireSettings(interaction.guildId);
  const member = await getMember(interaction);
  if (!isManager(member, settings)) throw new Error('Only managers can publish the order panel.');
  const target = interaction.options.getChannel('channel', true);
  const products = await Product.find({ guildId: interaction.guildId, active: true }).sort({ category: 1, name: 1 }).limit(25);
  if (!products.length) throw new Error('Create at least one active product before publishing the panel.');

  const select = new StringSelectMenuBuilder()
    .setCustomId('panel:product')
    .setPlaceholder('Select a product or service')
    .addOptions(products.map((product) => ({
      label: product.name.slice(0, 100),
      description: `${formatMoney(product.price, product.currency)} • ${product.category}`.slice(0, 100),
      value: product.id
    })));
  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('panel:prices').setLabel('View prices').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('panel:terms').setLabel('Read terms').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('panel:contact').setLabel('Contact staff').setStyle(ButtonStyle.Primary)
  );
  const panel = buildCard({
    accentColor: COLORS.PURPLE,
    title: `🛒 ${settings.shopName} • Place an order`,
    description: 'Select a product. DealFlow will open a form and then create a private channel with the staff team.',
    sections: [
      '**1.** Choose a product\n**2.** Complete the modal\n**3.** Track the entire order in Discord'
    ],
    actions: [new ActionRowBuilder().addComponents(select), buttons],
    footer: 'No external website • The entire transaction stays inside Discord.'
  });
  await target.send(v2Payload([panel]));
  settings.panelChannelId = target.id;
  await settings.save();
  await respondV2(interaction, buildNoticeComponents({
    title: 'Panel published',
    description: `The Components V2 panel is now available in ${target}.`,
    tone: 'success'
  }), { ephemeral: true });
}

async function handleStaff(interaction) {
  assertGuild(interaction);
  const settings = await requireSettings(interaction.guildId);
  const member = await getMember(interaction);
  if (!isManager(member, settings)) throw new Error('Only managers can manage staff.');
  const subcommand = interaction.options.getSubcommand();
  const user = interaction.options.getUser('member', true);
  if (subcommand === 'profile') {
    const staff = await StaffMember.findOne({ guildId: interaction.guildId, userId: user.id });
    if (!staff) throw new Error('Staff profile not found.');
    const rating = staff.stats.ratingCount ? staff.stats.totalRating / staff.stats.ratingCount : 0;
    await respondV2(interaction, [buildCard({
      accentColor: staff.available && !staff.assignmentsPaused ? COLORS.SUCCESS : COLORS.WARNING,
      title: 'Staff performance profile',
      description: `${user}\n**Availability** ${staff.available ? 'Available' : 'Unavailable'}\n**Automatic assignments** ${staff.assignmentsPaused ? 'Paused' : 'Enabled'}`,
      sections: [
        `**Specialties** ${staff.specialties.join(' • ') || 'None'}\n**Languages** ${staff.languages.join(' • ') || 'None'}\n**Capacity** ${staff.maxActiveOrders}`,
        `**Completed orders** ${staff.stats.completedOrders}\n**Average rating** ${rating.toFixed(2)}/5\n**Average response** ${staff.stats.averageResponseMinutes.toFixed(1)} minutes\n**Average delivery** ${staff.stats.averageDeliveryHours.toFixed(1)} hours`
      ]
    })], { ephemeral: true });
    return;
  }
  if (subcommand === 'availability') {
    await deferEphemeral(interaction);
    const languages = (interaction.options.getString('languages') || '').split(',').map((value) => value.trim()).filter(Boolean).slice(0, 10);
    const staff = await StaffMember.findOneAndUpdate(
      { guildId: interaction.guildId, userId: user.id },
      { $set: { available: interaction.options.getBoolean('available', true), assignmentsPaused: interaction.options.getBoolean('paused', true), manualPriority: interaction.options.getInteger('priority') || 0, languages } },
      { new: true, upsert: true, runValidators: true }
    );
    await recordAudit({ guildId: interaction.guildId, actorId: interaction.user.id, action: 'STAFF_AVAILABILITY_UPDATED', after: staff.toObject() });
    await respondV2(interaction, buildNoticeComponents({ title: 'Staff availability updated', description: `${user} assignment settings were saved.`, tone: 'success' }));
    return;
  }
  const specialties = (interaction.options.getString('specialties') || '')
    .split(',').map((value) => value.trim()).filter(Boolean).slice(0, 10);
  const staff = await StaffMember.findOneAndUpdate(
    { guildId: interaction.guildId, userId: user.id },
    {
      $set: {
        specialties,
        maxActiveOrders: interaction.options.getInteger('max_active') || settings.defaultMaxActiveOrders,
        available: true
      }
    },
    { new: true, upsert: true, runValidators: true }
  );
  await recordAudit({ guildId: interaction.guildId, actorId: interaction.user.id, action: 'STAFF_UPSERTED', after: staff.toObject() });
  await respondV2(interaction, buildNoticeComponents({
    title: 'Staff profile saved',
    description: `${user} can receive up to **${staff.maxActiveOrders} active orders**.`,
    tone: 'success',
    details: specialties.length ? [`**Specialties** ${specialties.join(' • ')}`] : []
  }), { ephemeral: true });
}

async function handleOrder(interaction, client) {
  assertGuild(interaction);
  const settings = await requireSettings(interaction.guildId);
  const member = await getMember(interaction);
  const subcommand = interaction.options.getSubcommand();
  const order = await findOrder(interaction.guildId, interaction.options.getString('id', true));

  if (subcommand === 'view') {
    if (!canViewOrder(member, order, settings)) throw new Error('You cannot view this order.');
    await respondV2(interaction, buildOrderComponents(order, {
      includeActions: canManageOrder(member, order, settings)
    }), { ephemeral: true });
    return;
  }

  if (!canManageOrder(member, order, settings) && !isManager(member, settings)) {
    throw new Error('You cannot modify this order.');
  }
  await deferEphemeral(interaction);

  if (subcommand === 'pulse') {
    const pulse = await refreshFlowPulse(order);
    await respondV2(interaction, buildFlowPulseComponents(order, pulse));
    return;
  }

  if (subcommand === 'assign') {
    if (!isManager(member, settings)) throw new Error('Only a manager can assign staff.');
    const user = interaction.options.getUser('member', true);
    await assignStaff({ client, order, staffId: user.id, actorId: interaction.user.id });
    await respondV2(interaction, buildNoticeComponents({ title: 'Order assigned', description: `**${order.orderId}** is now assigned to ${user}.`, tone: 'success' }));
    return;
  }
  if (subcommand === 'autoassign') {
    if (!isManager(member, settings)) throw new Error('Only a manager can start automatic assignment.');
    const result = await autoAssignStaff({ client, order, actorId: interaction.user.id });
    await respondV2(interaction, buildNoticeComponents({
      title: 'Smart assignment completed',
      description: `**${order.orderId}** was assigned to <@${result.staffId}>.`,
      tone: 'purple',
      details: [
        `**Matching specialty** ${result.matchesSpecialty ? 'Yes' : 'No'}\n**Workload before assignment** ${result.activeCount} / ${result.maximum}\n**Selection score** ${result.score}`
      ]
    }), { allowedMentions: { parse: [] } });
    return;
  }
  if (subcommand === 'status') {
    const status = interaction.options.getString('status', true);
    if (status === ORDER_STATUS.COMPLETED) {
      await completeOrder({ client, order, actorId: interaction.user.id });
    } else {
      await changeStatus({ client, order, status, actorId: interaction.user.id, reason: interaction.options.getString('reason') });
    }
    await respondV2(interaction, buildNoticeComponents({ title: 'Status updated', description: `**${order.orderId}** → **${STATUS_LABELS[status]}**`, tone: 'success' }));
    return;
  }
  if (subcommand === 'progress') {
    const progress = interaction.options.getInteger('value', true);
    await setProgress({ client, order, progress, actorId: interaction.user.id });
    await respondV2(interaction, buildNoticeComponents({ title: 'Progress updated', description: `**${order.orderId}** is now at **${progress}%**.`, tone: 'success' }));
    return;
  }
  if (subcommand === 'deadline') {
    const deadline = parseDeadline(interaction.options.getString('date', true));
    const reason = interaction.options.getString('reason', true);
    const before = order.deadline;
    order.deadline = deadline;
    order.deadlineHistory.push({ from: before, to: deadline, actorId: interaction.user.id, reason });
    order.remindersSent = [];
    await order.save();
    await Promise.all([
      recordAudit({ guildId: order.guildId, order, actorId: interaction.user.id, action: 'DEADLINE_CHANGED', before, after: deadline, metadata: { reason } }),
      postHistory(client, order, `⏰ New deadline: <t:${Math.floor(deadline.getTime() / 1000)}:F> • ${reason}`),
      updateOrderMessage(client, order)
    ]);
    await respondV2(interaction, buildNoticeComponents({ title: 'Deadline updated', description: `**${order.orderId}** must be completed <t:${Math.floor(deadline.getTime() / 1000)}:R>.`, tone: 'success' }));
    return;
  }
  if (subcommand === 'complete') {
    const passport = await completeOrder({ client, order, actorId: interaction.user.id });
    await respondV2(interaction, buildNoticeComponents({ title: 'Order completed', description: `Deal Passport generated: \`${passport.verificationCode}\`.`, tone: 'purple' }));
    return;
  }
  if (subcommand === 'cancel') {
    if (!isManager(member, settings)) throw new Error('Only managers can cancel orders.');
    const reason = interaction.options.getString('reason', true);
    await changeStatus({ client, order, status: ORDER_STATUS.CANCELLED, actorId: interaction.user.id, reason });
    const reservation = order.commerce?.inventoryReservation;
    if (reservation?.inventoryId) {
      await releaseProductInventory(reservation, order._id);
      order.commerce.inventoryReservation = { inventoryId: null, mode: null };
      await order.save();
    }
    await recordConversionEvent({ guildId: order.guildId, userId: order.customerId, orderId: order._id, productId: order.productId, type: 'ORDER_CANCELLED' }).catch(() => null);
    await respondV2(interaction, buildNoticeComponents({ title: 'Order cancelled', description: `**${order.orderId}** was cancelled and eligible reserved inventory was released.`, tone: 'warning' }));
  }
}

async function handlePayment(interaction, client) {
  assertGuild(interaction);
  const shopSettings = await requireSettings(interaction.guildId);
  const member = await getMember(interaction);
  const subcommand = interaction.options.getSubcommand();

  if (subcommand === 'setup') {
    if (!canConfigureShop(member)) throw new Error('Manage Server permission is required to configure automatic payments.');
    await deferEphemeral(interaction);
    const result = await configurePaymentSettings({
      guildId: interaction.guildId,
      actorId: interaction.user.id,
      input: {
        networkName: interaction.options.getString('network', true),
        chainId: interaction.options.getInteger('chain_id', true),
        walletAddress: interaction.options.getString('wallet', true),
        assetType: interaction.options.getString('asset_type', true),
        assetSymbol: interaction.options.getString('symbol', true),
        assetDecimals: interaction.options.getInteger('decimals', true),
        tokenAddress: interaction.options.getString('token_contract'),
        requiredConfirmations: interaction.options.getInteger('confirmations') || 3,
        fingerprintEnabled: interaction.options.getBoolean('fingerprint') ?? true,
        fingerprintDigits: interaction.options.getInteger('fingerprint_digits') || 3,
        underpaymentToleranceBps: interaction.options.getInteger('tolerance_bps') || 0,
        scanBlockBatch: interaction.options.getInteger('block_batch') || 25,
        explorerTransactionUrl: interaction.options.getString('explorer_url')
      }
    });
    await respondV2(interaction, buildNoticeComponents({
      title: 'Automatic payments configured',
      description: `DealFlow is now tracking **${result.settings.assetSymbol}** on **${result.settings.networkName}**.`,
      tone: 'success',
      details: [
        `**Wallet** \`${result.settings.walletAddress}\`\n**Chain ID** ${result.settings.chainId}\n**Confirmations** ${result.settings.requiredConfirmations}`,
        `**Current tracked balance** ${result.snapshot.trackedBalanceDisplay} ${result.settings.assetSymbol}\n**Fingerprint matching** ${result.settings.fingerprintEnabled ? 'Enabled' : 'Disabled'}`
      ]
    }));
    return;
  }

  if (subcommand === 'wallet') {
    if (!isManager(member, shopSettings)) throw new Error('Only managers can view the wallet tracker.');
    await deferEphemeral(interaction);
    const overview = await getWalletOverview(interaction.guildId, {
      refresh: interaction.options.getBoolean('refresh') || false
    });
    await respondV2(interaction, buildWalletTrackerComponents(overview));
    return;
  }

  if (subcommand === 'unmatched') {
    if (!isManager(member, shopSettings)) throw new Error('Only managers can view unmatched transactions.');
    const paymentSettings = await PaymentSettings.findOne({ guildId: interaction.guildId });
    if (!paymentSettings) throw new Error('Automatic payments are not configured for this server.');
    const transfers = await WalletTransaction.find({ guildId: interaction.guildId, chainId: paymentSettings.chainId, paymentIntentId: null }).sort({ blockNumber: -1 }).limit(15);
    await respondV2(interaction, [buildCard({
      accentColor: transfers.length ? COLORS.WARNING : COLORS.SUCCESS,
      title: 'Payment Reconciliation Center',
      description: transfers.length
        ? transfers.map((transfer) => `• **${transfer.amountDisplay} ${transfer.assetSymbol}** • \`${transfer.txHash}\`\n  From \`${transfer.from}\` • block ${transfer.blockNumber}`).join('\n')
        : 'No unmatched incoming transfers.',
      footer: 'Use /payment reconcile after verifying the order and payer evidence'
    })], { ephemeral: true });
    return;
  }

  const order = await findOrder(interaction.guildId, interaction.options.getString('id', true));

  if (subcommand === 'refund') {
    if (!isManager(member, shopSettings)) throw new Error('Only managers can record refunds.');
    await deferEphemeral(interaction);
    const amount = interaction.options.getNumber('amount', true);
    if (amount > order.price.amount) throw new Error('The refund cannot exceed the order total.');
    const before = order.payment.toObject?.() || { ...order.payment };
    const previousRefund = before.refundedAmount || 0;
    if (amount < previousRefund) throw new Error('The cumulative refunded amount cannot be reduced.');
    order.payment.status = amount < order.price.amount ? PAYMENT_STATUS.PARTIALLY_REFUNDED : PAYMENT_STATUS.REFUNDED;
    order.payment.refundedAmount = amount;
    order.payment.refundedAt = new Date();
    order.payment.refundReason = interaction.options.getString('reason', true);
    await order.save();
    if (order.passportId) {
      const passport = await DealPassport.findById(order.passportId);
      if (passport) {
        passport.paymentStatus = order.payment.status;
        passport.refundedAmount = amount;
        const proof = signPassport(passport);
        passport.integrityHash = proof.integrityHash;
        passport.signature = proof.signature;
        await passport.save();
      }
    }
    await Invoice.updateMany({ orderId: order._id }, { $set: { status: amount < order.price.amount ? 'PARTIALLY_REFUNDED' : 'REFUNDED' } });
    await Promise.all([
      recordAudit({ guildId: order.guildId, order, actorId: interaction.user.id, action: 'PAYMENT_REFUNDED', before, after: order.payment }),
      postHistory(client, order, `Refund of **${formatMoney(amount, order.price.currency)}** recorded by <@${interaction.user.id}> • ${order.payment.refundReason}`),
      updateOrderMessage(client, order)
    ]);
    const refundDelta = amount - previousRefund;
    if (refundDelta > 0 && order.loyaltyAwardedAt) {
      const commerceSettings = await CommerceSettings.findOne({ guildId: order.guildId });
      const points = Math.floor(refundDelta * (commerceSettings?.pointsPerCurrencyUnit ?? 1));
      if (points > 0) await adjustLoyalty({ guildId: order.guildId, userId: order.customerId, points: -points, reason: `Refund for ${order.orderId}`, actorId: interaction.user.id, orderId: order._id });
    }
    await respondV2(interaction, buildNoticeComponents({ title: 'Refund recorded', description: `${formatMoney(amount, order.price.currency)} was marked as refunded for **${order.orderId}**.`, tone: 'warning' }));
    return;
  }

  if (subcommand === 'request') {
    if (!isManager(member, shopSettings)) throw new Error('Only managers can create payment requests.');
    await deferEphemeral(interaction);
    const result = await createPaymentIntent({
      client,
      order,
      actorId: interaction.user.id,
      amountDisplay: interaction.options.getString('amount', true),
      expectedSenderAddress: interaction.options.getString('sender'),
      expiresMinutes: interaction.options.getInteger('expires_minutes') || 60
    });
    await respondV2(interaction, buildPaymentStatusComponents(result.intent, result.settings));
    return;
  }

  if (subcommand === 'status') {
    if (!canViewOrder(member, order, shopSettings)) throw new Error('You cannot view this order payment.');
    const [intent, paymentSettings] = await Promise.all([
      getLatestIntentForOrder(order._id),
      PaymentSettings.findOne({ guildId: interaction.guildId })
    ]);
    if (!intent || !paymentSettings) throw new Error('No automatic payment request exists for this order.');
    await respondV2(interaction, buildPaymentStatusComponents(intent, paymentSettings), { ephemeral: true });
    return;
  }

  if (subcommand === 'verify') {
    if (!canViewOrder(member, order, shopSettings)) throw new Error('You cannot verify this order payment.');
    const intent = await getLatestIntentForOrder(order._id);
    if (!intent) throw new Error('No automatic payment request exists for this order.');
    await deferEphemeral(interaction);
    const result = await verifyPaymentIntent({
      client,
      intent,
      txHash: interaction.options.getString('transaction_hash', true),
      actorId: interaction.user.id
    });
    await respondV2(interaction, buildPaymentStatusComponents(result.intent, result.settings));
    return;
  }

  if (subcommand === 'reconcile') {
    if (!isManager(member, shopSettings)) throw new Error('Only managers can reconcile unmatched payments.');
    const intent = await getLatestIntentForOrder(order._id);
    if (!intent) throw new Error('Create a payment request for this order before reconciling a transaction.');
    await deferEphemeral(interaction);
    const result = await verifyPaymentIntent({ client, intent, txHash: interaction.options.getString('transaction_hash', true), actorId: interaction.user.id });
    await respondV2(interaction, buildPaymentStatusComponents(result.intent, result.settings));
    return;
  }

  if (!isManager(member, shopSettings)) throw new Error('Only managers can manually confirm payments.');
  await deferEphemeral(interaction);
  const before = order.payment.toObject?.() || { ...order.payment };
  order.price.amount = interaction.options.getNumber('amount', true);
  order.price.currency = interaction.options.getString('currency', true).toUpperCase();
  order.payment.status = PAYMENT_STATUS.PAYMENT_CONFIRMED;
  order.payment.method = interaction.options.getString('method', true);
  order.payment.transactionReference = interaction.options.getString('reference');
  order.payment.confirmedBy = interaction.user.id;
  order.payment.confirmedAt = new Date();
  await order.save();
  await Invoice.updateMany({ orderId: order._id, status: 'ISSUED' }, { $set: { status: 'PAID', paymentReference: order.payment.transactionReference } });
  await Promise.all([
    recordAudit({ guildId: order.guildId, order, actorId: interaction.user.id, action: 'PAYMENT_CONFIRMED', before, after: order.payment }),
    postHistory(client, order, `Payment of **${formatMoney(order.price.amount, order.price.currency)}** was manually confirmed by <@${interaction.user.id}>.`),
    updateOrderMessage(client, order)
  ]);
  await recordConversionEvent({ guildId: order.guildId, userId: order.customerId, orderId: order._id, productId: order.productId, campaignCode: order.commerce?.campaignCode, affiliateCode: order.commerce?.affiliateCode, type: 'PAYMENT_CONFIRMED', value: order.price.amount, currency: order.price.currency }).catch(() => null);
  await awardOrderLoyalty(order, interaction.user.id).catch(() => null);
  await settleAffiliateForOrder(order).catch(() => null);
  await syncCustomerProfile(order.guildId, order.customerId).catch(() => null);
  await respondV2(interaction, buildNoticeComponents({
    title: 'Payment confirmed manually',
    description: `${formatMoney(order.price.amount, order.price.currency)} was confirmed for **${order.orderId}**.`,
    tone: 'success',
    details: ['DealFlow stores confirmation metadata only. It never stores bank card information or private keys.']
  }));
}

async function handleDelivery(interaction, client) {
  assertGuild(interaction);
  const settings = await requireSettings(interaction.guildId);
  const member = await getMember(interaction);
  const order = await findOrder(interaction.guildId, interaction.options.getString('id', true));
  if (!canManageOrder(member, order, settings)) throw new Error('You cannot deliver this order.');
  await deferEphemeral(interaction);
  const delivery = await sendDelivery({
    client,
    order,
    actorId: interaction.user.id,
    attachment: interaction.options.getAttachment('file'),
    text: interaction.options.getString('text'),
    isFinal: interaction.options.getBoolean('final') || false
  });
  await respondV2(interaction, buildNoticeComponents({ title: 'Delivery recorded', description: `Delivery **v${delivery.version}** is now available in Discord.`, tone: 'success' }));
}

async function handleStats(interaction) {
  assertGuild(interaction);
  const settings = await requireSettings(interaction.guildId);
  const member = await getMember(interaction);
  if (!isManager(member, settings)) throw new Error('Statistics are restricted to managers.');
  const subcommand = interaction.options.getSubcommand();
  await deferEphemeral(interaction);
  if (subcommand === 'products') {
    const rows = await getProductStats(interaction.guildId);
    await respondV2(interaction, [buildCard({ accentColor: COLORS.PURPLE, title: 'Product performance', description: rows.length ? rows.map((row) => `• **${row._id}**\n  ${row.orders} orders • ${row.completed} completed • ${row.confirmedRevenue.toFixed(2)} confirmed revenue`).join('\n') : 'No product statistics available.' })]);
    return;
  }
  if (subcommand === 'staff') {
    const rows = await getStaffStats(interaction.guildId);
    await respondV2(interaction, [buildCard({ accentColor: COLORS.PRIMARY, title: 'Staff operations', description: rows.length ? rows.map((row) => `• <@${row._id}> • **${row.completed}/${row.orders} completed** • ${row.overdue} overdue • risk ${Number(row.averageRisk || 0).toFixed(1)}`).join('\n') : 'No staff statistics available.' })]);
    return;
  }
  if (subcommand === 'monthly') {
    const rows = await getMonthlyStats(interaction.guildId, interaction.options.getInteger('months') || 12);
    await respondV2(interaction, [buildCard({ accentColor: COLORS.SUCCESS, title: 'Monthly commerce trend', description: rows.length ? rows.map((row) => `• **${row._id}** • ${row.orders} orders • ${row.completed} completed • ${row.revenue.toFixed(2)} revenue`).join('\n') : 'No monthly statistics available.' })]);
    return;
  }
  if (subcommand === 'export') {
    const result = await exportCommerceData(interaction.guildId, interaction.options.getString('type', true));
    const attachment = new AttachmentBuilder(Buffer.from(result.csv, 'utf8'), { name: result.fileName });
    const file = new FileBuilder().setURL(`attachment://${result.fileName}`);
    await respondV2(interaction, [buildCard({
      accentColor: COLORS.PRIMARY,
      title: 'Commerce export ready',
      description: `**${result.count} records** exported as \`${result.fileName}\`.`,
      files: [file],
      footer: 'The file is delivered only through this private Discord interaction'
    })], { files: [attachment] });
    return;
  }
  const stats = await getOverview(interaction.guildId);
  const completionRate = stats.total ? Math.round((stats.completed / stats.total) * 100) : 0;
  await respondV2(interaction, [buildCard({
    accentColor: COLORS.PRIMARY,
    title: `📊 ${settings.shopName} • Statistics`,
    description: 'Overview calculated from the orders recorded in this server.',
    sections: [
      `**Active** ${stats.active}\n**Completed** ${stats.completed}\n**Cancelled** ${stats.cancelled}`,
      `**Confirmed revenue** ${formatMoney(stats.confirmedRevenue, 'EUR')}\n**Overdue** ${stats.overdue}\n**Disputes** ${stats.disputes}`,
      `**At-risk FlowPulse** ${stats.atRisk}\n**Critical cases** ${stats.critical}\n**Average risk** ${stats.averageRisk.toFixed(1)} / 100`,
      `**Completion rate** ${completionRate}%\n**Average rating** ${stats.averageRating.toFixed(2)} / 5\n**Verified reviews** ${stats.reviewCount}`
    ],
    footer: 'Revenue based on DealFlow confirmations • Data isolated per server'
  })]);
}

async function handlePassport(interaction) {
  const code = interaction.options.getString('code', true).toUpperCase();
  if (interaction.inGuild()) await deferEphemeral(interaction);
  else await interaction.deferReply();
  const passport = await DealPassport.findOne({ verificationCode: code });
  if (!passport) throw new Error('Invalid Deal Passport code.');
  await sealLegacyPassport(passport);
  const integrity = verifyPassportIntegrity(passport);
  passport.integrityStatus = integrity.valid;
  if (!integrity.valid) throw new Error('The Deal Passport integrity proof is invalid.');
  const [order, review] = await Promise.all([
    Order.findById(passport.orderId),
    passport.reviewId ? Review.findById(passport.reviewId) : null
  ]);
  if (!order) throw new Error('The order linked to this passport could not be found.');
  await respondV2(interaction, buildPassportComponents(passport, order, review));
}

async function handleDisputeCommand(interaction) {
  assertGuild(interaction);
  const [settings, member, order] = await Promise.all([
    requireSettings(interaction.guildId),
    getMember(interaction),
    findOrder(interaction.guildId, interaction.options.getString('id', true))
  ]);
  if (!isModerator(member, settings)) throw new Error('Moderator access is required.');
  const dispute = await Dispute.findOne({ orderId: order._id });
  if (!dispute) throw new Error('No dispute exists for this order.');
  await deferEphemeral(interaction);
  const history = order.statusHistory.slice(-10).map((entry) => `• ${entry.to} by <@${entry.actorId}>${entry.reason ? ` — ${entry.reason}` : ''}`).join('\n') || 'No status history.';
  const evidence = dispute.evidence.length
    ? dispute.evidence.map((entry, index) => `${index + 1}. <@${entry.authorId}> — ${entry.content || 'Attachment evidence'}${entry.attachmentUrl ? ` • ${entry.attachmentUrl}` : ''}`).join('\n')
    : 'No structured evidence submitted.';
  await respondV2(interaction, [buildCard({
    accentColor: COLORS.DANGER,
    title: `${interaction.options.getSubcommand() === 'summary' ? 'Neutral case summary' : 'Dispute record'} • ${order.orderId}`,
    description: `**Opened by** <@${dispute.openedBy}>\n**Status** ${dispute.status}\n**Original reason**\n> ${dispute.reason}`,
    sections: [
      `**Customer** <@${order.customerId}>\n**Assigned staff** ${order.assignedStaffId ? `<@${order.assignedStaffId}>` : 'Unassigned'}\n**Product** ${order.productSnapshot.name}\n**Price** ${formatMoney(order.price.amount, order.price.currency)}`,
      `**Payment** ${order.payment.status}\n**Refunded** ${formatMoney(order.payment.refundedAmount || 0, order.price.currency)}\n**Deadline** ${order.deadline ? `<t:${Math.floor(order.deadline.getTime() / 1000)}:F>` : 'Not set'}\n**Deliveries** ${order.deliveries.length}\n**Revisions** ${order.revisions.length}`,
      `### Recent status history\n${history}`,
      `### Evidence index\n${evidence}`,
      '### Neutrality statement\nDealFlow organizes recorded facts and does not decide which party is right. A human moderator remains responsible for the outcome.'
    ],
    footer: 'Generated from the order, payment, delivery, revision, and dispute records'
  })]);
}

async function handleCommand(interaction, client) {
  if (COMMERCE_COMMANDS.has(interaction.commandName)) return handleCommerceCommand(interaction, client);
  if (interaction.commandName === 'support') return handleSupportCommand(interaction, client);
  switch (interaction.commandName) {
    case 'shop': return handleShop(interaction);
    case 'product': return handleProduct(interaction);
    case 'panel': return handlePanel(interaction);
    case 'staff': return handleStaff(interaction);
    case 'order': return handleOrder(interaction, client);
    case 'payment': return handlePayment(interaction, client);
    case 'delivery': return handleDelivery(interaction, client);
    case 'stats': return handleStats(interaction);
    case 'passport': return handlePassport(interaction);
    case 'dispute': return handleDisputeCommand(interaction);
    default: throw new Error('Unknown command.');
  }
}

module.exports = { findOrder, handleCommand, requireSettings };
