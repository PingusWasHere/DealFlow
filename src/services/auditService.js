const AuditLog = require('../models/AuditLog');

async function recordAudit({ guildId, order = null, actorId, action, before, after, metadata }) {
  return AuditLog.create({
    guildId,
    orderId: order?._id,
    publicOrderId: order?.orderId,
    actorId,
    action,
    before,
    after,
    metadata
  });
}

module.exports = { recordAudit };

