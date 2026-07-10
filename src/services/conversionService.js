const ConversionEvent = require('../models/ConversionEvent');

const FUNNEL = [
  'PANEL_VIEWED',
  'PRODUCT_SELECTED',
  'MODAL_OPENED',
  'MODAL_SUBMITTED',
  'ORDER_CREATED',
  'QUOTE_ACCEPTED',
  'PAYMENT_CONFIRMED',
  'DELIVERY_ACCEPTED',
  'ORDER_COMPLETED',
  'REVIEW_SUBMITTED'
];

async function recordConversionEvent(input) {
  if (!input.guildId || !input.type) return null;
  return ConversionEvent.create({
    guildId: input.guildId,
    userId: input.userId || null,
    orderId: input.orderId || null,
    productId: input.productId || null,
    campaignCode: input.campaignCode || null,
    affiliateCode: input.affiliateCode || null,
    type: input.type,
    value: input.value || 0,
    currency: input.currency || null,
    metadata: input.metadata || {}
  });
}

async function getConversionFunnel(guildId, days = 30) {
  const from = new Date(Date.now() - Math.max(1, Math.min(3650, days)) * 86_400_000);
  const rows = await ConversionEvent.aggregate([
    { $match: { guildId, createdAt: { $gte: from } } },
    { $group: { _id: '$type', events: { $sum: 1 }, users: { $addToSet: '$userId' }, value: { $sum: '$value' } } }
  ]);
  const map = new Map(rows.map((row) => [row._id, {
    events: row.events,
    users: row.users.filter(Boolean).length,
    value: row.value
  }]));
  let previous = null;
  const stages = FUNNEL.map((type) => {
    const current = map.get(type) || { events: 0, users: 0, value: 0 };
    const conversionRate = previous && previous.events > 0
      ? Math.min(100, (current.events / previous.events) * 100)
      : null;
    previous = current;
    return { type, ...current, conversionRate };
  });
  const orderCount = map.get('ORDER_CREATED')?.events || 0;
  const paidCount = map.get('PAYMENT_CONFIRMED')?.events || 0;
  return {
    days,
    stages,
    orderToPaymentRate: orderCount ? (paidCount / orderCount) * 100 : 0,
    totalConfirmedValue: map.get('PAYMENT_CONFIRMED')?.value || 0
  };
}

module.exports = { FUNNEL, getConversionFunnel, recordConversionEvent };
