const Order = require('../models/Order');
const Review = require('../models/Review');
const { ORDER_STATUS, PAYMENT_STATUS } = require('../config/constants');

async function getOverview(guildId, from = null) {
  const match = { guildId, deletedAt: null };
  if (from) match.createdAt = { $gte: from };

  const [summary = {}, reviews = {}] = await Promise.all([
    Order.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          active: {
            $sum: { $cond: [{ $in: ['$status', [ORDER_STATUS.COMPLETED, ORDER_STATUS.CANCELLED]] }, 0, 1] }
          },
          completed: { $sum: { $cond: [{ $eq: ['$status', ORDER_STATUS.COMPLETED] }, 1, 0] } },
          cancelled: { $sum: { $cond: [{ $eq: ['$status', ORDER_STATUS.CANCELLED] }, 1, 0] } },
          disputes: { $sum: { $cond: [{ $eq: ['$status', ORDER_STATUS.DISPUTED] }, 1, 0] } },
          atRisk: {
            $sum: { $cond: [{ $in: ['$flowPulse.level', ['AT_RISK', 'CRITICAL']] }, 1, 0] }
          },
          critical: {
            $sum: { $cond: [{ $eq: ['$flowPulse.level', 'CRITICAL'] }, 1, 0] }
          },
          averageRisk: { $avg: { $ifNull: ['$flowPulse.score', 0] } },
          overdue: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $ne: ['$deadline', null] },
                    { $lt: ['$deadline', new Date()] },
                    { $eq: [{ $in: ['$status', [ORDER_STATUS.COMPLETED, ORDER_STATUS.CANCELLED]] }, false] }
                  ]
                },
                1,
                0
              ]
            }
          },
          confirmedRevenue: {
            $sum: {
              $cond: [
                { $in: ['$payment.status', [PAYMENT_STATUS.PAYMENT_CONFIRMED, PAYMENT_STATUS.PARTIALLY_REFUNDED]] },
                { $subtract: ['$price.amount', { $ifNull: ['$payment.refundedAmount', 0] }] },
                0
              ]
            }
          }
        }
      }
    ]).then((rows) => rows[0]),
    Review.aggregate([
      { $match: { guildId, deletedAt: null } },
      { $group: { _id: null, averageRating: { $avg: '$rating' }, count: { $sum: 1 } } }
    ]).then((rows) => rows[0])
  ]);

  return {
    total: summary.total || 0,
    active: summary.active || 0,
    completed: summary.completed || 0,
    cancelled: summary.cancelled || 0,
    disputes: summary.disputes || 0,
    atRisk: summary.atRisk || 0,
    critical: summary.critical || 0,
    averageRisk: summary.averageRisk || 0,
    overdue: summary.overdue || 0,
    confirmedRevenue: summary.confirmedRevenue || 0,
    averageRating: reviews.averageRating || 0,
    reviewCount: reviews.count || 0
  };
}

async function getProductStats(guildId) {
  return Order.aggregate([
    { $match: { guildId, deletedAt: null } },
    { $group: {
      _id: '$productSnapshot.name',
      orders: { $sum: 1 },
      completed: { $sum: { $cond: [{ $eq: ['$status', ORDER_STATUS.COMPLETED] }, 1, 0] } },
      confirmedRevenue: { $sum: { $cond: [{ $in: ['$payment.status', [PAYMENT_STATUS.PAYMENT_CONFIRMED, PAYMENT_STATUS.PARTIALLY_REFUNDED]] }, { $subtract: ['$price.amount', { $ifNull: ['$payment.refundedAmount', 0] }] }, 0] } }
    } },
    { $sort: { confirmedRevenue: -1, orders: -1 } },
    { $limit: 15 }
  ]);
}

async function getStaffStats(guildId) {
  return Order.aggregate([
    { $match: { guildId, assignedStaffId: { $ne: null }, deletedAt: null } },
    { $group: {
      _id: '$assignedStaffId',
      orders: { $sum: 1 },
      completed: { $sum: { $cond: [{ $eq: ['$status', ORDER_STATUS.COMPLETED] }, 1, 0] } },
      overdue: { $sum: { $cond: [{ $and: [{ $ne: ['$deadline', null] }, { $lt: ['$deadline', new Date()] }, { $not: [{ $in: ['$status', [ORDER_STATUS.COMPLETED, ORDER_STATUS.CANCELLED]] }] }] }, 1, 0] } },
      averageRisk: { $avg: '$flowPulse.score' }
    } },
    { $sort: { completed: -1, orders: -1 } },
    { $limit: 15 }
  ]);
}

async function getMonthlyStats(guildId, months = 12) {
  const from = new Date();
  from.setUTCMonth(from.getUTCMonth() - Math.max(1, Math.min(36, months)) + 1, 1);
  from.setUTCHours(0, 0, 0, 0);
  return Order.aggregate([
    { $match: { guildId, deletedAt: null, createdAt: { $gte: from } } },
    { $group: {
      _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } },
      orders: { $sum: 1 },
      completed: { $sum: { $cond: [{ $eq: ['$status', ORDER_STATUS.COMPLETED] }, 1, 0] } },
      revenue: { $sum: { $cond: [{ $in: ['$payment.status', [PAYMENT_STATUS.PAYMENT_CONFIRMED, PAYMENT_STATUS.PARTIALLY_REFUNDED]] }, { $subtract: ['$price.amount', { $ifNull: ['$payment.refundedAmount', 0] }] }, 0] } }
    } },
    { $sort: { _id: 1 } }
  ]);
}

module.exports = { getMonthlyStats, getOverview, getProductStats, getStaffStats };
