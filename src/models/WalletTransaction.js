const { Schema, model } = require('mongoose');

const walletTransactionSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  networkName: { type: String, required: true },
  chainId: { type: Number, required: true },
  assetType: { type: String, enum: ['NATIVE', 'ERC20'], required: true },
  assetSymbol: { type: String, required: true },
  tokenAddress: String,
  txHash: { type: String, required: true, lowercase: true },
  logIndex: { type: Number, default: -1 },
  from: { type: String, required: true, lowercase: true },
  to: { type: String, required: true, lowercase: true },
  amountAtomic: { type: String, required: true },
  amountDisplay: { type: String, required: true },
  blockNumber: { type: Number, required: true },
  blockHash: { type: String, required: true },
  confirmations: { type: Number, default: 0 },
  receiptStatus: { type: Number, required: true },
  paymentIntentId: { type: Schema.Types.ObjectId, ref: 'PaymentIntent', default: null },
  matchedAt: Date,
  firstSeenAt: { type: Date, default: Date.now },
  lastCheckedAt: { type: Date, default: Date.now }
}, { timestamps: true });

walletTransactionSchema.index({ guildId: 1, chainId: 1, txHash: 1, logIndex: 1 }, { unique: true });
walletTransactionSchema.index({ guildId: 1, chainId: 1, to: 1, blockNumber: -1 });

module.exports = model('WalletTransaction', walletTransactionSchema);
