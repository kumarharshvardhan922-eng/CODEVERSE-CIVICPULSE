const { z } = require('zod');

const acknowledgeSchema = z.object({
  reason: z.string().trim().min(3).max(1000).default('Acknowledged by authority'),
});

const officialUpdateSchema = z.object({
  status: z.enum(['IN_PROGRESS', 'UNDER_REVIEW']).default('IN_PROGRESS'),
  note: z
    .string({ required_error: 'Update note is required' })
    .trim()
    .min(5, 'Update note must be between 5 and 1000 characters')
    .max(1000),
});

const resolveProposalSchema = z.object({
  completionNote: z
    .string({ required_error: 'completionNote is required' })
    .trim()
    .min(10, 'completionNote must be between 10 and 1000 characters')
    .max(1000),
});

const verifyResolutionSchema = z.object({
  note: z.string().trim().max(500).default('Fix confirmed by resident'),
});

const reasonSchema = z.object({
  reason: z
    .string({ required_error: 'Reason is required' })
    .trim()
    .min(5, 'Reason must be between 5 and 1000 characters')
    .max(1000),
});

module.exports = {
  acknowledgeSchema,
  officialUpdateSchema,
  resolveProposalSchema,
  verifyResolutionSchema,
  reasonSchema,
};
