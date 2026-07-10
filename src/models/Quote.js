const { Schema, model } = require('mongoose');

const lineSchema = new Schema({
  label: { type: String, required: true, maxlength: 120 },
  quantity: { type: Number, default: 1, min: 0.01 },
  unitPrice: { type: Number, required: true, min: 0 }
}, { _id: false });

const quoteSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  quoteId: { type: String, required: true },
  orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
  publicOrderId: { type: String, required: true },
  customerId: { type: String, required: true, index: true },
  version: { type: Number, default: 1, min: 1 },
  status: { type: String, enum: ['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'REPLACED'], default: 'SENT', index: true },
  currency: { type: String, required: true, uppercase: true, maxlength: 12 },
  lines: { type: [lineSchema], required: true },
  subtotal: { type: Number, required: true, min: 0 },
  discount: { type: Number, default: 0, min: 0 },
  tax: { type: Number, default: 0, min: 0 },
  taxBps: { type: Number, default: 0, min: 0, max: 10_000 },
  total: { type: Number, required: true, min: 0 },
  couponCode: String,
  terms: { type: String, default: '', maxlength: 2000 },
  revisionLimit: { type: Number, default: 0, min: 0, max: 100 },
  validUntil: { type: Date, required: true },
  createdBy: { type: String, required: true },
  respondedBy: String,
  respondedAt: Date
}, { timestamps: true });

quoteSchema.index({ guildId: 1, quoteId: 1 }, { unique: true });

module.exports = model('Quote', quoteSchema);
