const { Schema, model } = require('mongoose');

const couponSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  code: { type: String, required: true, uppercase: true, trim: true, maxlength: 32 },
  description: { type: String, default: '', maxlength: 300 },
  type: { type: String, enum: ['PERCENT', 'FIXED'], required: true },
  value: { type: Number, required: true, min: 0 },
  currency: { type: String, uppercase: true, maxlength: 12 },
  minimumSubtotal: { type: Number, default: 0, min: 0 },
  maximumUses: { type: Number, default: null, min: 1 },
  uses: { type: Number, default: 0, min: 0 },
  perCustomerLimit: { type: Number, default: 1, min: 1, max: 100 },
  customerUses: { type: Map, of: Number, default: {} },
  productIds: [{ type: Schema.Types.ObjectId, ref: 'Product' }],
  startsAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, default: null },
  active: { type: Boolean, default: true },
  createdBy: { type: String, required: true }
}, { timestamps: true });

couponSchema.index({ guildId: 1, code: 1 }, { unique: true });

module.exports = model('Coupon', couponSchema);
