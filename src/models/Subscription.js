const { Schema, model } = require('mongoose');

const subscriptionSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  customerId: { type: String, required: true, index: true },
  productId: { type: Schema.Types.ObjectId, ref: 'Product', default: null },
  name: { type: String, required: true, maxlength: 100 },
  amount: { type: Number, required: true, min: 0 },
  currency: { type: String, required: true, uppercase: true, maxlength: 12 },
  intervalDays: { type: Number, required: true, min: 1, max: 3660 },
  status: { type: String, enum: ['ACTIVE', 'PAUSED', 'PAST_DUE', 'CANCELLED'], default: 'ACTIVE', index: true },
  nextBillingAt: { type: Date, required: true, index: true },
  gracePeriodDays: { type: Number, default: 3, min: 0, max: 90 },
  reminderSentAt: Date,
  createdBy: { type: String, required: true }
}, { timestamps: true });

module.exports = model('Subscription', subscriptionSchema);
