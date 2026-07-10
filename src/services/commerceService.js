const CommerceSettings = require('../models/CommerceSettings');
const CurrencyRate = require('../models/CurrencyRate');
const Coupon = require('../models/Coupon');
const Quote = require('../models/Quote');
const Invoice = require('../models/Invoice');
const { ORDER_STATUS } = require('../config/constants');
const { recordAudit } = require('./auditService');
const { recordConversionEvent } = require('./conversionService');

function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

async function getCommerceSettings(guildId) {
  return CommerceSettings.findOneAndUpdate(
    { guildId },
    { $setOnInsert: { guildId } },
    { new: true, upsert: true, runValidators: true }
  );
}

async function configureCommerce({ guildId, actorId, baseCurrency, defaultTaxBps, pointsPerCurrencyUnit }) {
  const settings = await CommerceSettings.findOneAndUpdate(
    { guildId },
    { $set: { baseCurrency, defaultTaxBps, pointsPerCurrencyUnit } },
    { new: true, upsert: true, runValidators: true }
  );
  await recordAudit({ guildId, actorId, action: 'COMMERCE_CONFIGURED', after: settings.toObject() });
  return settings;
}

async function setCurrencyRate({ guildId, actorId, fromCurrency, toCurrency, rate, feeBps = 0, expiresAt = null }) {
  if (fromCurrency.toUpperCase() === toCurrency.toUpperCase()) throw new Error('Source and target currencies must be different.');
  const result = await CurrencyRate.findOneAndUpdate(
    { guildId, fromCurrency: fromCurrency.toUpperCase(), toCurrency: toCurrency.toUpperCase() },
    { $set: { rate, feeBps, expiresAt, source: 'MANUAL', updatedBy: actorId } },
    { new: true, upsert: true, runValidators: true }
  );
  await recordAudit({ guildId, actorId, action: 'CURRENCY_RATE_SET', after: result.toObject() });
  return result;
}

async function convertCurrency({ guildId, amount, fromCurrency, toCurrency, at = new Date() }) {
  const from = fromCurrency.toUpperCase();
  const to = toCurrency.toUpperCase();
  if (from === to) return { amount: roundMoney(amount), converted: roundMoney(amount), rate: 1, feeBps: 0, from, to };
  let rate = await CurrencyRate.findOne({ guildId, fromCurrency: from, toCurrency: to });
  let effectiveRate;
  let feeBps;
  if (rate && (!rate.expiresAt || rate.expiresAt > at)) {
    effectiveRate = rate.rate;
    feeBps = rate.feeBps;
  } else {
    rate = await CurrencyRate.findOne({ guildId, fromCurrency: to, toCurrency: from });
    if (!rate || (rate.expiresAt && rate.expiresAt <= at)) throw new Error(`No active conversion rate exists for ${from} to ${to}.`);
    effectiveRate = 1 / rate.rate;
    feeBps = rate.feeBps;
  }
  const convertedBeforeFee = Number(amount) * effectiveRate;
  const fee = convertedBeforeFee * (feeBps / 10_000);
  return {
    amount: roundMoney(amount),
    converted: roundMoney(convertedBeforeFee + fee),
    rate: effectiveRate,
    feeBps,
    fee: roundMoney(fee),
    from,
    to,
    lockedAt: at
  };
}

async function createCoupon({ guildId, actorId, input }) {
  if (input.type === 'PERCENT' && input.value > 100) throw new Error('Percentage coupons cannot exceed 100%.');
  if (input.type === 'FIXED' && !input.currency) throw new Error('A currency is required for fixed-amount coupons.');
  const coupon = await Coupon.create({ guildId, createdBy: actorId, ...input, code: input.code.toUpperCase() });
  await recordAudit({ guildId, actorId, action: 'COUPON_CREATED', after: coupon.toObject() });
  return coupon;
}

function validateCoupon(coupon, { customerId, subtotal, productId, currency, now = new Date() }) {
  if (!coupon || !coupon.active) throw new Error('Coupon not found or inactive.');
  if (coupon.startsAt > now || (coupon.expiresAt && coupon.expiresAt <= now)) throw new Error('This coupon is outside its validity period.');
  if (coupon.maximumUses && coupon.uses >= coupon.maximumUses) throw new Error('This coupon has reached its usage limit.');
  if ((coupon.customerUses?.get(customerId) || 0) >= coupon.perCustomerLimit) throw new Error('You have reached the usage limit for this coupon.');
  if (subtotal < coupon.minimumSubtotal) throw new Error(`This coupon requires a minimum subtotal of ${coupon.minimumSubtotal}.`);
  if (coupon.productIds.length && !coupon.productIds.some((id) => String(id) === String(productId))) throw new Error('This coupon does not apply to this product.');
  if (coupon.type === 'FIXED' && coupon.currency && coupon.currency !== currency) throw new Error('This fixed coupon uses a different currency.');
}

function calculateTotals({ subtotal, coupon = null, taxBps = 0 }) {
  const safeSubtotal = roundMoney(Math.max(0, subtotal));
  let discount = 0;
  if (coupon?.type === 'PERCENT') discount = safeSubtotal * (coupon.value / 100);
  if (coupon?.type === 'FIXED') discount = coupon.value;
  discount = roundMoney(Math.min(safeSubtotal, Math.max(0, discount)));
  const taxable = safeSubtotal - discount;
  const tax = roundMoney(taxable * (taxBps / 10_000));
  return { subtotal: safeSubtotal, discount, tax, total: roundMoney(taxable + tax), taxBps };
}

async function nextSequence(guildId, field) {
  const settings = await CommerceSettings.findOneAndUpdate(
    { guildId },
    { $inc: { [field]: 1 }, $setOnInsert: { guildId } },
    { new: true, upsert: true }
  );
  return settings[field];
}

async function createQuote({ order, actorId, amount, currency, couponCode = null, taxBps = null, validHours = 72, terms = '', revisionLimit = 0 }) {
  const settings = await getCommerceSettings(order.guildId);
  let coupon = null;
  const effectiveCouponCode = couponCode || order.commerce?.couponCode;
  if (effectiveCouponCode) {
    coupon = await Coupon.findOne({ guildId: order.guildId, code: effectiveCouponCode.toUpperCase() });
    validateCoupon(coupon, {
      customerId: order.customerId,
      subtotal: amount,
      productId: order.productId,
      currency: currency.toUpperCase()
    });
  }
  const totals = calculateTotals({ subtotal: amount, coupon, taxBps: taxBps ?? settings.defaultTaxBps });
  const sequence = await nextSequence(order.guildId, 'quoteSequence');
  const previousCount = await Quote.countDocuments({ orderId: order._id });
  await Quote.updateMany({ orderId: order._id, status: 'SENT' }, { $set: { status: 'REPLACED' } });
  const quote = await Quote.create({
    guildId: order.guildId,
    quoteId: `Q-${String(sequence).padStart(5, '0')}`,
    orderId: order._id,
    publicOrderId: order.orderId,
    customerId: order.customerId,
    version: previousCount + 1,
    currency: currency.toUpperCase(),
    lines: [{ label: order.productSnapshot.name, quantity: 1, unitPrice: amount }],
    ...totals,
    couponCode: coupon?.code || null,
    terms,
    revisionLimit,
    validUntil: new Date(Date.now() + Math.max(1, Math.min(720, validHours)) * 3_600_000),
    createdBy: actorId
  });
  order.commerce.quoteId = quote._id;
  order.status = ORDER_STATUS.QUOTE_PENDING;
  order.statusHistory.push({ to: order.status, actorId, reason: `Quote ${quote.quoteId} sent` });
  await order.save();
  await Promise.all([
    recordAudit({ guildId: order.guildId, order, actorId, action: 'QUOTE_CREATED', after: quote.toObject() }),
    recordConversionEvent({ guildId: order.guildId, userId: order.customerId, orderId: order._id, productId: order.productId, type: 'QUOTE_SENT', value: quote.total, currency: quote.currency })
  ]);
  return quote;
}

async function respondToQuote({ quote, order, actorId, accepted }) {
  if (quote.status !== 'SENT') throw new Error('This quote can no longer be answered.');
  if (quote.validUntil <= new Date()) {
    quote.status = 'EXPIRED';
    await quote.save();
    throw new Error('This quote has expired.');
  }
  const respondedAt = new Date();
  const targetStatus = accepted ? 'ACCEPTED' : 'REJECTED';
  const claim = await Quote.updateOne(
    { _id: quote._id, status: 'SENT', validUntil: { $gt: respondedAt } },
    { $set: { status: targetStatus, respondedBy: actorId, respondedAt } }
  );
  if (!claim.modifiedCount) throw new Error('This quote was already answered or expired.');
  quote.status = targetStatus;
  quote.respondedBy = actorId;
  quote.respondedAt = respondedAt;
  if (accepted) {
    order.price.amount = quote.total;
    order.price.currency = quote.currency;
    order.commerce.quoteId = quote._id;
    order.commerce.couponCode = quote.couponCode;
    order.commerce.subtotal = quote.subtotal;
    order.commerce.discount = quote.discount;
    order.commerce.tax = quote.tax;
    order.commerce.taxBps = quote.taxBps;
    order.status = ORDER_STATUS.WAITING_FOR_PAYMENT;
    order.statusHistory.push({ to: order.status, actorId, reason: `Quote ${quote.quoteId} accepted` });
    await order.save();
    if (quote.couponCode) {
      const coupon = await Coupon.findOne({ guildId: quote.guildId, code: quote.couponCode });
      if (coupon) {
        coupon.uses += 1;
        coupon.customerUses.set(order.customerId, (coupon.customerUses.get(order.customerId) || 0) + 1);
        await coupon.save();
      }
    }
    await recordConversionEvent({ guildId: order.guildId, userId: order.customerId, orderId: order._id, productId: order.productId, type: 'QUOTE_ACCEPTED', value: quote.total, currency: quote.currency });
  }
  await recordAudit({ guildId: order.guildId, order, actorId, action: accepted ? 'QUOTE_ACCEPTED' : 'QUOTE_REJECTED', after: { quoteId: quote.quoteId } });
  return quote;
}

async function addMilestone({ order, actorId, name, amount, percentage = null, deadline = null }) {
  const allocated = order.milestones.filter((item) => item.status !== 'CANCELLED').reduce((sum, item) => sum + item.amount, 0);
  if (roundMoney(allocated + amount) > roundMoney(order.price.amount)) throw new Error('Milestone amounts cannot exceed the order total.');
  order.milestones.push({ name, amount: roundMoney(amount), percentage, currency: order.price.currency, deadline, createdBy: actorId });
  await order.save();
  await recordAudit({ guildId: order.guildId, order, actorId, action: 'MILESTONE_ADDED', after: order.milestones.at(-1).toObject() });
  return order.milestones.at(-1);
}

async function createInvoice({ order, actorId }) {
  const sequence = await nextSequence(order.guildId, 'invoiceSequence');
  const subtotal = order.commerce?.subtotal || order.price.amount;
  const invoice = await Invoice.create({
    guildId: order.guildId,
    invoiceId: `INV-${String(sequence).padStart(6, '0')}`,
    orderId: order._id,
    publicOrderId: order.orderId,
    customerId: order.customerId,
    status: order.payment.status === 'PAYMENT_CONFIRMED' ? 'PAID' : 'ISSUED',
    currency: order.price.currency,
    subtotal,
    discount: order.commerce?.discount || 0,
    tax: order.commerce?.tax || 0,
    total: order.price.amount,
    paymentReference: order.payment.transactionReference,
    issuedBy: actorId
  });
  await recordAudit({ guildId: order.guildId, order, actorId, action: 'INVOICE_ISSUED', after: invoice.toObject() });
  return invoice;
}

module.exports = {
  addMilestone,
  calculateTotals,
  configureCommerce,
  convertCurrency,
  createCoupon,
  createInvoice,
  createQuote,
  getCommerceSettings,
  respondToQuote,
  roundMoney,
  setCurrencyRate,
  validateCoupon
};
