const AuditLog = require('../models/AuditLog');

/**
 * Append-only audit writer. Deliberately exposes ONLY create/read helpers
 * and never any update or delete operations.
 */
async function recordAudit({
  actorId = null,
  action,
  targetType,
  targetId,
  before = null,
  after = null,
  ip = null,
}) {
  return AuditLog.create({
    actorId,
    action,
    targetType,
    targetId: String(targetId),
    before,
    after,
    ip,
  });
}

module.exports = {
  recordAudit,
};
