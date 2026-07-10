const { Schema, model } = require('mongoose');

const paymentIntentSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
  milestoneId: { type: Schema.Types.ObjectId, default: null },
  publicOrderId: { type: String, required: true },
  reference: { type: String, required: true, unique: true, index: true },
  status: {
    type: String,
    enum: ['PENDING', 'DETECTED', 'CONFIRMING', 'CONFIRMED', 'UNDERPAID', 'REVIEW_REQUIRED', 'EXPIRED', 'FAILED', 'CANCELLED'],
    default: 'PENDING',
    index: true
  },
  networkName: { type: String, required: true },
  chainId: { type: Number, required: true },
  assetType: { type: String, enum: ['NATIVE', 'ERC20'], required: true },
  assetSymbol: { type: String, required: true },
  assetDecimals: { type: Number, required: true },
  tokenAddress: String,
  receivingAddress: { type: String, required: true, lowercase: true },
  expectedSenderAddress: { type: String, lowercase: true, default: null },
  baseAmountAtomic: { type: String, required: true },
  expectedAmountAtomic: { type: String, required: true, index: true },
  baseAmountDisplay: { type: String, required: true },
  expectedAmountDisplay: { type: String, required: true },
  fingerprintAtomic: { type: String, default: '0' },
  toleranceBps: { type: Number, default: 0 },
  txHash: { type: String, lowercase: true, default: null, index: true },
  detectedFrom: String,
  detectedTo: String,
  detectedAmountAtomic: String,
  detectedAmountDisplay: String,
  blockNumber: Number,
  blockHash: String,
  confirmations: { type: Number, default: 0, min: 0 },
  integrityMisses: { type: Number, default: 0, min: 0 },
  lastIntegrityCheckAt: Date,
  expiresAt: { type: Date, required: true, index: true },
  detectedAt: Date,
  confirmedAt: Date,
  createdBy: { type: String, required: true }
}, { timestamps: true });

paymentIntentSchema.index({ guildId: 1, orderId: 1, status: 1 });
paymentIntentSchema.index({ guildId: 1, expectedAmountAtomic: 1, status: 1 });

module.exports = model('PaymentIntent', paymentIntentSchema);
