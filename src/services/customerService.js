const Order = require('../models/Order');
const Review = require('../models/Review');
const CustomerProfile = require('../models/CustomerProfile');
const CommerceSettings = require('../models/CommerceSettings');
const { ORDER_STATUS, PAYMENT_STATUS } = require('../config/constants');
const { recordAudit } = require('./auditService');

function calculateTrustGraph({ totalOrders, completedOrders, cancelledOrders, disputedOrders, confirmedSpend, averageRatingGiven }) {
  const factors = [];
  let score = 50;
  const add = (code, label, points, evidence) => {
    score += points;
    factors.push({ code, label, points, evidence });
  };
  if (completedOrders) add('COMPLETED', 'Completed order history', Math.min(20, completedOrders * 3), `${completedOrders} completed orders.`);
  if (confirmedSpend > 0) add('SPEND', 'Confirmed purchase history', Math.min(15, Math.log10(confirmedSpend + 1) * 5), `${confirmedSpend.toFixed(2)} confirmed spend.`);
  if (averageRatingGiven >= 4) add('REVIEWS', 'Consistent review activity', 5, `${averageRatingGiven.toFixed(2)}/5 average rating given.`);
  if (cancelledOrders) add('CANCELLATIONS', 'Cancelled orders', -Math.min(20, cancelledOrders * 5), `${cancelledOrders} cancelled orders.`);
  if (disputedOrders) add('DISPUTES', 'Disputed orders', -Math.min(30, disputedOrders * 12), `${disputedOrders} disputed orders.`);
  score = Math.max(0, Math.min(100, Math.round(score)));
  const confidence = Math.min(100, totalOrders * 15 + (confirmedSpend > 0 ? 10 : 0));
  const level = totalOrders === 0 ? 'NEW' : score >= 90 && confidence >= 60 ? 'VIP' : score >= 70 ? 'TRUSTED' : score < 40 ? 'WATCH' : 'NEW';
  return { score, confidence, level, factors };
}

async function syncCustomerProfile(guildId, userId) {
  const [summary = {}, reviews = {}] = await Promise.all([
    Order.aggregate([
      { $match: { guildId, customerId: userId, deletedAt: null } },
      { $group: {
        _id: null,
        totalOrders: { $sum: 1 },
        completedOrders: { $sum: { $cond: [{ $eq: ['$status', ORDER_STATUS.COMPLETED] }, 1, 0] } },
        cancelledOrders: { $sum: { $cond: [{ $eq: ['$status', ORDER_STATUS.CANCELLED] }, 1, 0] } },
        disputedOrders: { $sum: { $cond: [{ $eq: ['$status', ORDER_STATUS.DISPUTED] }, 1, 0] } },
        confirmedSpend: {
          $sum: {
            $cond: [
              { $in: ['$payment.status', [PAYMENT_STATUS.PAYMENT_CONFIRMED, PAYMENT_STATUS.PARTIALLY_REFUNDED]] },
              { $subtract: ['$price.amount', { $ifNull: ['$payment.refundedAmount', 0] }] },
              0
            ]
          }
        },
        lastOrderAt: { $max: '$createdAt' }
      } }
    ]).then((rows) => rows[0]),
    Review.aggregate([
      { $match: { guildId, customerId: userId, deletedAt: null } },
      { $group: { _id: null, averageRatingGiven: { $avg: '$rating' } } }
    ]).then((rows) => rows[0])
  ]);
  const stats = {
    totalOrders: summary.totalOrders || 0,
    completedOrders: summary.completedOrders || 0,
    cancelledOrders: summary.cancelledOrders || 0,
    disputedOrders: summary.disputedOrders || 0,
    confirmedSpend: summary.confirmedSpend || 0,
    averageRatingGiven: reviews.averageRatingGiven || 0,
    lastOrderAt: summary.lastOrderAt || null
  };
  const trustGraph = { ...calculateTrustGraph(stats), calculatedAt: new Date() };
  return CustomerProfile.findOneAndUpdate(
    { guildId, userId },
    { $set: { stats, trustGraph }, $setOnInsert: { loyaltyPoints: 0, loyaltyTier: 'Bronze' } },
    { new: true, upsert: true, runValidators: true }
  );
}

async function adjustLoyalty({ guildId, userId, points, reason, actorId, orderId = null }) {
  const settings = await CommerceSettings.findOne({ guildId });
  const profile = await CustomerProfile.findOneAndUpdate(
    { guildId, userId },
    {
      $inc: { loyaltyPoints: points },
      $push: { loyaltyLedger: { type: 'ADJUST', points, reason, actorId, orderId } }
    },
    { new: true, upsert: true, runValidators: true }
  );
  if (profile.loyaltyPoints < 0) {
    profile.loyaltyPoints = 0;
  }
  const tiers = [...(settings?.loyaltyTiers || [])].sort((a, b) => a.minimumPoints - b.minimumPoints);
  profile.loyaltyTier = tiers.filter((tier) => profile.loyaltyPoints >= tier.minimumPoints).at(-1)?.name || 'Bronze';
  await profile.save();
  await recordAudit({ guildId, actorId, action: 'LOYALTY_ADJUSTED', after: { userId, points, reason, balance: profile.loyaltyPoints } });
  return profile;
}

async function awardOrderLoyalty(order, actorId) {
  if (order.loyaltyAwardedAt || order.payment.status !== PAYMENT_STATUS.PAYMENT_CONFIRMED) return null;
  const settings = await CommerceSettings.findOne({ guildId: order.guildId });
  const points = Math.max(0, Math.floor(order.price.amount * (settings?.pointsPerCurrencyUnit ?? 1)));
  if (!points) return null;
  const awardedAt = new Date();
  const claim = await Order.updateOne({ _id: order._id, loyaltyAwardedAt: null }, { $set: { loyaltyAwardedAt: awardedAt } });
  if (!claim.modifiedCount) return null;
  order.loyaltyAwardedAt = awardedAt;
  try {
    return await adjustLoyalty({ guildId: order.guildId, userId: order.customerId, points, reason: `Confirmed order ${order.orderId}`, actorId, orderId: order._id });
  } catch (error) {
    await Order.updateOne({ _id: order._id, loyaltyAwardedAt: awardedAt }, { $set: { loyaltyAwardedAt: null } });
    order.loyaltyAwardedAt = null;
    throw error;
  }
}

module.exports = { adjustLoyalty, awardOrderLoyalty, calculateTrustGraph, syncCustomerProfile };
