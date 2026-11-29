const { z } = require('zod');
const { AUTHORITY_LEVELS } = require('../models/User');
const { REQUESTABLE_ROLES } = require('../models/RoleRequest');

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

const strongPasswordSchema = z
  .string({ required_error: 'Password is required' })
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be at most 128 characters')
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
  .regex(/[a-z]/, 'Password must include at least one lowercase letter')
  .regex(/[0-9]/, 'Password must include at least one number')
  .regex(/[^A-Za-z0-9]/, 'Password must include at least one special character');

// Zod strips unknown keys; authService additionally forces role='user'.
const signupSchema = z.object({
  name: z
    .string({ required_error: 'Name is required' })
    .trim()
    .min(2, 'Name must be between 2 and 100 characters')
    .max(100, 'Name must be between 2 and 100 characters'),
  email: z
    .string({ required_error: 'Email is required' })
    .trim()
    .email('Valid email is required')
    .transform((v) => v.toLowerCase()),
  phone: z.string().trim().min(6).max(20).optional(),
  password: strongPasswordSchema,
  areaId: z.string().regex(OBJECT_ID_REGEX, 'Invalid areaId format').optional(),
});

const loginSchema = z.object({
  email: z
    .string({ required_error: 'Email is required' })
    .trim()
    .email('Valid email is required')
    .transform((v) => v.toLowerCase()),
  password: z
    .string({ required_error: 'Password is required' })
    .min(1, 'Password is required'),
});

const roleRequestSchema = z
  .object({
    requestedRole: z.enum(REQUESTABLE_ROLES),
    authorityLevel: z.enum(AUTHORITY_LEVELS).optional(),
    organization: z
      .object({
        name: z.string().trim().min(2).max(120),
        type: z.string().trim().min(2).max(60),
      })
      .optional(),
    areaIds: z.array(z.string().regex(OBJECT_ID_REGEX, 'Invalid areaId')).optional(),
    departments: z.array(z.string().trim().min(1).max(60)).optional(),
    evidenceNote: z
      .string({ required_error: 'evidenceNote is required' })
      .trim()
      .min(5, 'evidenceNote must be at least 5 characters')
      .max(1000),
  })
  .superRefine((data, ctx) => {
    if (data.requestedRole === 'authority' && !data.authorityLevel) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['authorityLevel'],
        message: 'authorityLevel is required when requesting an authority role',
      });
    }
    if (data.requestedRole === 'stakeholder' && !data.organization?.name) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['organization'],
        message: 'organization details are required when requesting stakeholder role',
      });
    }
  });

const roleRequestIdParamSchema = z.object({
  id: z.string().regex(OBJECT_ID_REGEX, 'Invalid role request id'),
});

const listRoleRequestsQuerySchema = z.object({
  status: z.enum(['pending', 'approved', 'rejected']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const approveRoleRequestSchema = z.object({
  authorityLevel: z.enum(AUTHORITY_LEVELS).optional(),
  scope: z
    .object({
      areaIds: z.array(z.string().regex(OBJECT_ID_REGEX)).optional(),
      departments: z.array(z.string().trim().min(1).max(60)).optional(),
    })
    .optional(),
  reviewNote: z.string().trim().max(500).optional(),
});

const rejectRoleRequestSchema = z.object({
  reviewNote: z
    .string()
    .trim()
    .min(3, 'reviewNote must be at least 3 characters')
    .max(500)
    .optional(),
});

module.exports = {
  signupSchema,
  loginSchema,
  roleRequestSchema,
  roleRequestIdParamSchema,
  listRoleRequestsQuerySchema,
  approveRoleRequestSchema,
  rejectRoleRequestSchema,
};
