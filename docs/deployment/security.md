# Coherent.js Security Guide

This guide covers the security features built into Coherent.js (the renderer in `@coherent.js/core` and the application layer in `@coherent.js/app`) and what stays your job.

## Table of Contents

- [Rendering and XSS](#rendering-and-xss)
- [Cross-site form posts (CSRF)](#cross-site-form-posts-csrf)
- [Input validation](#input-validation)
- [Request size limits](#request-size-limits)
- [Sessions and login](#sessions-and-login)
- [Error messages](#error-messages)
- [Content Security Policy and headers](#content-security-policy-and-headers)
- [Rate limiting](#rate-limiting)
- [Passwords](#passwords)
- [Database queries](#database-queries)
- [Security testing](#security-testing)

## Rendering and XSS

`@coherent.js/core` escapes by default:

- `text` and every attribute value are HTML-escaped.
- Attribute **names** are validated: a name containing whitespace, quotes, `<`, `>`, `/`, `=` or control characters makes `render()` throw, so spreading request data into props cannot inject an attribute or break out of a tag.
- Function-valued `on*` props render nothing on the server.
- A `javascript:` or `vbscript:` URL in a URL attribute (`href`, `src`, `action`, `formaction`, `xlink:href`, `poster`...) is dropped, so `{ a: { href: userInput } }` cannot run script. A script URL you wrote yourself can be kept with `dangerouslySetInnerContent('javascript:...')`.
- The text of a `<script>` or `<style>` element cannot close the element.

Raw HTML only goes through two explicit doors, `html:` and `dangerouslySetInnerContent()`:

```javascript
import { dangerouslySetInnerContent } from '@coherent.js/core';

{ div: { html: sanitizedHtml } }                                   // raw
{ div: { children: [dangerouslySetInnerContent(sanitizedHtml)] } } // raw
```

Markers from `dangerouslySetInnerContent()` carry a non-enumerable symbol brand. A plain object such as `{ "__html": "<img onerror=...>", "__trusted": true }` — for example from a JSON request body — is never treated as trusted. Only pass HTML you produced or sanitized with a dedicated HTML sanitizer (a regex-based "escape" is not a sanitizer).

### Rendering trees that come from data

When the tree itself comes from outside your code (parsed JSON, a CMS, user input, a language model's output), render it with `untrusted: true`:

```javascript
const tree = JSON.parse(body);
const html = render(tree, { untrusted: true });
```

Text and attribute values are escaped as always, and the render **throws** on anything such a tree could only have been planted with:

- `html:` content, trusted-content markers, function components and function values;
- `on*` attributes, written as strings or otherwise, and `srcdoc`;
- attributes that client-side libraries run as code or bindings: names starting with `@`, `x-`, `v-`, `hx-`, `data-hx-`, `ng-`, `data-ng-` or `data-coherent-`, `data-state`, and namespaced names such as `x-on:click` or `:href` (except `xlink:href`, `xml:lang`, `xml:space` and `xmlns:xlink`);
- URLs other than `http:`, `https:`, `mailto:`, `tel:` or relative ones, in URL attributes and `srcset`;
- tags that run script, load another document or plugin, or rewrite URLs: `script`, `style`, `iframe`, `frame`, `frameset`, `object`, `embed`, `applet`, `base`, `link`, `meta`, `noscript`, `template`, and the SVG animation tags `animate`, `set`, `animateMotion`, `animateTransform`;
- forms: the `form` tag, and the `form`, `formaction`, `formmethod`, `formenctype`, `formtarget` and `formnovalidate` attributes. A form the tree adds posts from the page's own origin, so it passes the cross-site check below: `<form action="/logout" method="post">` behind a "Show more" button would run one of your actions with the visitor's session. A control with `form="..."` joins a form already on the page and adds its own name and value to what that form sends.

When only part of a page is data, such as a model's answer inside your own layout, wrap that part with `untrusted()` instead of rendering it to a string and passing it back through `html:`:

```javascript
import { render, untrusted } from '@coherent.js/core';

render({
  main: {
    children: [{ h1: 'Answer' }, untrusted(answerTree), Footer()],
  },
});
```

The wrapped subtree follows every rule below and the rest of the page doesn't, and the rules can't be turned off from inside it. `renderToStream()` applies them too. The marker carries a symbol brand, so a tree parsed from JSON can't contain one.

Throwing, rather than quietly dropping the offending part, keeps a planted payload from turning into a page that looks right: catch the error and render a fallback. Some markup stays allowed because it is ordinary HTML: `style` attributes, links to any http(s) URL, and form controls that belong to no form. A tree can therefore still show a link to any site, styled as a button. Don't place an untrusted render inside one of your own `<form>` elements, where its inputs would be submitted with it. Validate the tree first if its shape must be constrained too: `validateTree(tree)` from `@coherent.js/core/validate` checks it against core's schema of the tree, and `validate(schema, tree)` against your own.

## Cross-site form posts (CSRF)

A form posted from another site carries the visitor's cookies. `@coherent.js/app` refuses it: on a `POST`, `PUT`, `PATCH` or `DELETE` with a form body (`application/x-www-form-urlencoded`, `multipart/form-data` or `text/plain`), the request's `Origin` header must equal the app's origin, otherwise the answer is 403 and the action does not run. Browsers send `Origin` on every such request, so there is no token to render or check. The session cookie is `SameSite=Lax` by default, a second layer.

Behind a reverse proxy, the URL the app sees may not be the public one. Give the public origin to the check:

```javascript
import { serve } from '@coherent.js/app/node';

serve(app, { port: 3000, origin: 'https://example.com' });
// or createApp({ routes, origin: 'https://example.com' })
```

JSON bodies are not checked this way: a cross-site `fetch()` with `Content-Type: application/json` needs a CORS preflight, which the app does not grant. If you add CORS headers yourself, you take that protection away.

## Input validation

Declare what an action accepts with `input`, a JSON Schema:

```javascript
{
  path: '/signup',
  view: SignupPage,
  input: {
    type: 'object',
    properties: {
      username: { type: 'string', minLength: 3, maxLength: 30, pattern: '^[a-zA-Z0-9_]+$' },
      email: { type: 'string', format: 'email', maxLength: 255 },
      age: { type: 'integer', minimum: 13, maximum: 120 }
    },
    required: ['username', 'email']
  },
  action: async (ctx) => {
    await createUser(ctx.input); // validated, coerced, unknown fields removed
    return redirect('/welcome');
  }
}
```

Form values are coerced to the declared types and fields the schema does not list are stripped, so a client cannot slip `isAdmin=1` into `ctx.input`. Invalid input renders the view again with `ctx.form = { values, errors }` and status 422; the action never sees it. Route `params` are validated the same way before `load` runs. Without `input`, the action receives the raw body: declare a schema for every action.

Checks a schema cannot express (a username already taken) belong in the action: return `fail(409, { errors: { username: 'Already taken' } })`.

## Request size limits

```javascript
createApp({ routes, maxBodySize: 5 * 1024 * 1024 }); // default 1 MiB
```

Larger bodies are answered with 413. A `Content-Length` above the limit is refused before the body is read, and the body is counted while it is read, so a chunked upload without `Content-Length` is capped too. Uploads are held in memory up to that limit: for large files, use a dedicated upload route or direct-to-storage uploads.

## Sessions and login

```javascript
import { createApp, session, auth, requireUser } from '@coherent.js/app';

const app = createApp({
  routes,
  middleware: [
    session({ secret: process.env.SESSION_SECRET, store: redisStore }),
    auth({ findUser: (id) => db.users.find(id) })
  ]
});
```

- `session()` throws without a `secret` of at least 32 characters (`openssl rand -hex 32`). The cookie holds only a random id, HMAC-signed, `HttpOnly`, `SameSite=Lax` and `Secure` on https; the data stays in the store.
- The default `memoryStore()` loses sessions on restart and is not shared between instances. Pass any store with async `get`, `set` and `delete` (Redis, SQL) in production.
- `ctx.login(user)` regenerates the session id, which prevents session fixation. `ctx.logout()` destroys the session.
- `requireUser({ loginPath })` sends anonymous visitors to `/login?next=<path>`. When your login action redirects to `next`, accept only a path on your own site (it starts with `/` and not `//`), or the login page becomes an open redirect.
- Checking the password is your code's job: see [Passwords](#passwords).

## Error messages

Throw `httpError(404)`, `notFound()` or any error from a middleware, `load` or `action`: the app's `error` view renders with `ctx.status`. The message of a 5xx error is never shown to the visitor; the error goes to `onError(error, ctx)` (default `console.error`). Send it to your error tracker there.

## Content Security Policy and headers

The app does not set security headers for you: add them in a middleware, or at the proxy.

```javascript
import { DEFER_SCRIPT_HASH } from '@coherent.js/app';

const securityHeaders = async (ctx, next) => {
  const response = await next();
  response.headers.set('Content-Security-Policy',
    `default-src 'self'; script-src 'self' ${DEFER_SCRIPT_HASH}; object-src 'none'; base-uri 'none'`);
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  return response;
};
```

`ctx.defer()` streams its parts with one constant inline script; `DEFER_SCRIPT_HASH` lets a strict CSP allow that script without `'unsafe-inline'`. Add `Strict-Transport-Security` once the whole site is served over https.

## Rate limiting

There is no built-in rate limiter. Limit at the proxy or the platform (nginx `limit_req`, a CDN or load-balancer rule), or in a middleware backed by a shared store such as Redis when you run several instances. Limit login and signup routes more strictly than the rest. Behind a proxy, key the limit on the client address the proxy reports, not on the proxy's own address.

## Passwords

Store a slow, salted hash: Node's built-in `crypto.scrypt`, or argon2 or bcrypt from npm.

```javascript
import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':').map((part) => Buffer.from(part, 'hex'));
  const candidate = await scryptAsync(password, salt, hash.length);
  return timingSafeEqual(candidate, hash);
}
```

Length matters more than character classes: ask for at least 12 characters, and reject passwords known from breaches.

## Database queries

Coherent.js has no database layer (see [Bring your own database](../data/bring-your-own-database.md)). Whatever client you use, pass values as bound parameters (`$1`, `?`), never by building SQL strings from request data, and check the type of every value that comes from `ctx.input` or `ctx.params` before it reaches a query builder that reads objects as operators.

## Security testing

`createAppClient` from `@coherent.js/app/testing` calls `app.fetch` directly, with no server and no port:

```javascript
import { describe, it, expect } from 'vitest';
import { render } from '@coherent.js/core';
import { createAppClient } from '@coherent.js/app/testing';
import { app } from '../src/app.js';

const client = createAppClient(app);

describe('security', () => {
  it('refuses cross-site form posts', async () => {
    const res = await app.fetch(new Request('http://localhost/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://evil.example' },
      body: 'username=mallory'
    }));
    expect(res.status).toBe(403);
  });

  it('rejects invalid input', async () => {
    const res = await client.post('/signup', { username: '<b>', email: 'nope' });
    expect(res.status).toBe(422);
  });

  it('escapes user content in pages', () => {
    const html = render({ p: { text: '<script>alert(1)</script>' } });
    expect(html).not.toContain('<script>');
  });
});
```

## Conclusion

Security is a shared responsibility. Keep dependencies updated, keep secrets out of code, give the app its public `origin` behind a proxy, declare an `input` schema for every action, and let the renderer escape output. To report a vulnerability, see the project's [security policy](../../SECURITY.md).
