const { Schema, model } = require('mongoose');

const paymentSettingsSchema = new Schema({
  guildId: { type: String, required: true, unique: true, index: true },
  enabled: { type: Boolean, default: true },
  networkName: { type: String, required: true, trim: true, maxlength: 50 },
  chainId: { type: Number, required: true, min: 1 },
  walletAddress: { type: String, required: true, lowercase: true, index: true },
  assetType: { type: String, enum: ['NATIVE', 'ERC20'], required: true },
  assetSymbol: { type: String, required: true, uppercase: true, maxlength: 12 },
  assetDecimals: { type: Number, required: true, min: 0, max: 36 },
  tokenAddress: { type: String, lowercase: true, default: null },
  requiredConfirmations: { type: Number, default: 3, min: 1, max: 100 },
  fingerprintEnabled: { type: Boolean, default: true },
  fingerprintDigits: { type: Number, default: 3, min: 1, max: 5 },
  underpaymentToleranceBps: { type: Number, default: 0, min: 0, max: 500 },
  intentSequence: { type: Number, default: 0, min: 0 },
  lastScannedBlock: { type: Number, default: null, min: 0 },
  scanBlockBatch: { type: Number, default: 25, min: 1, max: 250 },
  explorerTransactionUrl: { type: String, default: null, maxlength: 500 }
}, { timestamps: true });

paymentSettingsSchema.pre('validate', function validateTokenAddress() {
  if (this.assetType === 'ERC20' && !this.tokenAddress) {
    throw new Error('tokenAddress is required for ERC20 payments.');
  }
});

module.exports = model('PaymentSettings', paymentSettingsSchema);
