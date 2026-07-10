const { Schema, model } = require('mongoose');

const affiliateSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  userId: { type: String, required: true, index: true },
  code: { type: String, required: true, uppercase: true, maxlength: 32 },
  commissionBps: { type: Number, default: 500, min: 0, max: 10_000 },
  active: { type: Boolean, default: true },
  stats: {
    attributedOrders: { type: Number, default: 0 },
    confirmedRevenue: { type: Number, default: 0 },
    commissionDue: { type: Number, default: 0 },
    commissionPaid: { type: Number, default: 0 }
  },
  createdBy: { type: String, required: true }
}, { timestamps: true });

affiliateSchema.index({ guildId: 1, userId: 1 }, { unique: true });
affiliateSchema.index({ guildId: 1, code: 1 }, { unique: true });

module.exports = model('Affiliate', affiliateSchema);
