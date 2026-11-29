const { z } = require('zod');
const { REPORT_CATEGORIES } = require('../models/Report');

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

const locationSchema = z
  .object({
    type: z.literal('Point'),
    coordinates: z.tuple([
      z.number().min(-180, 'Longitude must be >= -180').max(180, 'Longitude must be <= 180'),
      z.number().min(-90, 'Latitude must be >= -90').max(90, 'Latitude must be <= 90'),
    ]),
  })
  .optional();

// Zod strips unknown keys by default so client-supplied status, counters,
// credibility, resolution, or createdBy are never accepted.
const createReportSchema = z.object({
  title: z
    .string({ required_error: 'Title is required' })
    .trim()
    .min(5, 'Title must be between 5 and 120 characters')
    .max(120, 'Title must be between 5 and 120 characters'),
  description: z
    .string({ required_error: 'Description is required' })
    .trim()
    .min(10, 'Description must be between 10 and 2000 characters')
    .max(2000, 'Description must be between 10 and 2000 characters'),
  category: z.enum(REPORT_CATEGORIES, {
    errorMap: () => ({
      message: `Category must be one of: ${REPORT_CATEGORIES.join(', ')}`,
    }),
  }),
  areaId: z
    .string({ required_error: 'areaId is required' })
    .regex(OBJECT_ID_REGEX, 'Invalid areaId format'),
  location: locationSchema,
});

const listReportsQuerySchema = z.object({
  areaId: z.string().regex(OBJECT_ID_REGEX, 'Invalid areaId format').optional(),
  category: z.enum(REPORT_CATEGORIES).optional(),
  sort: z.enum(['latest', 'prominent']).default('latest'),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  page: z.coerce.number().int().min(1).default(1),
  cursor: z.string().regex(OBJECT_ID_REGEX, 'Invalid cursor format').optional(),
});

const reportIdParamSchema = z.object({
  id: z.string().regex(OBJECT_ID_REGEX, 'Invalid report id format'),
});

module.exports = {
  createReportSchema,
  listReportsQuerySchema,
  reportIdParamSchema,
};
