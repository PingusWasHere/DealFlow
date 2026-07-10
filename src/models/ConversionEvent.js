const { Schema, model } = require('mongoose');

const conversionEventSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  userId: { type: String, default: null, index: true },
  orderId: { type: Schema.Types.ObjectId, ref: 'Order', default: null, index: true },
  productId: { type: Schema.Types.ObjectId, ref: 'Product', default: null, index: true },
  campaignCode: { type: String, uppercase: true, default: null, index: true },
  affiliateCode: { type: String, uppercase: true, default: null, index: true },
  type: {
    type: String,
    enum: ['PANEL_VIEWED', 'PRODUCT_SELECTED', 'MODAL_OPENED', 'MODAL_SUBMITTED', 'ORDER_CREATED', 'QUOTE_SENT', 'QUOTE_ACCEPTED', 'PAYMENT_REQUESTED', 'PAYMENT_CONFIRMED', 'DELIVERY_ACCEPTED', 'REVIEW_SUBMITTED', 'ORDER_COMPLETED', 'ORDER_CANCELLED'],
    required: true,
    index: true
  },
  value: { type: Number, default: 0 },
  currency: { type: String, uppercase: true, default: null },
  metadata: { type: Schema.Types.Mixed, default: {} }
}, { timestamps: true });

conversionEventSchema.index({ guildId: 1, type: 1, createdAt: -1 });

module.exports = model('ConversionEvent', conversionEventSchema);
