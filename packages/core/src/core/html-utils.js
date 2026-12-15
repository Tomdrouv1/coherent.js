/**
 * HTML-specific utility functions
 */

const HTML_ESCAPE_TEST = /[&<>"']/;
const HTML_ESCAPE = /[&<>"']/g;
const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(text) {
  if (typeof text !== 'string') return text;
  // Most text needs no escaping: return it without allocating.
  if (!HTML_ESCAPE_TEST.test(text)) return text;
  return text.replace(HTML_ESCAPE, (ch) => HTML_ESCAPES[ch]);
}

/**
 * Brand for trusted-content markers. A symbol can't come out of JSON.parse,
 * so request data can't forge a marker the way `{ "__trusted": true,
 * "__html": "<img onerror=...>" }` could when the check read plain keys.
 * Symbol.for (not a module-private symbol) keeps markers valid across two
 * loaded copies of core, e.g. the ESM and CJS builds.
 */
const TRUSTED_CONTENT = Symbol.for('coherent.js.trustedContent');

/**
 * Create a trusted-content marker. Use `dangerouslySetInnerContent()`.
 *
 * @param {string} content - Markup to emit verbatim
 * @returns {{__html: string, __trusted: true}} Frozen marker
 */
export function createTrustedContent(content) {
  const marker = { __html: String(content), __trusted: true };
  // Non-enumerable, so spreading or merging a marker into another object
  // doesn't carry the brand along.
  Object.defineProperty(marker, TRUSTED_CONTENT, { value: true });
  return Object.freeze(marker);
}

/**
 * Brand for untrusted-subtree markers, a symbol for the same reasons as
 * TRUSTED_CONTENT: JSON can't forge one.
 */
const UNTRUSTED_TREE = Symbol.for('coherent.js.untrustedTree');

/**
 * Wrap a tree that is data (a model's answer, user input, JSON) so that it
 * renders with the rules of `render(tree, { untrusted: true })` inside an
 * otherwise trusted tree. Use `untrusted()`.
 *
 * The tree is kept in a non-enumerable property: an enumerable `tree` key
 * would read as a `<tree>` element to code that walks element keys.
 *
 * @param {*} tree - The untrusted subtree
 * @returns {Readonly<{tree: *}>} Frozen marker
 */
export function createUntrustedTree(tree) {
  const marker = {};
  Object.defineProperty(marker, 'tree', { value: tree });
  Object.defineProperty(marker, UNTRUSTED_TREE, { value: true });
  return Object.freeze(marker);
}

/**
 * Detect a subtree wrapped with `untrusted()`.
 *
 * @param {*} value - Candidate value
 * @returns {boolean} True when the value is an untrusted-subtree marker
 */
export function isUntrustedTree(value) {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    value[UNTRUSTED_TREE] === true
  );
}

/**
 * Detect content marked trusted by `dangerouslySetInnerContent()`.
 * Such values are emitted verbatim instead of being escaped.
 *
 * @param {*} value - Candidate value
 * @returns {boolean} True when the value is a trusted-content marker
 */
export function isTrustedContent(value) {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    value[TRUSTED_CONTENT] === true &&
    typeof value.__html === 'string'
  );
}

/**
 * Attributes whose value the browser loads or navigates to as a URL.
 * `javascript:` in any of them runs script (`<a href>`, `<form action>`,
 * `<button formaction>`, `<iframe src>`, SVG `xlink:href`...).
 */
const URL_ATTRIBUTES = new Set([
  'href',
  'src',
  'action',
  'formaction',
  'xlink:href',
  'poster',
  'cite',
  'background',
  'data',
  'codebase',
  'manifest',
  'ping',
  'longdesc',
  'lowsrc',
  'dynsrc',
]);

/** Schemes that run script when navigated to. */
const SCRIPT_SCHEMES = new Set(['javascript', 'vbscript']);

/** Schemes an untrusted tree may link to. No scheme (relative URL) is fine. */
const UNTRUSTED_URL_SCHEMES = new Set(['http', 'https', 'mailto', 'tel']);

/**
 * Tags an untrusted tree may not contain: they run script, load other
 * documents or plugins, change how the page resolves URLs, animate an
 * attribute (SVG `<set attributeName="href" to="javascript:...">`), or
 * submit to the page's own origin: a same-origin `<form action="/logout"
 * method="post">` passes an Origin-based CSRF check.
 */
const UNTRUSTED_FORBIDDEN_TAGS = new Set([
  'form',
  'script',
  'style',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'base',
  'link',
  'meta',
  'noscript',
  'template',
  'animate',
  'set',
  'animatemotion',
  'animatetransform',
  'handler',
  'listener',
]);

/**
 * The scheme of a URL as a browser reads it, lowercased, or null for a
 * relative URL. The URL parser drops tabs and newlines anywhere and
 * leading controls and spaces, so `"\n java\tscript:"` is `javascript`.
 *
 * @param {*} value - Attribute value
 * @returns {string|null} Scheme without the colon
 */
export function urlScheme(value) {
  const cleaned = String(value)
    .replace(/[\t\n\r]/g, '')
    .replace(/^[\u0000- ]+/, '');
  const match = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(cleaned);
  return match ? match[1].toLowerCase() : null;
}

/**
 * Whether an attribute holds a URL that runs script (`javascript:`,
 * `vbscript:`). Such values are dropped by every render.
 *
 * @param {string} attributeName - Attribute name as emitted
 * @param {*} value - Attribute value
 * @returns {boolean}
 */
export function isScriptUrlAttribute(attributeName, value) {
  return (
    URL_ATTRIBUTES.has(attributeName.toLowerCase()) &&
    SCRIPT_SCHEMES.has(urlScheme(value))
  );
}

/**
 * Throw unless a tag may appear in an untrusted tree.
 *
 * @param {string} tagName - Tag name
 */
export function assertUntrustedTag(tagName) {
  if (UNTRUSTED_FORBIDDEN_TAGS.has(String(tagName).toLowerCase())) {
    throw new Error(
      `Untrusted render: <${tagName}> is not allowed in an untrusted tree`
    );
  }
}

/**
 * Throw unless an attribute may appear in an untrusted tree: no event
 * handler, no function or trusted-content value, and URLs limited to
 * http(s), mailto, tel or relative.
 */
// Attributes that client-side libraries read as code or as bindings: Alpine
// (x-*, @event, :prop), Vue (v-*), htmx (hx-*, data-hx-*), Angular (ng-*),
// and Coherent's own client (data-coherent-* handler ids, data-state
// hydration state). A planted tree could run script or hijack a registered
// handler through them on a page that loads one of these.
const DIRECTIVE_PREFIXES = [
  'x-',
  'v-',
  'hx-',
  'data-hx-',
  'ng-',
  'data-ng-',
  'data-coherent-',
];
// Namespaced attributes that are plain markup. xlink:href goes through the
// URL check like href.
const SAFE_NAMESPACED_ATTRIBUTES = new Set([
  'xlink:href',
  'xml:lang',
  'xml:space',
  'xmlns:xlink',
]);

// A control outside any form still joins the page's form named by `form`,
// adding its name and value to that form's submission, and `formaction` &
// co. send that form somewhere else.
const FORM_OWNER_ATTRIBUTES = new Set([
  'form',
  'formaction',
  'formmethod',
  'formenctype',
  'formtarget',
  'formnovalidate',
]);

function isDirectiveAttribute(name) {
  if (name === 'data-state' || name.startsWith('@')) return true;
  if (name.includes(':') && !SAFE_NAMESPACED_ATTRIBUTES.has(name)) return true;
  return DIRECTIVE_PREFIXES.some((prefix) => name.startsWith(prefix));
}

function assertUntrustedAttribute(attributeName, value) {
  const name = attributeName.toLowerCase();
  if (name.startsWith('on')) {
    throw new Error(
      `Untrusted render: event handler attribute "${attributeName}" is not allowed`
    );
  }
  if (isDirectiveAttribute(name)) {
    throw new Error(
      `Untrusted render: directive attribute "${attributeName}" is not allowed (client-side libraries run it as code)`
    );
  }
  if (typeof value === 'function') {
    throw new Error(
      `Untrusted render: function value for "${attributeName}" is not allowed`
    );
  }
  if (isTrustedContent(value)) {
    throw new Error(
      `Untrusted render: trusted content for "${attributeName}" is not allowed`
    );
  }
  if (name === 'srcdoc') {
    throw new Error('Untrusted render: "srcdoc" is not allowed');
  }
  if (FORM_OWNER_ATTRIBUTES.has(name)) {
    throw new Error(
      `Untrusted render: "${attributeName}" is not allowed (it submits or joins one of the page's forms)`
    );
  }
  const urls = URL_ATTRIBUTES.has(name)
    ? [value]
    : name === 'srcset' || name === 'imagesrcset'
      ? String(value)
          .split(',')
          .map((candidate) => candidate.trim().split(/\s+/)[0])
      : [];
  for (const url of urls) {
    if (url === null || url === undefined || url === false) continue;
    const scheme = urlScheme(url);
    if (scheme !== null && !UNTRUSTED_URL_SCHEMES.has(scheme)) {
      throw new Error(
        `Untrusted render: "${scheme}:" URL in "${attributeName}" is not allowed (only http, https, mailto, tel and relative URLs)`
      );
    }
  }
}

let warnedScriptUrl = false;
function warnScriptUrl(attributeName) {
  if (
    warnedScriptUrl ||
    typeof process === 'undefined' ||
    !process.env ||
    process.env.NODE_ENV === 'production'
  ) {
    return;
  }
  warnedScriptUrl = true;
  console.warn(
    `[Coherent.js] Dropped a javascript:/vbscript: URL in "${attributeName}". ` +
      'Attach behaviour with a function handler (onclick: () => ...) instead, ' +
      'or wrap a URL you wrote yourself in dangerouslySetInnerContent().'
  );
}

/**
 * Characters the HTML spec forbids in attribute names, plus whitespace and
 * controls. Everything else is allowed: data-*, aria-*, x-on:click, @click,
 * :class, xlink:href.
 */
const INVALID_ATTRIBUTE_NAME = /[\s"'<>/=\u0000-\u001F\u007F-\u009F]/;

/**
 * Check that a string can be emitted as an attribute name as-is.
 *
 * @param {string} name - Attribute name
 * @returns {boolean} True when the name can't break out of the tag
 */
export function isValidAttributeName(name) {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    !INVALID_ATTRIBUTE_NAME.test(name)
  );
}

export function unescapeHtml(text) {
  if (typeof text !== 'string') return text;

  return text
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

export function isVoidElement(tagName) {
  // Ensure tagName is a string before processing
  if (typeof tagName !== 'string') {
    return false;
  }

  // The module-level set below (this allocated a new Set on every call).
  return voidElements.has(tagName) || voidElements.has(tagName.toLowerCase());
}

/**
 * Enumerated attributes whose "false" is meaningful and must be written out
 * (a bare or missing attribute means something else).
 */
const ENUMERATED_BOOLEAN_ATTRIBUTES = new Set([
  'spellcheck',
  'draggable',
  'contenteditable',
]);

/**
 * Normalize a class value: strings as-is, arrays flattened with falsy
 * entries dropped, objects as the keys whose values are truthy (clsx-style).
 */
function normalizeClassValue(value) {
  if (Array.isArray(value)) {
    return value.map(normalizeClassValue).filter(Boolean).join(' ');
  }
  if (value && typeof value === 'object') {
    return Object.keys(value)
      .filter((name) => value[name])
      .join(' ');
  }
  if (value === null || value === undefined || value === false) return '';
  return String(value);
}

/**
 * Serialize props into an HTML attribute string.
 *
 * @param {Object} props - Element props
 * @param {Set<string>} [skip] - Prop names not rendered as attributes
 * @returns {string} Attributes separated by spaces
 */
/**
 * Call a function-valued attribute. A throwing one renders as ''.
 */
function callAttribute(key, value) {
  try {
    return value();
  } catch (_error) {
    console.warn(`Error executing function for attribute '${key}':`, {
      error: _error.message,
      stack: _error.stack,
      attributeKey: key,
    });
    return '';
  }
}

/** Prop names written under another attribute name. */
const ATTRIBUTE_NAMES = {
  className: 'class',
  // Written as is, browsers read `htmlFor` as an unknown `htmlfor`
  // attribute: the label was not associated with its control.
  htmlFor: 'for',
};

/**
 * Serialize a style object. Null, undefined and false values are left out
 * (`{ color: active && 'red' }` rendered "color: false"); custom properties
 * keep their case, since `--mainColor` and `--main-color` are different
 * properties.
 */
function styleToCss(style) {
  return Object.entries(style)
    .filter(([, val]) => val !== null && val !== undefined && val !== false)
    .map(([prop, val]) => {
      const name = prop.startsWith('--')
        ? prop
        : prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
      return `${name}: ${val}`;
    })
    .join('; ');
}

/**
 * Serialize element props as an attribute string.
 *
 * @param {Object} props - Element props
 * @param {Set<string>} [skip] - Prop names that are not attributes
 * @param {boolean} [untrusted=false] - Apply the untrusted-tree rules
 *   (see render's `untrusted` option): throw on event handlers, functions,
 *   trusted content and non-http(s)/mailto/tel URLs
 * @returns {string}
 */
export function formatAttributes(props, skip, untrusted = false) {
  // `class` and `className` together used to produce two class attributes.
  // Function values are called first: they were joined as source code.
  if (props && props.class !== undefined && props.className !== undefined) {
    const { className, ...rest } = props;
    const resolve = (key, value) =>
      normalizeClassValue(
        typeof value === 'function' ? callAttribute(key, value) : value
      );
    props = {
      ...rest,
      class: [resolve('class', props.class), resolve('className', className)]
        .filter(Boolean)
        .join(' '),
    };
  }

  let formatted = '';
  for (const key in props) {
    if (
      Object.prototype.hasOwnProperty.call(props, key) &&
      !(skip && skip.has(key))
    ) {
      let value = props[key];

      const attributeName = ATTRIBUTE_NAMES[key] ?? key;

      // Names are emitted unescaped: `{ 'onmouseover="alert(1)" x': 'y' }`
      // used to render a live handler, and a key containing `>` ended the tag.
      if (!isValidAttributeName(attributeName)) {
        throw new Error(
          `Invalid attribute name ${JSON.stringify(key)}: attribute names cannot contain whitespace, quotes, '<', '>', '/', '=' or control characters`
        );
      }

      if (untrusted) assertUntrustedAttribute(attributeName, value);

      // Function values: event handlers render nothing. The client's
      // hydrate() re-attaches them from the component tree; the server has
      // no way to ship a closure. They used to be stored in a process-wide
      // __coherentActionRegistry under a Date.now()+Math.random() id that
      // nothing ever read: every render leaked its handlers (and whatever
      // request data they closed over) and produced different HTML.
      if (typeof value === 'function') {
        if (attributeName.startsWith('on')) {
          continue;
        } else {
          // For other function attributes, call them to get the value
          value = callAttribute(key, value);
        }
      }

      // A value marked by dangerouslySetInnerContent() is the author's own
      // and skips the URL check below. It is still escaped: it is an
      // attribute value, not markup.
      if (isTrustedContent(value)) {
        formatted += ` ${attributeName}="${escapeHtml(value.__html)}"`;
        continue;
      }

      // javascript:/vbscript: URLs run script when clicked or loaded. They
      // used to be emitted as given, so `href: userInput` was an XSS.
      // Cheap test first: this runs for every attribute of every element.
      if (
        (typeof value === 'string' ||
          (typeof value === 'object' && value !== null)) &&
        String(value).includes(':') &&
        isScriptUrlAttribute(attributeName, value)
      ) {
        warnScriptUrl(attributeName);
        continue;
      }

      if (
        attributeName === 'class' &&
        typeof value === 'object' &&
        value !== null
      ) {
        // ['a', cond && 'b'] or { a: true, b: false } — was "a,b" / "[object Object]"
        value = normalizeClassValue(value);
      }

      if (
        typeof value === 'boolean' &&
        (attributeName.startsWith('aria-') ||
          ENUMERATED_BOOLEAN_ATTRIBUTES.has(attributeName.toLowerCase()))
      ) {
        // aria-hidden="false", spellcheck="false": false is a value here, not absence
        value = String(value);
      }

      // Handle style objects by converting to CSS string
      if (
        attributeName === 'style' &&
        typeof value === 'object' &&
        value !== null
      ) {
        const cssString = styleToCss(value);
        if (cssString)
          formatted += ` ${attributeName}="${escapeHtml(cssString)}"`;
      } else if (value === true) {
        formatted += ` ${attributeName}`;
      } else if (value !== false && value !== null && value !== undefined) {
        formatted += ` ${attributeName}="${escapeHtml(String(value))}"`;
      }
    }
  }
  return formatted.trim();
}

/**
 * Remove HTML comments.
 *
 * Scans with indexOf rather than /<!--[\s\S]*?-->/g. The lazy quantifier in
 * that pattern restarts at every position when no terminator follows, so a
 * run of unclosed `<!--` cost O(n^2) — 20,000 of them took 307ms. It also
 * left an unterminated comment in the output, `<!--` and all.
 *
 * An unterminated comment consumes the rest of the input, which is how the
 * HTML spec has parsers treat one.
 *
 * @param {string} html - Markup to strip comments from
 * @returns {string} Markup with comments removed
 */
function stripComments(html) {
  let out = '';
  let cursor = 0;

  for (;;) {
    const start = html.indexOf('<!--', cursor);
    if (start === -1) return out + html.slice(cursor);

    out += html.slice(cursor, start);

    const end = html.indexOf('-->', start + 4);
    if (end === -1) return out;

    cursor = end + 3;
  }
}

/**
 * Whether `html` ends inside a comment, or with the `>` that closes one
 * (the same scan as stripComments).
 */
function endsInComment(html) {
  let cursor = 0;
  for (;;) {
    const start = html.indexOf('<!--', cursor);
    if (start === -1) return false;
    const end = html.indexOf('-->', start + 4);
    if (end === -1 || end + 3 === html.length) return true;
    cursor = end + 3;
  }
}

/**
 * Incremental minifyHtml() for streamed markup: the concatenation of what
 * `push()` and `end()` return equals minifyHtml() of the concatenated input.
 *
 * Input is held back until a `>` that minification keeps (not inside or
 * closing a comment), and output is cut right after it. No whitespace run or
 * comment then spans a cut, and the next piece is minified with that `>` in
 * front, so a `>`, whitespace, `<` sequence across the cut collapses as it
 * does in the whole document.
 *
 * @returns {{ push(chunk: string): string, end(): string }}
 */
export function createStreamMinifier() {
  let pending = '';
  let started = false;

  const minifyPiece = (text, last) => {
    let out = stripComments(started ? `>${text}` : text)
      .replace(/\s+/g, ' ')
      .replace(/>\s+</g, '><');
    if (started) {
      out = out.slice(1);
    } else {
      out = out.trimStart();
    }
    if (last) out = out.trimEnd();
    started = true;
    return out;
  };

  return {
    push(chunk) {
      pending += chunk;
      let cut = pending.lastIndexOf('>');
      while (cut !== -1 && endsInComment(pending.slice(0, cut + 1))) {
        cut = cut === 0 ? -1 : pending.lastIndexOf('>', cut - 1);
      }
      if (cut === -1) return '';

      const head = pending.slice(0, cut + 1);
      pending = pending.slice(cut + 1);
      return minifyPiece(head, false);
    },
    end() {
      const rest = pending;
      pending = '';
      return rest || !started ? minifyPiece(rest, true) : '';
    },
  };
}

export function minifyHtml(html, options = {}) {
  if (!options.minify) return html;

  return (
    stripComments(html)
      // Remove extra whitespace
      .replace(/\s+/g, ' ')
      // Remove whitespace around tags
      .replace(/>\s+</g, '><')
      // Remove leading/trailing whitespace
      .trim()
  );
}

/**
 * HTML Void Elements - elements that cannot have children
 * These elements are self-closing and don't need closing tags
 */
export const voidElements = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);
