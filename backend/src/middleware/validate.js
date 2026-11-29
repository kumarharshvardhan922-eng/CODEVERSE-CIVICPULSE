const { validationError } = require('../utils/errors');

/**
 * Validates req.body, req.query, and req.params against Zod schemas.
 * Stores validated results on req.validated so downstream code uses only vetted data.
 */
function validate({ body, query, params }) {
  return (req, _res, next) => {
    const validated = {};
    const issues = [];

    const check = (schema, value, key) => {
      if (!schema) return;
      const result = schema.safeParse(value);
      if (!result.success) {
        for (const issue of result.error.issues) {
          issues.push({
            location: key,
            field: issue.path.join('.') || key,
            message: issue.message,
          });
        }
      } else {
        validated[key] = result.data;
      }
    };

    check(params, req.params, 'params');
    check(query, req.query, 'query');
    check(body, req.body, 'body');

    if (issues.length > 0) {
      return next(validationError('Request validation failed', issues));
    }

    req.validated = validated;
    return next();
  };
}

module.exports = validate;
