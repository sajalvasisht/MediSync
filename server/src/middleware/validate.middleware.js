import { ApiError } from '../utils/ApiError.js';

/**
 * Validate request body, query, and params against Zod schemas before reaching controllers.
 */
export const validate = (schemas = {}) => {
  return (req, _res, next) => {
    const targets = ['params', 'query', 'body'];
    const issues = [];

    for (const target of targets) {
      const schema = schemas[target];
      if (!schema) continue;

      const result = schema.safeParse(req[target]);
      if (!result.success) {
        for (const issue of result.error.issues) {
          issues.push({
            location: target,
            path: issue.path.join('.'),
            message: issue.message,
          });
        }
      } else {
        req[target] = result.data;
      }
    }

    if (issues.length > 0) {
      return next(new ApiError(400, 'Request validation failed', 'VALIDATION_ERROR', issues));
    }

    return next();
  };
};
