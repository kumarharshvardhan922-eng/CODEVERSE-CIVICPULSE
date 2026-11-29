const { z } = require('zod');

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

const areaIdParamSchema = z.object({
  id: z.string().regex(OBJECT_ID_REGEX, 'Invalid areaId format'),
});

const scorecardQuerySchema = z.object({
  areaId: z
    .string({ required_error: 'areaId is required' })
    .regex(OBJECT_ID_REGEX, 'Invalid areaId format'),
});

const stakeholderAnalyticsQuerySchema = z.object({
  areaId: z.string().regex(OBJECT_ID_REGEX, 'Invalid areaId format').optional(),
  format: z.enum(['json', 'csv']).default('json'),
});

const listNotificationsQuerySchema = z.object({
  unreadOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const notificationIdParamSchema = z.object({
  id: z.string().regex(OBJECT_ID_REGEX, 'Invalid notification id format'),
});

const adminUserIdParamSchema = z.object({
  id: z.string().regex(OBJECT_ID_REGEX, 'Invalid user id format'),
});

const adminListUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(30),
});

const adminUpdateUserSchema = z.object({
  approvalStatus: z.enum(['approved', 'suspended']).optional(),
  scope: z
    .object({
      areaIds: z.array(z.string().regex(OBJECT_ID_REGEX)).optional(),
      departments: z.array(z.string().trim().min(1).max(60)).optional(),
    })
    .optional(),
});

const simulateEscalationSchema = z.object({
  reportId: z.string().regex(OBJECT_ID_REGEX, 'Invalid reportId').optional(),
  advanceHours: z.coerce.number().min(0).max(24 * 60).default(0),
});

module.exports = {
  areaIdParamSchema,
  scorecardQuerySchema,
  stakeholderAnalyticsQuerySchema,
  listNotificationsQuerySchema,
  notificationIdParamSchema,
  adminUserIdParamSchema,
  adminListUsersQuerySchema,
  adminUpdateUserSchema,
  simulateEscalationSchema,
};
