const Campaign = require('../models/Campaign');
const Affiliate = require('../models/Affiliate');
const Order = require('../models/Order');
const { recordAudit } = require('./auditService');

async function createCampaign({ guildId, actorId, input }) {
  const campaign = await Campaign.create({ guildId, createdBy: actorId, ...input, code: input.code.toUpperCase() });
  await recordAudit({ guildId, actorId, action: 'CAMPAIGN_CREATED', after: campaign.toObject() });
  return campaign;
}

async function registerAffiliate({ guildId, actorId, userId, code, commissionBps }) {
  const affiliate = await Affiliate.findOneAndUpdate(
    { guildId, userId },
    { $set: { code: code.toUpperCase(), commissionBps, active: true, createdBy: actorId } },
    { new: true, upsert: true, runValidators: true }
  );
  await recordAudit({ guildId, actorId, action: 'AFFILIATE_REGISTERED', after: affiliate.toObject() });
  return affiliate;
}

async function attributeOrder({ order, actorId, campaignCode = null, affiliateCode = null }) {
  if (campaignCode) {
    const campaign = await Campaign.findOne({ guildId: order.guildId, code: campaignCode.toUpperCase(), active: true });
    if (!campaign || campaign.startsAt > new Date() || (campaign.endsAt && campaign.endsAt <= new Date())) throw new Error('Campaign code is invalid or inactive.');
    order.commerce.campaignCode = campaign.code;
  }
  if (affiliateCode) {
    const affiliate = await Affiliate.findOne({ guildId: order.guildId, code: affiliateCode.toUpperCase(), active: true });
    if (!affiliate) throw new Error('Affiliate code is invalid or inactive.');
    if (affiliate.userId === order.customerId) throw new Error('Customers cannot attribute their own order to themselves.');
    order.commerce.affiliateCode = affiliate.code;
  }
  await order.save();
  await recordAudit({ guildId: order.guildId, order, actorId, action: 'ORDER_ATTRIBUTION_SET', after: { campaignCode, affiliateCode } });
  return order;
}

async function settleAffiliateForOrder(order) {
  if (!order.commerce?.affiliateCode) return null;
  const affiliate = await Affiliate.findOne({ guildId: order.guildId, code: order.commerce.affiliateCode, active: true });
  if (!affiliate) return null;
  const settledAt = new Date();
  const claim = await Order.updateOne(
    { _id: order._id, 'commerce.affiliateSettledAt': null },
    { $set: { 'commerce.affiliateSettledAt': settledAt } }
  );
  if (!claim.modifiedCount) return affiliate;
  const commission = Math.round(order.price.amount * (affiliate.commissionBps / 10_000) * 100) / 100;
  order.commerce.affiliateSettledAt = settledAt;
  return Affiliate.findByIdAndUpdate(
    affiliate._id,
    { $inc: { 'stats.attributedOrders': 1, 'stats.confirmedRevenue': order.price.amount, 'stats.commissionDue': commission } },
    { new: true }
  );
}

module.exports = { attributeOrder, createCampaign, registerAffiliate, settleAffiliateForOrder };
