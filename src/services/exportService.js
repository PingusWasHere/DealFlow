const Order = require('../models/Order');
const CustomerProfile = require('../models/CustomerProfile');
const Invoice = require('../models/Invoice');

function csvCell(value) {
  if (value === null || value === undefined) return '';
  const string = value instanceof Date ? value.toISOString() : String(value);
  return `"${string.replaceAll('"', '""')}"`;
}

function toCsv(headers, rows) {
  return [headers.map(csvCell).join(','), ...rows.map((row) => headers.map((header) => csvCell(row[header])).join(','))].join('\r\n');
}

async function exportCommerceData(guildId, type) {
  if (type === 'ORDERS') {
    const rows = await Order.find({ guildId, deletedAt: null }).sort({ createdAt: -1 }).lean();
    const normalized = rows.map((order) => ({
      orderId: order.orderId,
      customerId: order.customerId,
      staffId: order.assignedStaffId,
      product: order.productSnapshot?.name,
      status: order.status,
      paymentStatus: order.payment?.status,
      amount: order.price?.amount,
      currency: order.price?.currency,
      refundedAmount: order.payment?.refundedAmount || 0,
      deadline: order.deadline,
      createdAt: order.createdAt,
      completedAt: order.completedAt
    }));
    const headers = ['orderId', 'customerId', 'staffId', 'product', 'status', 'paymentStatus', 'amount', 'currency', 'refundedAmount', 'deadline', 'createdAt', 'completedAt'];
    return { fileName: 'dealflow-orders.csv', csv: toCsv(headers, normalized), count: normalized.length };
  }
  if (type === 'CUSTOMERS') {
    const rows = await CustomerProfile.find({ guildId }).sort({ 'stats.confirmedSpend': -1 }).lean();
    const normalized = rows.map((profile) => ({
      userId: profile.userId,
      blocked: profile.blocked,
      language: profile.language,
      timezone: profile.timezone,
      tags: profile.tags?.join('|'),
      loyaltyPoints: profile.loyaltyPoints,
      loyaltyTier: profile.loyaltyTier,
      totalOrders: profile.stats?.totalOrders,
      completedOrders: profile.stats?.completedOrders,
      confirmedSpend: profile.stats?.confirmedSpend,
      trustScore: profile.trustGraph?.score,
      trustLevel: profile.trustGraph?.level
    }));
    const headers = ['userId', 'blocked', 'language', 'timezone', 'tags', 'loyaltyPoints', 'loyaltyTier', 'totalOrders', 'completedOrders', 'confirmedSpend', 'trustScore', 'trustLevel'];
    return { fileName: 'dealflow-customers.csv', csv: toCsv(headers, normalized), count: normalized.length };
  }
  const rows = await Invoice.find({ guildId }).sort({ issuedAt: -1 }).lean();
  const normalized = rows.map((invoice) => ({
    invoiceId: invoice.invoiceId,
    orderId: invoice.publicOrderId,
    customerId: invoice.customerId,
    status: invoice.status,
    subtotal: invoice.subtotal,
    discount: invoice.discount,
    tax: invoice.tax,
    total: invoice.total,
    currency: invoice.currency,
    issuedAt: invoice.issuedAt
  }));
  const headers = ['invoiceId', 'orderId', 'customerId', 'status', 'subtotal', 'discount', 'tax', 'total', 'currency', 'issuedAt'];
  return { fileName: 'dealflow-invoices.csv', csv: toCsv(headers, normalized), count: normalized.length };
}

module.exports = { csvCell, exportCommerceData, toCsv };
