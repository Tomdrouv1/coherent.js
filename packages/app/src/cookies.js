/**
 * Reading and writing cookies outside session(): a language choice, a
 * dismissed banner. Values are URI-encoded, so any string round-trips.
 */

/** RFC 6265 token: what a cookie name may contain. */
const NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

const SAME_SITE = new Set(['Lax', 'Strict', 'None']);

/**
 * The value of a cookie the request carries, or null.
 *
 * @param {Request} request
 * @param {string} name
 * @returns {string | null}
 */
export function getCookie(request, name) {
  const raw = readCookie(request, name);
  if (raw === null) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * The raw (still encoded) value of a cookie, or null. session() reads its
 * signed value with it.
 *
 * @param {Request} request
 * @param {string} name
 * @returns {string | null}
 */
export function readCookie(request, name) {
  const header = request.headers.get('cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

/**
 * Add a cookie to the response. Defaults are the safe ones: HttpOnly,
 * SameSite=Lax, Path=/, and Secure when the request came over https.
 *
 * @param {{ url: URL, headers: Headers }} ctx
 * @param {string} name
 * @param {string} value
 * @param {object} [options]
 * @param {number} [options.maxAge] - seconds; omitted, the cookie ends with
 *   the browser session
 * @param {string} [options.path='/']
 * @param {string} [options.domain]
 * @param {boolean} [options.httpOnly=true]
 * @param {boolean} [options.secure] - default: true on https URLs
 * @param {'Lax' | 'Strict' | 'None'} [options.sameSite='Lax']
 */
export function setCookie(ctx, name, value, options = {}) {
  ctx.headers.append(
    'set-cookie',
    serializeCookie(name, encodeURIComponent(String(value)), {
      ...options,
      secure: options.secure ?? ctx.url.protocol === 'https:',
    })
  );
}

/**
 * Remove a cookie: the same name, path and domain, expired.
 *
 * @param {{ url: URL, headers: Headers }} ctx
 * @param {string} name
 * @param {{ path?: string, domain?: string }} [options]
 */
export function deleteCookie(ctx, name, { path, domain } = {}) {
  setCookie(ctx, name, '', { path, domain, maxAge: 0 });
}

/**
 * A Set-Cookie value. `value` is written as is: encode it first.
 *
 * @param {string} name
 * @param {string} value
 * @param {object} options - as setCookie(), `secure` resolved
 * @returns {string}
 */
export function serializeCookie(
  name,
  value,
  {
    maxAge,
    path = '/',
    domain,
    httpOnly = true,
    secure = false,
    sameSite = 'Lax',
  } = {}
) {
  if (!NAME.test(name)) {
    throw new TypeError(`setCookie(): invalid cookie name "${name}"`);
  }
  if (!SAME_SITE.has(sameSite)) {
    throw new TypeError(
      `setCookie(): sameSite must be 'Lax', 'Strict' or 'None', got ${sameSite}`
    );
  }
  // Browsers drop a SameSite=None cookie that is not Secure.
  if (sameSite === 'None' && !secure) {
    throw new TypeError("setCookie(): sameSite 'None' needs secure: true");
  }
  if (maxAge !== undefined && !Number.isInteger(maxAge)) {
    throw new TypeError(
      'setCookie(): maxAge must be a whole number of seconds'
    );
  }
  for (const [key, text] of [
    ['path', path],
    ['domain', domain],
  ]) {
    if (text !== undefined && /[;\r\n]/.test(text)) {
      throw new TypeError(
        `setCookie(): ${key} must not contain ";" or a newline`
      );
    }
  }
  return [
    `${name}=${value}`,
    path && `Path=${path}`,
    domain && `Domain=${domain}`,
    maxAge !== undefined && `Max-Age=${maxAge}`,
    httpOnly && 'HttpOnly',
    secure && 'Secure',
    `SameSite=${sameSite}`,
  ]
    .filter(Boolean)
    .join('; ');
}
