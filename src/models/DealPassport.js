const { Schema, model } = require('mongoose');

const dealPassportSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, unique: true },
  publicOrderId: { type: String, required: true },
  customerId: { type: String, required: true },
  sellerId: { type: String, required: true },
  productName: { type: String, required: true },
  completedAt: { type: Date, required: true },
  paymentConfirmed: { type: Boolean, required: true },
  paymentStatus: { type: String, default: null },
  refundedAmount: { type: Number, default: 0, min: 0 },
  deliveryConfirmed: { type: Boolean, required: true },
  disputeResult: String,
  reviewId: { type: Schema.Types.ObjectId, ref: 'Review' },
  verificationCode: { type: String, required: true, unique: true, index: true },
  integrityHash: { type: String, required: true },
  signature: { type: String, default: null },
  signatureVersion: { type: Number, default: 1 }
}, { timestamps: true });

module.exports = model('DealPassport', dealPassportSchema);
