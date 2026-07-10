const { Schema, model } = require('mongoose');

const walletSnapshotSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  networkName: { type: String, required: true },
  chainId: { type: Number, required: true },
  walletAddress: { type: String, required: true },
  assetSymbol: { type: String, required: true },
  nativeBalanceAtomic: { type: String, required: true },
  nativeBalanceDisplay: { type: String, required: true },
  trackedBalanceAtomic: { type: String, required: true },
  trackedBalanceDisplay: { type: String, required: true },
  blockNumber: { type: Number, required: true },
  capturedAt: { type: Date, default: Date.now }
}, { timestamps: false });

walletSnapshotSchema.index({ guildId: 1, capturedAt: -1 });
walletSnapshotSchema.index({ capturedAt: 1 }, { expireAfterSeconds: 7_776_000 });

module.exports = model('WalletSnapshot', walletSnapshotSchema);
