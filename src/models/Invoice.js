const { Schema, model } = require('mongoose');

const invoiceSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  invoiceId: { type: String, required: true },
  orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
  publicOrderId: { type: String, required: true },
  customerId: { type: String, required: true },
  status: { type: String, enum: ['ISSUED', 'PAID', 'PARTIALLY_REFUNDED', 'VOID', 'REFUNDED'], default: 'ISSUED' },
  currency: { type: String, required: true },
  subtotal: { type: Number, required: true },
  discount: { type: Number, default: 0 },
  tax: { type: Number, default: 0 },
  total: { type: Number, required: true },
  paymentReference: String,
  issuedBy: { type: String, required: true },
  issuedAt: { type: Date, default: Date.now }
}, { timestamps: true });

invoiceSchema.index({ guildId: 1, invoiceId: 1 }, { unique: true });

module.exports = model('Invoice', invoiceSchema);
