import AuditLog from './auditLog.model.js';

/**
 * Record an audit log entry without blocking primary business operations if logging fails.
 * Callers must never pass sensitive fields (passwords, tokens, clinical notes) in metadata.
 */
export const recordAuditEvent = async ({
  actorId = null,
  actorRole = null,
  action,
  targetType = '',
  targetId = '',
  metadata = {},
  ip = '',
}) => {
  try {
    await AuditLog.create({
      actorId,
      actorRole,
      action,
      targetType,
      targetId: targetId ? String(targetId) : '',
      metadata,
      ip,
    });
  } catch (err) {
    console.error(`[Audit] Failed to record ${action}: ${err.message}`);
  }
};
