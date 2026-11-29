/**
 * Send a standardized success JSON response.
 */
export const sendSuccess = (res, { statusCode = 200, message = 'Operation successful', data = {} } = {}) => {
  return res.status(statusCode).json({
    success: true,
    message,
    data,
  });
};

/**
 * Send a standardized error JSON response.
 */
export const sendError = (
  res,
  { statusCode = 500, message = 'Internal server error', code = 'INTERNAL_ERROR', details = undefined } = {},
) => {
  const payload = {
    success: false,
    message,
    code,
  };

  if (details !== undefined) {
    payload.details = details;
  }

  return res.status(statusCode).json(payload);
};
