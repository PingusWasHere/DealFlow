const { Schema, model } = require('mongoose');

const currencyRateSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  fromCurrency: { type: String, required: true, uppercase: true, maxlength: 12 },
  toCurrency: { type: String, required: true, uppercase: true, maxlength: 12 },
  rate: { type: Number, required: true, min: 0.000000000001 },
  feeBps: { type: Number, default: 0, min: 0, max: 5000 },
  source: { type: String, default: 'MANUAL', maxlength: 80 },
  expiresAt: { type: Date, default: null },
  updatedBy: { type: String, required: true }
}, { timestamps: true });

currencyRateSchema.index({ guildId: 1, fromCurrency: 1, toCurrency: 1 }, { unique: true });

module.exports = model('CurrencyRate', currencyRateSchema);
