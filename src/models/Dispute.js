const { Schema, model } = require('mongoose');

const disputeSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, unique: true },
  publicOrderId: { type: String, required: true },
  channelId: { type: String, required: true },
  openedBy: { type: String, required: true },
  reason: { type: String, required: true, maxlength: 2000 },
  previousOrderStatus: { type: String, required: true },
  status: { type: String, enum: ['OPEN', 'CUSTOMER_FAVOR', 'SELLER_FAVOR', 'AGREEMENT', 'CLOSED'], default: 'OPEN' },
  evidence: [{
    authorId: String,
    content: String,
    attachmentUrl: String,
    createdAt: { type: Date, default: Date.now }
  }],
  moderatorNotes: [{
    authorId: String,
    content: String,
    createdAt: { type: Date, default: Date.now }
  }],
  resolution: String,
  closedBy: String,
  closedAt: Date
}, { timestamps: true });

module.exports = model('Dispute', disputeSchema);
