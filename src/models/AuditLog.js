const { Schema, model } = require('mongoose');

const auditLogSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  orderId: { type: Schema.Types.ObjectId, ref: 'Order', index: true },
  publicOrderId: String,
  actorId: { type: String, required: true },
  action: { type: String, required: true, index: true },
  before: Schema.Types.Mixed,
  after: Schema.Types.Mixed,
  metadata: Schema.Types.Mixed,
  createdAt: { type: Date, default: Date.now, index: true }
}, { versionKey: false });

auditLogSchema.index({ guildId: 1, createdAt: -1 });

module.exports = model('AuditLog', auditLogSchema);
