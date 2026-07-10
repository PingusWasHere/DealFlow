const Subscription = require('../models/Subscription');
const { recordAudit } = require('./auditService');

async function createSubscription({ guildId, actorId, customerId, name, amount, currency, intervalDays, nextBillingAt, gracePeriodDays = 3, productId = null }) {
  const subscription = await Subscription.create({
    guildId,
    customerId,
    name,
    amount,
    currency,
    intervalDays,
    nextBillingAt,
    gracePeriodDays,
    productId,
    createdBy: actorId
  });
  await recordAudit({ guildId, actorId, action: 'SUBSCRIPTION_CREATED', after: subscription.toObject() });
  return subscription;
}

async function updateSubscriptionStatus({ subscription, actorId, status }) {
  const before = subscription.status;
  subscription.status = status;
  await subscription.save();
  await recordAudit({ guildId: subscription.guildId, actorId, action: 'SUBSCRIPTION_STATUS_CHANGED', before, after: status });
  return subscription;
}

async function advanceSubscription({ subscription, actorId }) {
  subscription.nextBillingAt = new Date(subscription.nextBillingAt.getTime() + subscription.intervalDays * 86_400_000);
  subscription.status = 'ACTIVE';
  subscription.reminderSentAt = null;
  await subscription.save();
  await recordAudit({ guildId: subscription.guildId, actorId, action: 'SUBSCRIPTION_RENEWED', after: { nextBillingAt: subscription.nextBillingAt } });
  return subscription;
}

module.exports = { advanceSubscription, createSubscription, updateSubscriptionStatus };
