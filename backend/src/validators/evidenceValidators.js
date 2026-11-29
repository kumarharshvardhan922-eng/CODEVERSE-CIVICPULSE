const { z } = require('zod');
const { EVIDENCE_TYPES } = require('../models/Evidence');

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

const evidenceUploadBodySchema = z.object({
  evidenceType: z.enum(EVIDENCE_TYPES).default('BEFORE'),
});

const evidenceIdParamSchema = z.object({
  id: z.string().regex(OBJECT_ID_REGEX, 'Invalid evidence id format'),
});

module.exports = {
  evidenceUploadBodySchema,
  evidenceIdParamSchema,
};
