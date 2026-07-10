const { Schema, model } = require('mongoose');

const productSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  description: { type: String, required: true, trim: true, maxlength: 1000 },
  category: { type: String, default: 'General', trim: true, maxlength: 50 },
  productType: { type: String, enum: ['SERVICE', 'DIGITAL', 'COMMISSION', 'SUBSCRIPTION'], default: 'SERVICE' },
  price: { type: Number, required: true, min: 0 },
  currency: { type: String, default: 'EUR', uppercase: true, maxlength: 5 },
  active: { type: Boolean, default: true },
  stock: { type: Number, default: null, min: 0 },
  minimumQuantity: { type: Number, default: 1, min: 1 },
  maximumQuantity: { type: Number, default: 1, min: 1 },
  roleRestrictions: [{ type: String }],
  variants: [{ name: { type: String, maxlength: 60 }, priceDelta: { type: Number, default: 0 } }],
  addons: [{ name: { type: String, maxlength: 60 }, price: { type: Number, min: 0 } }],
  subscriptionIntervalDays: { type: Number, default: null, min: 1 },
  createdBy: { type: String, required: true },
  questions: [{ type: String, trim: true, maxlength: 100 }]
}, { timestamps: true });

productSchema.index({ guildId: 1, name: 1 }, { unique: true });

module.exports = model('Product', productSchema);
