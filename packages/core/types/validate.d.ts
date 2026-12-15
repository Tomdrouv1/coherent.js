/**
 * JSON Schema validation: `@coherent.js/core/validate`. The same validator
 * `@coherent.js/app` uses for route input and manifests.
 */

/** One failed check. `field` is a dotted path (`items[0].name`), '' for the value itself. */
export interface ValidationIssue {
  field: string;
  message: string;
  /** The schema keyword that failed: `required`, `type`, `anyOf`, ... */
  rule: string;
}

export interface ValidateOptions {
  /** Stop at the first error. */
  abortEarly?: boolean;
  /** Drop object keys the schema doesn't list. */
  stripUnknown?: boolean;
  /** Set false to refuse object keys the schema doesn't list. */
  allowUnknown?: boolean;
  /** Turn strings into the numbers and booleans the schema asks for (form input). */
  coerceTypes?: boolean;
  /** Passed to `custom` validators as their fourth argument. */
  context?: unknown;
}

export interface ValidateResult<T = unknown> {
  valid: boolean;
  errors: ValidationIssue[];
  /** The value with defaults, trimming, transforms and coercion applied. */
  data: T;
}

/** Validate a value against a JSON Schema (or a field map). */
export function validate<T = unknown>(
  schema: object,
  value: unknown,
  options?: ValidateOptions
): ValidateResult<T>;

/**
 * Check a tree that is data (a model's answer, parsed JSON) against
 * `@coherent.js/core/schema.json`. Validation is not sanitization: render
 * it with `untrusted()` or `render(tree, { untrusted: true })` as well.
 */
export function validateTree(
  tree: unknown,
  options?: Pick<ValidateOptions, 'abortEarly'>
): { valid: boolean; errors: ValidationIssue[] };
