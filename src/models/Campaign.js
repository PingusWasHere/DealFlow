const { Schema, model } = require('mongoose');

const campaignSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  code: { type: String, required: true, uppercase: true, maxlength: 32 },
  name: { type: String, required: true, maxlength: 100 },
  active: { type: Boolean, default: true },
  startsAt: { type: Date, default: Date.now },
  endsAt: { type: Date, default: null },
  couponCode: { type: String, uppercase: true, default: null },
  createdBy: { type: String, required: true }
}, { timestamps: true });

campaignSchema.index({ guildId: 1, code: 1 }, { unique: true });

module.exports = model('Campaign', campaignSchema);
