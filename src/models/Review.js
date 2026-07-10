const { Schema, model } = require('mongoose');

const reviewSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, unique: true },
  publicOrderId: { type: String, required: true },
  passportId: { type: Schema.Types.ObjectId, ref: 'DealPassport', required: true },
  customerId: { type: String, required: true },
  staffId: { type: String, required: true },
  productName: { type: String, required: true },
  rating: { type: Number, required: true, min: 1, max: 5 },
  comment: { type: String, required: true, maxlength: 2000 },
  publishedMessageId: String,
  deletedAt: Date,
  deletedBy: String
}, { timestamps: true });

module.exports = model('Review', reviewSchema);

