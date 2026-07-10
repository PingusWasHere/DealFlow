const { Schema, model } = require('mongoose');

const staffMemberSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  userId: { type: String, required: true },
  specialties: [{ type: String, trim: true, maxlength: 50 }],
  languages: [{ type: String, trim: true, maxlength: 20 }],
  available: { type: Boolean, default: true },
  assignmentsPaused: { type: Boolean, default: false },
  maxActiveOrders: { type: Number, default: 5, min: 1, max: 100 },
  manualPriority: { type: Number, default: 0, min: -100, max: 100 },
  stats: {
    completedOrders: { type: Number, default: 0 },
    totalRating: { type: Number, default: 0 },
    ratingCount: { type: Number, default: 0 },
    averageResponseMinutes: { type: Number, default: 0 },
    averageDeliveryHours: { type: Number, default: 0 }
  }
}, { timestamps: true });

staffMemberSchema.index({ guildId: 1, userId: 1 }, { unique: true });

module.exports = model('StaffMember', staffMemberSchema);

