const { z } = require('zod');
const { VALIDATION_KINDS } = require('../models/Validation');
const { FLAG_REASONS } = require('../models/Flag');

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

const validateReportSchema = z.object({
  kind: z.enum(VALIDATION_KINDS),
});

const mergeReportSchema = z.object({
  duplicateReportId: z
    .string({ required_error: 'duplicateReportId is required' })
    .regex(OBJECT_ID_REGEX, 'Invalid duplicateReportId format'),
  reason: z.string().trim().max(500).default('Merged duplicate report'),
});

const flagReportSchema = z.object({
  reason: z.enum(FLAG_REASONS),
  details: z.string().trim().max(500).default(''),
});

const moderationDecisionSchema = z.object({
  decision: z.enum(['dismiss', 'remove_content', 'set_under_review', 'restore']),
  reason: z
    .string({ required_error: 'Reason is required' })
    .trim()
    .min(3, 'Reason must be at least 3 characters')
    .max(500),
});

const endorseReportSchema = z.object({
  note: z.string().trim().max(500).default(''),
});

module.exports = {
  validateReportSchema,
  mergeReportSchema,
  flagReportSchema,
  moderationDecisionSchema,
  endorseReportSchema,
};
