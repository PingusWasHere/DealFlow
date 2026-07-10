const { Schema, model } = require('mongoose');

const supportTicketSchema = new Schema({
  guildId: { type: String, required: true, index: true },
  ticketId: { type: String, required: true },
  customerId: { type: String, required: true, index: true },
  channelId: { type: String, required: true, unique: true },
  subject: { type: String, required: true, maxlength: 120 },
  details: { type: String, required: true, maxlength: 3000 },
  priority: { type: String, enum: ['LOW', 'NORMAL', 'HIGH', 'URGENT'], default: 'NORMAL', index: true },
  status: { type: String, enum: ['OPEN', 'WAITING_FOR_CUSTOMER', 'WAITING_FOR_STAFF', 'RESOLVED', 'CLOSED'], default: 'OPEN', index: true },
  assignedStaffId: { type: String, default: null },
  firstResponseDueAt: { type: Date, required: true, index: true },
  firstResponseAt: Date,
  resolvedAt: Date,
  closedAt: Date,
  closedBy: String,
  resolution: { type: String, maxlength: 2000 },
  alertSentAt: Date
}, { timestamps: true });

supportTicketSchema.index({ guildId: 1, ticketId: 1 }, { unique: true });

module.exports = model('SupportTicket', supportTicketSchema);
