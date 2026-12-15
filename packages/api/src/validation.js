/**
 * API Validation for Coherent.js: request middleware around the JSON Schema
 * validator of `@coherent.js/core/validate` (schema shapes and keywords are
 * documented there).
 */

import { validate } from '@coherent.js/core/validate';
import { ValidationError } from './errors.js';

/**
 * Validate data against a schema
 * @param {Object} schema - JSON-Schema-style schema, or a field map
 * @param {any} data - Data to validate
 * @param {Object} [options] - abortEarly, stripUnknown, allowUnknown, coerceTypes, context
 * @returns {{ valid: boolean, errors: Array<{field: string, message: string, rule: string}>, data: any }}
 */
function validateAgainstSchema(schema, data, options = {}) {
  return validate(schema, data, options);
}

/**
 * Validate a single field. Error fields are prefixed with `fieldName`.
 * @param {Object} schema - Field schema
 * @param {any} value - Field value
 * @param {string} [fieldName] - Field name
 * @returns {{ valid: boolean, errors: Array<{field: string, message: string, rule: string}>, value: any }}
 */
function validateField(schema, value, fieldName) {
  const result = validate(schema, value);
  const errors = result.errors.map((error) => ({
    ...error,
    field: prefixField(fieldName, error.field),
  }));
  return { valid: result.valid, errors, value: result.data };
}

/** @private */
function prefixField(fieldName, field) {
  if (!fieldName) return field;
  if (!field) return fieldName;
  return field.startsWith('[')
    ? `${fieldName}${field}`
    : `${fieldName}.${field}`;
}

/**
 * Build a validation middleware for one request property.
 * @private
 */
function validationMiddleware(schema, property, defaults, options) {
  const settings = { ...defaults, ...options };
  return (req, res, next) => {
    const data = req[property] || {};
    const result = validateAgainstSchema(schema, data, settings);

    if (!result.valid) {
      throw new ValidationError(result.errors);
    }

    req[property] = result.data;
    if (typeof next === 'function') next();
  };
}

/**
 * Create validation middleware
 *
 * Throws a `ValidationError` (400, with `details.errors`) for an invalid body;
 * on success replaces `req.body` with the validated data (defaults applied)
 * and calls `next()`.
 *
 * @param {Object} schema - JSON Schema or field map for validation
 * @param {Object} [options] - Validation options
 * @returns {Function} Middleware function
 */
function withValidation(schema, options) {
  return validationMiddleware(schema, 'body', {}, options);
}

/**
 * Validate query parameters
 *
 * Query strings are text, so `number`, `integer` and `boolean` fields are
 * converted before they are checked.
 *
 * @param {Object} schema - JSON Schema or field map for query parameters
 * @param {Object} [options] - Validation options
 * @returns {Function} Middleware function
 */
function withQueryValidation(schema, options) {
  return validationMiddleware(schema, 'query', { coerceTypes: true }, options);
}

/**
 * Validate path parameters
 *
 * Path parameters are text, so `number`, `integer` and `boolean` fields are
 * converted before they are checked.
 *
 * @param {Object} schema - JSON Schema or field map for path parameters
 * @param {Object} [options] - Validation options
 * @returns {Function} Middleware function
 */
function withParamsValidation(schema, options) {
  return validationMiddleware(schema, 'params', { coerceTypes: true }, options);
}

// Export validation utilities
export {
  validateAgainstSchema,
  validateField,
  withValidation,
  withQueryValidation,
  withParamsValidation,
};
