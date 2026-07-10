const GuildSettings = require('../models/GuildSettings');
const Review = require('../models/Review');
const DealPassport = require('../models/DealPassport');
const StaffMember = require('../models/StaffMember');
const { ORDER_STATUS } = require('../config/constants');
const { buildPassportComponents, buildReviewComponents, v2Payload } = require('../utils/discordUi');
const { recordAudit } = require('./auditService');
const { recordConversionEvent } = require('./conversionService');
const { syncCustomerProfile } = require('./customerService');

async function createVerifiedReview({ client, order, customerId, rating, comment }) {
  if (order.customerId !== customerId) throw new Error('Only this order customer can publish the review.');
  if (order.status !== ORDER_STATUS.COMPLETED || !order.passportId) {
    throw new Error('A verified review is available only after the order has actually been completed.');
  }
  if (order.reviewId) throw new Error('A verified review already exists for this order.');

  const passport = await DealPassport.findById(order.passportId);
  if (!passport) throw new Error('Deal Passport not found.');

  const review = await Review.create({
    guildId: order.guildId,
    orderId: order._id,
    publicOrderId: order.orderId,
    passportId: passport._id,
    customerId,
    staffId: order.assignedStaffId || passport.sellerId,
    productName: order.productSnapshot.name,
    rating,
    comment
  });

  order.reviewId = review._id;
  passport.reviewId = review._id;
  await Promise.all([order.save(), passport.save()]);
  await StaffMember.updateOne(
    { guildId: order.guildId, userId: review.staffId },
    { $inc: { 'stats.totalRating': rating, 'stats.ratingCount': 1 } },
    { upsert: true }
  );

  const settings = await GuildSettings.findOne({ guildId: order.guildId });
  const targetChannelId = settings?.reviewChannelId || order.channelId;
  const channel = await client.channels.fetch(targetChannelId).catch(() => null);
  if (channel?.isTextBased()) {
    const components = [
      ...buildReviewComponents({ order, passport, review }),
      ...buildPassportComponents(passport, order, review)
    ];
    const message = await channel.send(v2Payload(components, {
      suppressNotifications: true,
      allowedMentions: { parse: [] }
    }));
    review.publishedMessageId = message.id;
    await review.save();
  }

  await recordAudit({ guildId: order.guildId, order, actorId: customerId, action: 'VERIFIED_REVIEW_CREATED', after: { rating } });
  await Promise.allSettled([
    recordConversionEvent({ guildId: order.guildId, userId: customerId, orderId: order._id, productId: order.productId, type: 'REVIEW_SUBMITTED' }),
    syncCustomerProfile(order.guildId, customerId)
  ]);
  return review;
}

module.exports = { createVerifiedReview };
