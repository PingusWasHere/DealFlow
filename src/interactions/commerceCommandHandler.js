const { Types } = require('mongoose');
const GuildSettings = require('../models/GuildSettings');
const Product = require('../models/Product');
const Order = require('../models/Order');
const Quote = require('../models/Quote');
const Coupon = require('../models/Coupon');
const CurrencyRate = require('../models/CurrencyRate');
const Invoice = require('../models/Invoice');
const Subscription = require('../models/Subscription');
const Campaign = require('../models/Campaign');
const Affiliate = require('../models/Affiliate');
const CustomerProfile = require('../models/CustomerProfile');
const ConversionEvent = require('../models/ConversionEvent');
const { COLORS, ORDER_STATUS, STATUS_LABELS } = require('../config/constants');
const { isManager, canManageOrder, canViewOrder } = require('../permissions/checks');
const { buildCard, buildNoticeComponents, deferEphemeral, respondV2, v2Payload } = require('../utils/discordUi');
const {
  buildConversionComponents,
  buildCustomerProfileComponents,
  buildInventoryComponents,
  buildInvoiceComponents,
  buildMilestoneComponents,
  buildQuoteComponents
} = require('../utils/commerceUi');
const { formatMoney } = require('../utils/format');
const {
  addMilestone,
  configureCommerce,
  convertCurrency,
  createCoupon,
  createInvoice,
  createQuote,
  setCurrencyRate
} = require('../services/commerceService');
const { getConversionFunnel } = require('../services/conversionService');
const { adjustLoyalty, syncCustomerProfile } = require('../services/customerService');
const { addLicenseKey, configureInventory, deliverLicenseKey, getInventoryStatus } = require('../services/inventoryService');
const { createSubscription, updateSubscriptionStatus, advanceSubscription } = require('../services/subscriptionService');
const { attributeOrder, createCampaign, registerAffiliate } = require('../services/growthService');
const { createPaymentIntent } = require('../services/paymentService');
const { parseDeadline } = require('../validators/orderValidators');
const { recordAudit } = require('../services/auditService');

async function context(interaction) {
  if (!interaction.inGuild()) throw new Error('This command must be used in a Discord server.');
  const [settings, member] = await Promise.all([
    GuildSettings.findOne({ guildId: interaction.guildId }),
    interaction.guild.members.fetch(interaction.user.id)
  ]);
  if (!settings) throw new Error('DealFlow is not configured. Use /shop setup.');
  return { settings, member };
}

function requireManager(member, settings) {
  if (!isManager(member, settings)) throw new Error('Manager access is required.');
}

async function findOrder(guildId, publicId) {
  const order = await Order.findOne({ guildId, orderId: publicId.toUpperCase(), deletedAt: null });
  if (!order) throw new Error('Order not found.');
  return order;
}

async function findProduct(guildId, reference) {
  const conditions = [{ name: new RegExp(`^${reference.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }];
  if (Types.ObjectId.isValid(reference)) conditions.push({ _id: reference });
  const product = await Product.findOne({ guildId, $or: conditions });
  if (!product) throw new Error('Product not found. Use its exact name or database ID.');
  return product;
}

async function handleCommerce(interaction) {
  const { settings, member } = await context(interaction);
  requireManager(member, settings);
  await deferEphemeral(interaction);
  const result = await configureCommerce({
    guildId: interaction.guildId,
    actorId: interaction.user.id,
    baseCurrency: interaction.options.getString('base_currency', true).toUpperCase(),
    defaultTaxBps: Math.round(interaction.options.getNumber('tax_percent') * 100),
    pointsPerCurrencyUnit: interaction.options.getNumber('points_per_unit') ?? 1
  });
  await respondV2(interaction, buildNoticeComponents({
    title: 'Commerce settings saved',
    description: `The shop base currency is **${result.baseCurrency}**.`,
    tone: 'success',
    details: [`**Default tax** ${(result.defaultTaxBps / 100).toFixed(2)}%\n**Loyalty points per currency unit** ${result.pointsPerCurrencyUnit}`]
  }));
}

async function handleCurrency(interaction, client) {
  const { settings, member } = await context(interaction);
  const subcommand = interaction.options.getSubcommand();
  if (subcommand === 'set') {
    requireManager(member, settings);
    await deferEphemeral(interaction);
    const expires = interaction.options.getString('expires_at');
    const result = await setCurrencyRate({
      guildId: interaction.guildId,
      actorId: interaction.user.id,
      fromCurrency: interaction.options.getString('from', true),
      toCurrency: interaction.options.getString('to', true),
      rate: interaction.options.getNumber('rate', true),
      feeBps: interaction.options.getInteger('fee_bps') || 0,
      expiresAt: expires ? parseDeadline(expires) : null
    });
    await respondV2(interaction, buildNoticeComponents({ title: 'Currency rate saved', description: `1 ${result.fromCurrency} = ${result.rate} ${result.toCurrency}`, tone: 'success', details: [`**Conversion fee** ${(result.feeBps / 100).toFixed(2)}%`] }));
    return;
  }
  if (subcommand === 'convert') {
    const result = await convertCurrency({ guildId: interaction.guildId, amount: interaction.options.getNumber('amount', true), fromCurrency: interaction.options.getString('from', true), toCurrency: interaction.options.getString('to', true) });
    await respondV2(interaction, [buildCard({
      accentColor: COLORS.PRIMARY,
      title: 'Currency conversion',
      description: `${result.amount} ${result.from} → **${result.converted} ${result.to}**`,
      sections: [`**Locked rate** ${result.rate}\n**Fee** ${result.feeBps / 100}%${result.fee ? ` • ${result.fee} ${result.to}` : ''}`],
      footer: 'The shop controls its rates; this is not a live market quote unless an administrator updates it'
    })], { ephemeral: true });
    return;
  }
  if (subcommand === 'lock') {
    requireManager(member, settings);
    await deferEphemeral(interaction);
    const order = await findOrder(interaction.guildId, interaction.options.getString('id', true));
    const result = await convertCurrency({ guildId: interaction.guildId, amount: order.price.amount, fromCurrency: order.price.currency, toCurrency: interaction.options.getString('to', true) });
    const before = { amount: order.price.amount, currency: order.price.currency };
    order.commerce.conversion = { fromCurrency: result.from, toCurrency: result.to, rate: result.rate, feeBps: result.feeBps, lockedAt: result.lockedAt };
    order.price.amount = result.converted;
    order.price.currency = result.to;
    await order.save();
    const { updateOrderMessage } = require('../services/orderService');
    await updateOrderMessage(client, order);
    await recordAudit({ guildId: order.guildId, order, actorId: interaction.user.id, action: 'ORDER_CURRENCY_LOCKED', before, after: { amount: order.price.amount, currency: order.price.currency, rate: result.rate } });
    await respondV2(interaction, buildNoticeComponents({ title: 'Order conversion locked', description: `**${order.orderId}** is now ${formatMoney(order.price.amount, order.price.currency)}.`, tone: 'success', details: [`**Rate** ${result.rate}\n**Fee** ${result.feeBps / 100}%\n**Locked at** <t:${Math.floor(result.lockedAt.getTime() / 1000)}:F>`] }));
    return;
  }
  const rates = await CurrencyRate.find({ guildId: interaction.guildId }).sort({ fromCurrency: 1, toCurrency: 1 });
  await respondV2(interaction, [buildCard({ accentColor: COLORS.PRIMARY, title: 'Configured currency rates', description: rates.length ? rates.map((rate) => `• **${rate.fromCurrency}/${rate.toCurrency}** ${rate.rate} • fee ${rate.feeBps / 100}%`).join('\n') : 'No currency rates configured.' })], { ephemeral: true });
}

async function handleCoupon(interaction) {
  const { settings, member } = await context(interaction);
  requireManager(member, settings);
  const subcommand = interaction.options.getSubcommand();
  if (subcommand === 'create') {
    await deferEphemeral(interaction);
    const expires = interaction.options.getString('expires_at');
    const coupon = await createCoupon({
      guildId: interaction.guildId,
      actorId: interaction.user.id,
      input: {
        code: interaction.options.getString('code', true),
        description: interaction.options.getString('description') || '',
        type: interaction.options.getString('type', true),
        value: interaction.options.getNumber('value', true),
        currency: interaction.options.getString('currency')?.toUpperCase(),
        minimumSubtotal: interaction.options.getNumber('minimum') || 0,
        maximumUses: interaction.options.getInteger('maximum_uses'),
        expiresAt: expires ? parseDeadline(expires) : null
      }
    });
    await respondV2(interaction, buildNoticeComponents({ title: 'Coupon created', description: `Coupon **${coupon.code}** is active.`, tone: 'success', details: [`**Type** ${coupon.type}\n**Value** ${coupon.value}${coupon.type === 'PERCENT' ? '%' : ` ${coupon.currency}`}`] }));
    return;
  }
  const coupons = await Coupon.find({ guildId: interaction.guildId }).sort({ createdAt: -1 }).limit(25);
  await respondV2(interaction, [buildCard({ accentColor: COLORS.PURPLE, title: 'Coupons', description: coupons.length ? coupons.map((coupon) => `• **${coupon.code}** • ${coupon.value}${coupon.type === 'PERCENT' ? '%' : ` ${coupon.currency}`} • ${coupon.uses}${coupon.maximumUses ? `/${coupon.maximumUses}` : ''} uses • ${coupon.active ? 'Active' : 'Inactive'}`).join('\n') : 'No coupons created.' })]);
}

async function handleQuote(interaction, client) {
  const { settings, member } = await context(interaction);
  const subcommand = interaction.options.getSubcommand();
  const order = await findOrder(interaction.guildId, interaction.options.getString('id', true));
  if (subcommand === 'create') {
    requireManager(member, settings);
    await deferEphemeral(interaction);
    const quote = await createQuote({
      order,
      actorId: interaction.user.id,
      amount: interaction.options.getNumber('amount', true),
      currency: interaction.options.getString('currency', true),
      couponCode: interaction.options.getString('coupon'),
      taxBps: interaction.options.getNumber('tax_percent') === null ? null : Math.round(interaction.options.getNumber('tax_percent') * 100),
      validHours: interaction.options.getInteger('valid_hours') || 72,
      terms: interaction.options.getString('terms') || '',
      revisionLimit: interaction.options.getInteger('revisions') || 0
    });
    const channel = await client.channels.fetch(order.channelId).catch(() => null);
    if (channel?.isTextBased()) await channel.send(v2Payload(buildQuoteComponents(quote), { allowedMentions: { users: [order.customerId] } }));
    await respondV2(interaction, buildQuoteComponents(quote));
    return;
  }
  if (!canViewOrder(member, order, settings)) throw new Error('You cannot view this quote.');
  const quote = await Quote.findOne({ orderId: order._id }).sort({ version: -1 });
  if (!quote) throw new Error('No quote exists for this order.');
  await respondV2(interaction, buildQuoteComponents(quote), { ephemeral: true });
}

async function handleMilestone(interaction, client) {
  const { settings, member } = await context(interaction);
  const subcommand = interaction.options.getSubcommand();
  const order = await findOrder(interaction.guildId, interaction.options.getString('id', true));
  if (subcommand === 'list') {
    if (!canViewOrder(member, order, settings)) throw new Error('You cannot view these milestones.');
    await respondV2(interaction, buildMilestoneComponents(order), { ephemeral: true });
    return;
  }
  requireManager(member, settings);
  await deferEphemeral(interaction);
  if (subcommand === 'add') {
    const deadlineValue = interaction.options.getString('deadline');
    await addMilestone({ order, actorId: interaction.user.id, name: interaction.options.getString('name', true), amount: interaction.options.getNumber('amount', true), deadline: deadlineValue ? parseDeadline(deadlineValue) : null });
    await respondV2(interaction, buildMilestoneComponents(order));
    return;
  }
  const position = interaction.options.getInteger('number', true) - 1;
  const milestone = order.milestones[position];
  if (!milestone) throw new Error('Milestone not found.');
  if (subcommand === 'request') {
    const result = await createPaymentIntent({ client, order, actorId: interaction.user.id, amountDisplay: String(milestone.amount), expiresMinutes: interaction.options.getInteger('expires_minutes') || 60 });
    result.intent.milestoneId = milestone._id;
    milestone.paymentIntentId = result.intent._id;
    milestone.status = 'PAYMENT_REQUESTED';
    await Promise.all([result.intent.save(), order.save()]);
    await respondV2(interaction, buildNoticeComponents({ title: 'Milestone payment requested', description: `**${milestone.name}** • ${formatMoney(milestone.amount, milestone.currency)}`, tone: 'success' }));
    return;
  }
  milestone.status = 'APPROVED';
  milestone.approvedAt = new Date();
  await order.save();
  await respondV2(interaction, buildMilestoneComponents(order));
}

async function handleInvoice(interaction) {
  const { settings, member } = await context(interaction);
  const subcommand = interaction.options.getSubcommand();
  if (subcommand === 'create') {
    requireManager(member, settings);
    await deferEphemeral(interaction);
    const order = await findOrder(interaction.guildId, interaction.options.getString('id', true));
    const invoice = await createInvoice({ order, actorId: interaction.user.id });
    await respondV2(interaction, buildInvoiceComponents(invoice));
    return;
  }
  const invoice = await Invoice.findOne({ guildId: interaction.guildId, invoiceId: interaction.options.getString('invoice_id', true).toUpperCase() });
  if (!invoice) throw new Error('Invoice not found.');
  if (invoice.customerId !== interaction.user.id && !isManager(member, settings)) throw new Error('You cannot view this invoice.');
  await respondV2(interaction, buildInvoiceComponents(invoice), { ephemeral: true });
}

async function handleConversion(interaction) {
  const { settings, member } = await context(interaction);
  requireManager(member, settings);
  await deferEphemeral(interaction);
  const funnel = await getConversionFunnel(interaction.guildId, interaction.options.getInteger('days') || 30);
  await respondV2(interaction, buildConversionComponents(funnel));
}

async function handleCustomer(interaction) {
  const { settings, member } = await context(interaction);
  const subcommand = interaction.options.getSubcommand();
  const user = interaction.options.getUser('member') || interaction.user;
  if (subcommand === 'profile') {
    if (user.id !== interaction.user.id && !isManager(member, settings)) throw new Error('Manager access is required to view another customer.');
    await deferEphemeral(interaction);
    const profile = await syncCustomerProfile(interaction.guildId, user.id);
    await respondV2(interaction, buildCustomerProfileComponents(profile));
    return;
  }
  requireManager(member, settings);
  await deferEphemeral(interaction);
  if (subcommand === 'update') {
    const tags = (interaction.options.getString('tags') || '').split(',').map((tag) => tag.trim()).filter(Boolean).slice(0, 20);
    const profile = await CustomerProfile.findOneAndUpdate(
      { guildId: interaction.guildId, userId: user.id },
      { $set: { language: interaction.options.getString('language') || null, timezone: interaction.options.getString('timezone') || null, tags } },
      { new: true, upsert: true, runValidators: true }
    );
    await recordAudit({ guildId: interaction.guildId, actorId: interaction.user.id, action: 'CUSTOMER_PROFILE_UPDATED', after: { userId: user.id, language: profile.language, timezone: profile.timezone, tags } });
    await respondV2(interaction, buildNoticeComponents({ title: 'Customer profile updated', description: `${user} CRM preferences and tags were saved.`, tone: 'success' }));
    return;
  }
  if (subcommand === 'block') {
    const blocked = interaction.options.getBoolean('blocked', true);
    const profile = await CustomerProfile.findOneAndUpdate({ guildId: interaction.guildId, userId: user.id }, { $set: { blocked } }, { new: true, upsert: true });
    await recordAudit({ guildId: interaction.guildId, actorId: interaction.user.id, action: blocked ? 'CUSTOMER_BLOCKED' : 'CUSTOMER_UNBLOCKED', after: { userId: user.id, reason: interaction.options.getString('reason', true) } });
    await respondV2(interaction, buildNoticeComponents({ title: blocked ? 'Customer blocked' : 'Customer unblocked', description: `${user} ${blocked ? 'cannot' : 'can'} create new orders.`, tone: blocked ? 'warning' : 'success' }));
    return profile;
  }
  const content = interaction.options.getString('content', true);
  await CustomerProfile.findOneAndUpdate(
    { guildId: interaction.guildId, userId: user.id },
    { $push: { internalNotes: { authorId: interaction.user.id, content } } },
    { new: true, upsert: true, runValidators: true }
  );
  await recordAudit({ guildId: interaction.guildId, actorId: interaction.user.id, action: 'CUSTOMER_NOTE_ADDED', after: { userId: user.id } });
  await respondV2(interaction, buildNoticeComponents({ title: 'CRM note saved', description: `A private note was added for ${user}.`, tone: 'success' }));
}

async function handleLoyalty(interaction) {
  const { settings, member } = await context(interaction);
  requireManager(member, settings);
  await deferEphemeral(interaction);
  const user = interaction.options.getUser('member', true);
  const profile = await adjustLoyalty({ guildId: interaction.guildId, userId: user.id, points: interaction.options.getInteger('points', true), reason: interaction.options.getString('reason', true), actorId: interaction.user.id });
  await respondV2(interaction, buildNoticeComponents({ title: 'Loyalty balance updated', description: `${user} now has **${profile.loyaltyPoints} points** and tier **${profile.loyaltyTier}**.`, tone: 'success' }));
}

async function handleInventory(interaction, client) {
  const { settings, member } = await context(interaction);
  requireManager(member, settings);
  const subcommand = interaction.options.getSubcommand();
  if (subcommand === 'deliver') {
    await deferEphemeral(interaction);
    const order = await findOrder(interaction.guildId, interaction.options.getString('id', true));
    const delivery = await deliverLicenseKey({ client, order, actorId: interaction.user.id });
    await respondV2(interaction, buildNoticeComponents({ title: 'License delivered', description: `Encrypted inventory item delivered as version **v${delivery.version}**.`, tone: 'success' }));
    return;
  }
  const product = await findProduct(interaction.guildId, interaction.options.getString('product', true));
  await deferEphemeral(interaction);
  if (subcommand === 'setup') {
    const status = await configureInventory({ guildId: interaction.guildId, productId: product._id, actorId: interaction.user.id, mode: interaction.options.getString('mode', true), quantity: interaction.options.getInteger('quantity') || 0, lowStockThreshold: interaction.options.getInteger('low_stock') ?? 5 });
    await respondV2(interaction, buildInventoryComponents(product, { item: status, counts: {}, available: status.quantity }));
    return;
  }
  if (subcommand === 'add-key') {
    await addLicenseKey({ guildId: interaction.guildId, productId: product._id, actorId: interaction.user.id, value: interaction.options.getString('key', true) });
  }
  const status = await getInventoryStatus(interaction.guildId, product._id);
  await respondV2(interaction, buildInventoryComponents(product, status));
}

async function handleSubscription(interaction) {
  const { settings, member } = await context(interaction);
  requireManager(member, settings);
  const subcommand = interaction.options.getSubcommand();
  await deferEphemeral(interaction);
  if (subcommand === 'create') {
    const user = interaction.options.getUser('member', true);
    const result = await createSubscription({ guildId: interaction.guildId, actorId: interaction.user.id, customerId: user.id, name: interaction.options.getString('name', true), amount: interaction.options.getNumber('amount', true), currency: interaction.options.getString('currency', true), intervalDays: interaction.options.getInteger('interval_days', true), nextBillingAt: parseDeadline(interaction.options.getString('next_billing', true)), gracePeriodDays: interaction.options.getInteger('grace_days') ?? 3 });
    await respondV2(interaction, buildNoticeComponents({ title: 'Subscription created', description: `**${result.name}** for ${user} renews <t:${Math.floor(result.nextBillingAt.getTime() / 1000)}:R>.`, tone: 'success' }));
    return;
  }
  if (subcommand === 'list') {
    const user = interaction.options.getUser('member');
    const query = { guildId: interaction.guildId, ...(user ? { customerId: user.id } : {}) };
    const rows = await Subscription.find(query).sort({ nextBillingAt: 1 }).limit(25);
    await respondV2(interaction, [buildCard({ accentColor: COLORS.PRIMARY, title: 'Subscriptions', description: rows.length ? rows.map((row) => `• **${row.name}** • <@${row.customerId}> • ${row.amount} ${row.currency} • ${row.status} • <t:${Math.floor(row.nextBillingAt.getTime() / 1000)}:R>`).join('\n') : 'No subscriptions found.' })]);
    return;
  }
  const subscription = await Subscription.findOne({ _id: interaction.options.getString('subscription_id', true), guildId: interaction.guildId });
  if (!subscription) throw new Error('Subscription not found.');
  if (subcommand === 'status') await updateSubscriptionStatus({ subscription, actorId: interaction.user.id, status: interaction.options.getString('status', true) });
  else await advanceSubscription({ subscription, actorId: interaction.user.id });
  await respondV2(interaction, buildNoticeComponents({ title: 'Subscription updated', description: `**${subscription.name}** is now **${subscription.status}**.`, tone: 'success' }));
}

async function handleCampaign(interaction) {
  const { settings, member } = await context(interaction);
  const subcommand = interaction.options.getSubcommand();
  if (subcommand === 'apply') {
    const code = interaction.options.getString('code', true).toUpperCase();
    const [coupon, campaign, affiliate] = await Promise.all([
      Coupon.findOne({ guildId: interaction.guildId, code, active: true }),
      Campaign.findOne({ guildId: interaction.guildId, code, active: true }),
      Affiliate.findOne({ guildId: interaction.guildId, code, active: true })
    ]);
    if (!coupon && !campaign && !affiliate) throw new Error('This promotion or referral code is invalid.');
    const now = new Date();
    if (campaign && (campaign.startsAt > now || (campaign.endsAt && campaign.endsAt <= now))) throw new Error('This campaign is outside its validity period.');
    if (coupon && (coupon.startsAt > now || (coupon.expiresAt && coupon.expiresAt <= now))) throw new Error('This coupon is outside its validity period.');
    if (affiliate?.userId === interaction.user.id) throw new Error('You cannot apply your own affiliate code.');
    await CustomerProfile.findOneAndUpdate(
      { guildId: interaction.guildId, userId: interaction.user.id },
      { $set: { pendingAttribution: { couponCode: coupon?.code || campaign?.couponCode || null, campaignCode: campaign?.code || null, affiliateCode: affiliate?.code || null, expiresAt: new Date(Date.now() + 24 * 3_600_000) } } },
      { new: true, upsert: true, runValidators: true }
    );
    await respondV2(interaction, buildNoticeComponents({ title: 'Code applied', description: `\`${code}\` will be attached to your next order for the next 24 hours.`, tone: 'success' }), { ephemeral: true });
    return;
  }
  requireManager(member, settings);
  await deferEphemeral(interaction);
  if (subcommand === 'create') {
    const ends = interaction.options.getString('ends_at');
    const campaign = await createCampaign({ guildId: interaction.guildId, actorId: interaction.user.id, input: { code: interaction.options.getString('code', true), name: interaction.options.getString('name', true), couponCode: interaction.options.getString('coupon'), endsAt: ends ? parseDeadline(ends) : null } });
    await respondV2(interaction, buildNoticeComponents({ title: 'Campaign created', description: `Campaign **${campaign.name}** uses code \`${campaign.code}\`.`, tone: 'success' }));
    return;
  }
  if (subcommand === 'attribute') {
    const order = await findOrder(interaction.guildId, interaction.options.getString('id', true));
    await attributeOrder({ order, actorId: interaction.user.id, campaignCode: interaction.options.getString('campaign'), affiliateCode: interaction.options.getString('affiliate') });
    await respondV2(interaction, buildNoticeComponents({ title: 'Attribution saved', description: `Marketing attribution was saved for **${order.orderId}**.`, tone: 'success' }));
    return;
  }
  if (subcommand === 'stats') {
    const code = interaction.options.getString('code', true).toUpperCase();
    const rows = await ConversionEvent.aggregate([
      { $match: { guildId: interaction.guildId, campaignCode: code } },
      { $group: { _id: '$type', events: { $sum: 1 }, value: { $sum: '$value' } } },
      { $sort: { events: -1 } }
    ]);
    await respondV2(interaction, [buildCard({ accentColor: COLORS.PURPLE, title: `Campaign performance • ${code}`, description: rows.length ? rows.map((row) => `• **${row._id.replaceAll('_', ' ')}** • ${row.events} events • ${row.value.toFixed(2)} value`).join('\n') : 'No attributed conversion events found.' })]);
    return;
  }
  const campaigns = await Campaign.find({ guildId: interaction.guildId }).sort({ createdAt: -1 }).limit(25);
  await respondV2(interaction, [buildCard({ accentColor: COLORS.PURPLE, title: 'Campaigns', description: campaigns.length ? campaigns.map((row) => `• **${row.name}** • \`${row.code}\` • ${row.active ? 'Active' : 'Inactive'}${row.couponCode ? ` • coupon ${row.couponCode}` : ''}`).join('\n') : 'No campaigns found.' })]);
}

async function handleAffiliate(interaction) {
  const { settings, member } = await context(interaction);
  requireManager(member, settings);
  const subcommand = interaction.options.getSubcommand();
  const user = interaction.options.getUser('member', true);
  await deferEphemeral(interaction);
  if (subcommand === 'register') {
    const affiliate = await registerAffiliate({ guildId: interaction.guildId, actorId: interaction.user.id, userId: user.id, code: interaction.options.getString('code', true), commissionBps: interaction.options.getInteger('commission_bps') ?? 500 });
    await respondV2(interaction, buildNoticeComponents({ title: 'Affiliate registered', description: `${user} uses code \`${affiliate.code}\`.`, tone: 'success', details: [`**Commission** ${(affiliate.commissionBps / 100).toFixed(2)}%`] }));
    return;
  }
  const affiliate = await Affiliate.findOne({ guildId: interaction.guildId, userId: user.id });
  if (!affiliate) throw new Error('Affiliate not found.');
  await respondV2(interaction, [buildCard({ accentColor: COLORS.PRIMARY, title: `Affiliate • ${affiliate.code}`, description: `${user}\n**Attributed orders** ${affiliate.stats.attributedOrders}\n**Confirmed revenue** ${affiliate.stats.confirmedRevenue.toFixed(2)}\n**Commission due** ${affiliate.stats.commissionDue.toFixed(2)}\n**Commission paid** ${affiliate.stats.commissionPaid.toFixed(2)}` })]);
}

async function handleRevision(interaction, client) {
  const { settings, member } = await context(interaction);
  const subcommand = interaction.options.getSubcommand();
  const order = await findOrder(interaction.guildId, interaction.options.getString('id', true));
  if (!canViewOrder(member, order, settings)) throw new Error('You cannot access revisions for this order.');
  if (subcommand === 'list') {
    const lines = order.revisions.length
      ? order.revisions.map((revision) => `**Revision #${revision.number}** • ${revision.status}\nRequested by <@${revision.requestedBy}> • ${revision.reason}${revision.newDeadline ? ` • <t:${Math.floor(revision.newDeadline.getTime() / 1000)}:R>` : ''}\n> ${revision.requestedChanges}`).join('\n\n')
      : 'No revisions recorded.';
    await respondV2(interaction, [buildCard({ accentColor: COLORS.PURPLE, title: `Revisions • ${order.orderId}`, description: lines, footer: `${order.revisions.length} structured revision request(s)` })], { ephemeral: true });
    return;
  }
  await deferEphemeral(interaction);
  const deadlineValue = interaction.options.getString('new_deadline');
  if (subcommand === 'request') {
    const revision = {
      number: order.revisions.length + 1,
      requestedBy: interaction.user.id,
      reason: interaction.options.getString('reason', true),
      requestedChanges: interaction.options.getString('changes', true),
      newDeadline: deadlineValue ? parseDeadline(deadlineValue) : null
    };
    order.revisions.push(revision);
    order.status = 'REVISION_REQUESTED';
    order.statusHistory.push({ to: order.status, actorId: interaction.user.id, reason: `Revision #${revision.number} requested` });
    await order.save();
    await recordAudit({ guildId: order.guildId, order, actorId: interaction.user.id, action: 'REVISION_REQUESTED', after: revision });
    const { updateOrderMessage } = require('../services/orderService');
    await updateOrderMessage(client, order);
    await respondV2(interaction, buildNoticeComponents({ title: 'Revision requested', description: `Revision **#${revision.number}** was added to **${order.orderId}**.`, tone: 'warning' }));
    return;
  }
  if (!canManageOrder(member, order, settings)) throw new Error('Assigned staff or manager access is required.');
  const revision = order.revisions.find((entry) => entry.number === interaction.options.getInteger('number', true));
  if (!revision) throw new Error('Revision not found.');
  revision.status = interaction.options.getString('status', true);
  if (deadlineValue) revision.newDeadline = parseDeadline(deadlineValue);
  if (['ACCEPTED', 'REJECTED'].includes(revision.status)) revision.completedAt = new Date();
  await order.save();
  await recordAudit({ guildId: order.guildId, order, actorId: interaction.user.id, action: 'REVISION_STATUS_CHANGED', after: { number: revision.number, status: revision.status } });
  await respondV2(interaction, buildNoticeComponents({ title: 'Revision updated', description: `Revision **#${revision.number}** is now **${revision.status}**.`, tone: 'success' }));
}

async function handleWorkflow(interaction, client) {
  const { settings, member } = await context(interaction);
  requireManager(member, settings);
  const subcommand = interaction.options.getSubcommand();
  if (subcommand === 'list') {
    const core = Object.entries(STATUS_LABELS).map(([key, label]) => `• \`${key}\` — ${label}`).join('\n');
    const custom = settings.customStatuses.length
      ? settings.customStatuses.map((status) => `• \`${status.key}\` — ${status.label} • notify ${status.notifyCustomer ? 'yes' : 'no'}`).join('\n')
      : 'No custom statuses.';
    await respondV2(interaction, [buildCard({ accentColor: COLORS.PRIMARY, title: 'Order workflow statuses', description: `### Core statuses\n${core}`, sections: [`### Custom statuses\n${custom}`] })], { ephemeral: true });
    return;
  }
  const key = interaction.options.getString('key', true).trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
  if (!key || key.length > 32) throw new Error('The normalized status key is invalid.');
  if (Object.values(ORDER_STATUS).includes(key)) throw new Error('Core statuses cannot be changed through the custom workflow editor.');
  await deferEphemeral(interaction);
  if (subcommand === 'add') {
    const existing = settings.customStatuses.find((status) => status.key === key);
    const value = { key, label: interaction.options.getString('label', true), notifyCustomer: interaction.options.getBoolean('notify_customer') ?? true };
    if (existing) Object.assign(existing, value);
    else settings.customStatuses.push(value);
    await settings.save();
    await recordAudit({ guildId: interaction.guildId, actorId: interaction.user.id, action: 'CUSTOM_STATUS_UPSERTED', after: value });
    await respondV2(interaction, buildNoticeComponents({ title: 'Custom status saved', description: `\`${key}\` displays as **${value.label}**.`, tone: 'success' }));
    return;
  }
  if (subcommand === 'remove') {
    const active = await Order.exists({ guildId: interaction.guildId, status: key, deletedAt: null });
    if (active) throw new Error('This custom status is still used by at least one order.');
    const beforeLength = settings.customStatuses.length;
    settings.customStatuses = settings.customStatuses.filter((status) => status.key !== key);
    if (settings.customStatuses.length === beforeLength) throw new Error('Custom status not found.');
    await settings.save();
    await recordAudit({ guildId: interaction.guildId, actorId: interaction.user.id, action: 'CUSTOM_STATUS_REMOVED', before: { key } });
    await respondV2(interaction, buildNoticeComponents({ title: 'Custom status removed', description: `\`${key}\` was removed.`, tone: 'success' }));
    return;
  }
  const customStatus = settings.customStatuses.find((status) => status.key === key);
  if (!customStatus) throw new Error('Custom status not found.');
  const order = await findOrder(interaction.guildId, interaction.options.getString('id', true));
  const before = order.status;
  order.status = key;
  order.statusLabelOverride = customStatus.label;
  order.statusHistory.push({ from: before, to: key, actorId: interaction.user.id, reason: interaction.options.getString('reason') || `Custom status: ${customStatus.label}` });
  await order.save();
  const { postHistory, updateOrderMessage } = require('../services/orderService');
  await Promise.all([
    updateOrderMessage(client, order),
    postHistory(client, order, `🔄 Custom status: **${customStatus.label}** by <@${interaction.user.id}>`),
    recordAudit({ guildId: order.guildId, order, actorId: interaction.user.id, action: 'CUSTOM_STATUS_APPLIED', before, after: key })
  ]);
  const channel = await client.channels.fetch(order.channelId).catch(() => null);
  if (customStatus.notifyCustomer && channel?.isTextBased()) {
    await channel.send(v2Payload(buildNoticeComponents({ title: 'Order status updated', description: `<@${order.customerId}>\n**${order.orderId}** is now **${customStatus.label}**.`, tone: 'info' }), { allowedMentions: { users: [order.customerId] } }));
  }
  await respondV2(interaction, buildNoticeComponents({ title: 'Custom status applied', description: `**${order.orderId}** is now **${customStatus.label}**.`, tone: 'success' }));
}

async function handleCommerceCommand(interaction, client) {
  switch (interaction.commandName) {
    case 'commerce': return handleCommerce(interaction);
    case 'currency': return handleCurrency(interaction, client);
    case 'coupon': return handleCoupon(interaction);
    case 'quote': return handleQuote(interaction, client);
    case 'milestone': return handleMilestone(interaction, client);
    case 'invoice': return handleInvoice(interaction);
    case 'conversion': return handleConversion(interaction);
    case 'customer': return handleCustomer(interaction);
    case 'loyalty': return handleLoyalty(interaction);
    case 'inventory': return handleInventory(interaction, client);
    case 'subscription': return handleSubscription(interaction);
    case 'campaign': return handleCampaign(interaction);
    case 'affiliate': return handleAffiliate(interaction);
    case 'revision': return handleRevision(interaction, client);
    case 'workflow': return handleWorkflow(interaction, client);
    default: throw new Error('Unknown commerce command.');
  }
}

module.exports = { handleCommerceCommand };
