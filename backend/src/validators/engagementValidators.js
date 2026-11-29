const { z } = require('zod');

const createCommentSchema = z.object({
  body: z
    .string({ required_error: 'Comment body is required' })
    .trim()
    .min(1, 'Comment body must be between 1 and 1000 characters')
    .max(1000, 'Comment body must be between 1 and 1000 characters'),
});

const listCommentsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  page: z.coerce.number().int().min(1).default(1),
});

module.exports = {
  createCommentSchema,
  listCommentsQuerySchema,
};
