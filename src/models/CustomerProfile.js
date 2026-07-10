const { Schema, model } = require('mongoose');

const loyaltyEntrySchema = new Schema({
  type: { type: String, enum: ['EARN', 'SPEND', 'ADJUST'], required: true },
  points: { type: Number, required: true },
  reason: { type: String, required: true, maxlength: 200 },
  orderId: { type: Schema.Types.ObjectId, ref: 'Order', default: null },
  actorId: { type: String, required: true },
  createdAt: { type: Date, default: Date.now }
}, { _id: true });

const customerProfileSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  userId: { type: String, required: true, index: true },
  language: { type: String, default: null, maxlength: 20 },
  timezone: { type: String, default: null, maxlength: 80 },
  blocked: { type: Boolean, default: false },
  tags: [{ type: String, maxlength: 40 }],
  internalNotes: [{ authorId: String, content: { type: String, maxlength: 1000 }, createdAt: { type: Date, default: Date.now } }],
  pendingAttribution: {
    couponCode: { type: String, default: null },
    campaignCode: { type: String, default: null },
    affiliateCode: { type: String, default: null },
    expiresAt: { type: Date, default: null }
  },
  loyaltyPoints: { type: Number, default: 0 },
  loyaltyTier: { type: String, default: 'Bronze' },
  loyaltyLedger: { type: [loyaltyEntrySchema], default: [] },
  stats: {
    totalOrders: { type: Number, default: 0 },
    completedOrders: { type: Number, default: 0 },
    cancelledOrders: { type: Number, default: 0 },
    disputedOrders: { type: Number, default: 0 },
    confirmedSpend: { type: Number, default: 0 },
    averageRatingGiven: { type: Number, default: 0 },
    lastOrderAt: Date
  },
  trustGraph: {
    score: { type: Number, default: 50, min: 0, max: 100 },
    level: { type: String, enum: ['NEW', 'WATCH', 'TRUSTED', 'VIP'], default: 'NEW' },
    confidence: { type: Number, default: 0, min: 0, max: 100 },
    factors: [{ code: String, label: String, points: Number, evidence: String }],
    calculatedAt: Date
  }
}, { timestamps: true });

customerProfileSchema.index({ guildId: 1, userId: 1 }, { unique: true });

module.exports = model('CustomerProfile', customerProfileSchema);
