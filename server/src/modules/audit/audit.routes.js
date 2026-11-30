import { Router } from 'express';
import { z } from 'zod';
import { authenticate, authorizeRoles } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { ROLES } from '../users/user.model.js';
import AuditLog from './auditLog.model.js';

const router = Router();

const listAuditSchema = {
  query: z.object({
    action: z.string().trim().optional(),
    targetType: z.string().trim().optional(),
    actorId: z.string().trim().optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  }),
};

router.use(authenticate, authorizeRoles(ROLES.ADMIN));

router.get(
  '/',
  validate(listAuditSchema),
  asyncHandler(async (req, res) => {
    const { action, targetType, actorId, page, limit } = req.query;
    const filter = {};
    if (action) filter.action = action;
    if (targetType) filter.targetType = targetType;
    if (actorId) filter.actorId = actorId;

    const skip = (page - 1) * limit;
    const [logs, total] = await Promise.all([
      AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      AuditLog.countDocuments(filter),
    ]);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Audit logs retrieved',
      data: {
        logs,
        pagination: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit) || 1,
        },
      },
    });
  }),
);

export default router;
