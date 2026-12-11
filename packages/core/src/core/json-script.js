/** Characters that could end or confuse the HTML parser inside a `<script>`. */
const SCRIPT_UNSAFE = /[<>&\u2028\u2029]/g;

const SCRIPT_ESCAPES = {
  '<': '\\u003c',
  '>': '\\u003e',
  '&': '\\u0026',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
};

/**
 * A `<script>` node holding JSON: structured data for search engines
 * (`application/ld+json`, the default) or data for the page's own scripts
 * (`application/json`).
 *
 * `<`, `>`, `&`, U+2028 and U+2029 are written as `\uXXXX` escapes. The data
 * parses the same, but no value can end the element (`</script>`) or move the
 * HTML parser into the double-escaped state (`<!--<script>`), which the
 * renderer's own script guard does not cover.
 *
 * @param {unknown} data - anything JSON.stringify accepts
 * @param {{ type?: string }} [options]
 * @returns {{ script: { type: string, text: string } }}
 */
export function jsonScript(data, { type = 'application/ld+json' } = {}) {
  const json = JSON.stringify(data);
  if (json === undefined) {
    throw new TypeError('jsonScript(): data must be JSON-serializable');
  }
  return {
    script: {
      type,
      text: json.replace(SCRIPT_UNSAFE, (char) => SCRIPT_ESCAPES[char]),
    },
  };
}
