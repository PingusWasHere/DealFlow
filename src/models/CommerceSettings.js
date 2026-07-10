const { Schema, model } = require('mongoose');

const commerceSettingsSchema = new Schema({
  guildId: { type: String, required: true, unique: true, index: true },
  baseCurrency: { type: String, default: 'EUR', uppercase: true, maxlength: 12 },
  defaultTaxBps: { type: Number, default: 0, min: 0, max: 10_000 },
  pointsPerCurrencyUnit: { type: Number, default: 1, min: 0, max: 10_000 },
  currencySequence: { type: Number, default: 0, min: 0 },
  quoteSequence: { type: Number, default: 0, min: 0 },
  invoiceSequence: { type: Number, default: 0, min: 0 },
  loyaltyTiers: {
    type: [{ name: String, minimumPoints: Number, discountBps: Number }],
    default: [
      { name: 'Bronze', minimumPoints: 0, discountBps: 0 },
      { name: 'Silver', minimumPoints: 500, discountBps: 250 },
      { name: 'Gold', minimumPoints: 1500, discountBps: 500 },
      { name: 'VIP', minimumPoints: 5000, discountBps: 750 }
    ]
  }
}, { timestamps: true });

module.exports = model('CommerceSettings', commerceSettingsSchema);
