# @coherent.js/devtools

## 2.2.0

### Patch Changes

- e1ca163: Deprecate the parts of `@coherent.js/core` that leave the package in 3.0.
  
  Core 3.0 keeps fourteen exports: `render`, `renderToStream`, `Island`, `escapeHtml`, `dangerouslySetInnerContent`, `isTrustedContent`, `memo`, `createErrorBoundary`, `validateComponent`, `VERSION`, and the partial-update helpers `partial`, `isPartialRequest`, `renderPartialStream` and `PARTIAL_HEADER`. The other 77 exports and the default export now emit a `DeprecationWarning` (code `COHERENT_DEP_V3`) on first use, once per export and per process, naming the replacement. Behaviour is unchanged. `node --no-deprecation` silences the warnings, `--throw-deprecation` makes them fatal, and the types mark each one `@deprecated`.
  
  The integrations and dev tools no longer trigger these warnings on behalf of their users, and `coherent generate component` / `coherent generate page` now emit plain functions instead of `createComponent()`.

## 2.1.1

### Patch Changes

- All `@coherent.js/*` packages now share one version and are always released together. They had drifted apart on npm (core and most packages at 2.0.0, api and tooling at 2.0.1, cli and database at 2.1.0); from 2.1.1 on, install the same version of every package you use.

## 2.0.0

### Major Changes

- 490a4e2: Coherent.js 2.0: the fixes from a full audit of the framework, several of which change behavior callers rely on.
  
  The most likely to need changes in an application:
  
  - Component errors propagate out of `render()` (pass `onError` to replace a failing component).
  - On Node, `provideContext()` throws outside `runWithContext()`: a value provided outside it leaked into the next request on the same connection.
  - Framework adapters no longer render every response as HTML: use `res.coherent()` / `reply.coherent()` / `ctx.coherent()`, or `autoRender: true`.
  - The api requires a JWT secret, and rate limiting keys on the socket address unless `trustProxy` is set.
  - `Model.create()` applies `fillable` / `guarded`.
  - The render cache is opt-in (`enableCache: true`).
  
  `docs/migration/upgrading-from-1.1.md` lists every behavior change with what to do about it; each package's CHANGELOG has the full list of fixes.

### Minor Changes

- 2a96153: Make `DevTools` safe to construct and stop it hijacking the process.
  
  **Behavior change:**
  
  - `createDevTools()` with no arguments no longer throws, and
    `createDevTools(coherent)` with the core module namespace
    (`import * as coherent from '@coherent.js/core'`) no longer throws
    "Cannot assign to read only property 'render'". DevTools no longer
    monkey-patches `render`/`createComponent` on the instance: render through
    `devtools.render(component, context?, options?)` and
    `devtools.createComponent(config)`, which record timings, warnings and
    registrations. The constructor takes a second `options` argument
    (`enabled`, `maxEntries`, `captureConsoleErrors`,
    `trackUnhandledRejections`, `hotReloadUrl`, `globalHelpers`).
  - No `unhandledRejection` listener is installed by default. With
    `trackUnhandledRejections: true` the rejection is recorded and then rethrown
    (unless another listener handles it), so the process still crashes as it
    would without DevTools. `reject(undefined)` no longer crashes inside the
    handler.
  - The `SIGINT` handler that printed a summary and called `process.exit()` is
    gone; call `devtools.printDevSummary()` yourself.
  - `warnings` and `errors` keep at most `maxEntries` (default 100) entries.
  - In the browser, `?dev=true` no longer enables DevTools on a non-localhost
    host; pass `{ enabled: true }` explicitly.
  - The hot-reload WebSocket is only opened to an explicit `hotReloadUrl` (it
    always tried `ws://localhost:3001/coherent-dev`). The Node "hot reload"
    (`require`-based, never functional under ESM) is removed.
  - New `devtools.destroy()` removes the global helpers, the `console.error`
    hook, listeners, the socket and the browser panel.
- 2ac52cb: Make the profiler measure accurately and stay bounded.
  
  **Behavior change:**
  
  - Profilers are disabled by default: `createProfiler()` / `new PerformanceProfiler()`
    record nothing until constructed with `{ enabled: true }` or `enable()` is
    called. `measure()` without a profiler and `profile()` without one use an
    enabled profiler of their own. (The `@coherent.js/cli` devtools scaffold now
    creates its profiler with `enabled: process.env.NODE_ENV !== 'production'`.)
  - Timings use `performance.now()` instead of `Date.now()`: sub-millisecond
    renders no longer all measure 0 or 1 ms. `startTime`/`endTime`/mark
    timestamps are therefore relative to the time origin, not epoch
    milliseconds. `memoryDelta` is the change in used heap bytes (it was `NaN`),
    or `null` where heap usage is unavailable.
  - `endRender()` honours `maxSamples` (it only applied to sessions), and a
    session's own measurement and mark lists are capped the same way.
  - The profiler clears the marks and measures it adds to the global
    `performance` timeline once measured, and `profiler.mark()` no longer adds
    global marks, so long-running processes stop accumulating timeline entries.
  - `profile(fn, profilerOrOptions?)` now records every call (sync or async,
    including throws) on `wrapped.profiler`; it used to return a wrapper that
    recorded nothing.
  - `measure()` rejects with the `Error` the function threw (non-`Error` values
    are wrapped, with the original as `cause`), carrying a `duration` property,
    instead of a plain `{ error, duration }` object.

### Patch Changes

- 16a6e7b: Revert an `error` → `_error` identifier rename that leaked into strings and object keys.
  
  - Error events are listened for again: `pool.on('error')` (pg), the API router's `req`/`socket` `'error'` handlers, the CLI dev server's child-process `'error'`, and devtools' `window` `'error'`. Before, an idle PostgreSQL client error or a WebSocket client reset was an uncaught exception.
  - `DatabaseManager` emits `'error'` only when a listener is attached; the failure still surfaces through the rejected `connect()` promise.
  - JSON error responses from `@coherent.js/api`, the framework adapters, and the scaffolded API/JSON-RPC code use `error` instead of `_error` (JSON-RPC requires `error`). **Behavior change:** clients that read `body._error` must read `body.error`.
  - Messages, CSS classes (`component-error`, `error-message`), log levels, event types and the generated `.gitignore` (`yarn-error.log*`) are spelled correctly again; the CLI's load-failure fallback no longer crashes on `console._error`.
  
  `withLoading`'s documented `_loading` / `_error` state keys are unchanged. An ESLint rule now rejects `_error` inside strings, template text and object keys in `packages/*/src` and `packages/*/bin`.

## 2.0.0-rc.0

### Major Changes

- Coherent.js 2.0: the fixes from a full audit of the framework, several of which change behavior callers rely on.
  
  The most likely to need changes in an application:
  
  - Component errors propagate out of `render()` (pass `onError` to replace a failing component).
  - On Node, `provideContext()` throws outside `runWithContext()`: a value provided outside it leaked into the next request on the same connection.
  - Framework adapters no longer render every response as HTML: use `res.coherent()` / `reply.coherent()` / `ctx.coherent()`, or `autoRender: true`.
  - The api requires a JWT secret, and rate limiting keys on the socket address unless `trustProxy` is set.
  - `Model.create()` applies `fillable` / `guarded`.
  - The render cache is opt-in (`enableCache: true`).
  
  `docs/migration/upgrading-from-1.1.md` lists every behavior change with what to do about it; each package's CHANGELOG has the full list of fixes.

### Minor Changes

- 2a96153: Make `DevTools` safe to construct and stop it hijacking the process.
  
  **Behavior change:**
  
  - `createDevTools()` with no arguments no longer throws, and
    `createDevTools(coherent)` with the core module namespace
    (`import * as coherent from '@coherent.js/core'`) no longer throws
    "Cannot assign to read only property 'render'". DevTools no longer
    monkey-patches `render`/`createComponent` on the instance: render through
    `devtools.render(component, context?, options?)` and
    `devtools.createComponent(config)`, which record timings, warnings and
    registrations. The constructor takes a second `options` argument
    (`enabled`, `maxEntries`, `captureConsoleErrors`,
    `trackUnhandledRejections`, `hotReloadUrl`, `globalHelpers`).
  - No `unhandledRejection` listener is installed by default. With
    `trackUnhandledRejections: true` the rejection is recorded and then rethrown
    (unless another listener handles it), so the process still crashes as it
    would without DevTools. `reject(undefined)` no longer crashes inside the
    handler.
  - The `SIGINT` handler that printed a summary and called `process.exit()` is
    gone; call `devtools.printDevSummary()` yourself.
  - `warnings` and `errors` keep at most `maxEntries` (default 100) entries.
  - In the browser, `?dev=true` no longer enables DevTools on a non-localhost
    host; pass `{ enabled: true }` explicitly.
  - The hot-reload WebSocket is only opened to an explicit `hotReloadUrl` (it
    always tried `ws://localhost:3001/coherent-dev`). The Node "hot reload"
    (`require`-based, never functional under ESM) is removed.
  - New `devtools.destroy()` removes the global helpers, the `console.error`
    hook, listeners, the socket and the browser panel.
- 2ac52cb: Make the profiler measure accurately and stay bounded.
  
  **Behavior change:**
  
  - Profilers are disabled by default: `createProfiler()` / `new PerformanceProfiler()`
    record nothing until constructed with `{ enabled: true }` or `enable()` is
    called. `measure()` without a profiler and `profile()` without one use an
    enabled profiler of their own. (The `@coherent.js/cli` devtools scaffold now
    creates its profiler with `enabled: process.env.NODE_ENV !== 'production'`.)
  - Timings use `performance.now()` instead of `Date.now()`: sub-millisecond
    renders no longer all measure 0 or 1 ms. `startTime`/`endTime`/mark
    timestamps are therefore relative to the time origin, not epoch
    milliseconds. `memoryDelta` is the change in used heap bytes (it was `NaN`),
    or `null` where heap usage is unavailable.
  - `endRender()` honours `maxSamples` (it only applied to sessions), and a
    session's own measurement and mark lists are capped the same way.
  - The profiler clears the marks and measures it adds to the global
    `performance` timeline once measured, and `profiler.mark()` no longer adds
    global marks, so long-running processes stop accumulating timeline entries.
  - `profile(fn, profilerOrOptions?)` now records every call (sync or async,
    including throws) on `wrapped.profiler`; it used to return a wrapper that
    recorded nothing.
  - `measure()` rejects with the `Error` the function threw (non-`Error` values
    are wrapped, with the original as `cause`), carrying a `duration` property,
    instead of a plain `{ error, duration }` object.

### Patch Changes

- 16a6e7b: Revert an `error` → `_error` identifier rename that leaked into strings and object keys.
  
  - Error events are listened for again: `pool.on('error')` (pg), the API router's `req`/`socket` `'error'` handlers, the CLI dev server's child-process `'error'`, and devtools' `window` `'error'`. Before, an idle PostgreSQL client error or a WebSocket client reset was an uncaught exception.
  - `DatabaseManager` emits `'error'` only when a listener is attached; the failure still surfaces through the rejected `connect()` promise.
  - JSON error responses from `@coherent.js/api`, the framework adapters, and the scaffolded API/JSON-RPC code use `error` instead of `_error` (JSON-RPC requires `error`). **Behavior change:** clients that read `body._error` must read `body.error`.
  - Messages, CSS classes (`component-error`, `error-message`), log levels, event types and the generated `.gitignore` (`yarn-error.log*`) are spelled correctly again; the CLI's load-failure fallback no longer crashes on `console._error`.
  
  `withLoading`'s documented `_loading` / `_error` state keys are unchanged. An ESLint rule now rejects `_error` inside strings, template text and object keys in `packages/*/src` and `packages/*/bin`.
- Updated dependencies [85898bd]
- Updated dependencies [7da1e24]
- Updated dependencies [ccff8e7]
- Updated dependencies [0b8c6e2]
- Updated dependencies [b21610a]
- Updated dependencies [1b4a351]
- Updated dependencies [cd2cb30]
- Updated dependencies [e69a230]
- Updated dependencies [606bb86]
- Updated dependencies [e250e32]
- Updated dependencies [e011f27]
- Updated dependencies [5a3a6c2]
- Updated dependencies [14af368]
- Updated dependencies [11c154f]
- Updated dependencies [b89b3c6]
- Updated dependencies [b3666cd]
- Updated dependencies [6829455]
- Updated dependencies [7abfb53]
- Updated dependencies
- Updated dependencies [35376a7]
- Updated dependencies [16a6e7b]
  - @coherent.js/core@2.0.0-rc.0

## 1.1.2

### Patch Changes

- Release the 1.1.1 content as 1.1.2.

  **This is the 1.1.1 content**, which reached npm only as `@coherent.js/cli` and `@coherent.js/client` before the run stopped: `@coherent.js/core@1.1.1` had been published and unpublished long before, and npm never allows a version number to be reused. 1.1.2 is clean for all twelve packages and realigns them.

  That content is unchanged from the 1.1.1 entry: request bodies are no longer rewritten during parsing, CORS credentials go only to an origin you named, email validation and eight other regexes are linear rather than quadratic, void elements are built rather than patched, HMR overlay line numbers are narrowed to integers, and profiler ids come from `crypto.getRandomValues`.

## 1.1.1

### Patch Changes

- Close out the CodeQL backlog: 28 alerts, plus the defects found underneath them.

  **Request bodies are no longer rewritten.** `@coherent.js/api` ran a blocklist
  of regexes over every string in a parsed JSON body and rebuilt every container
  as a plain object. Arrays arrived at handlers as objects — `{"tags":["a","b"]}`
  became `{"tags":{"0":"a","1":"b"}}`, so `req.body.tags.map()` threw — and
  ordinary prose was mangled, with `"I love javascript: the language"` reaching
  handlers as `"I love  the language"`. The regexes bought nothing: they never
  matched `</script >`, `data:` URLs or `<scr<script>ipt>`. Bodies now pass
  through untouched apart from `__proto__`, `constructor` and `prototype`, and
  keys like `__typename` survive where the old filter dropped every `__` prefix.

  **CORS credentials go only to an origin you named.** `corsOrigin` accepts a
  string or an array and is matched against the request `Origin`, echoed back with
  `Vary: Origin`; an unlisted origin gets no CORS headers.
  `Access-Control-Allow-Credentials` is sent only when `corsOrigin` is set, so the
  development default no longer offers credentials to an origin the router picked
  itself. `'*'` is served as-is but never with credentials, a pairing browsers
  reject anyway; a malformed value warns and falls back rather than throwing.

  **Email validation is linear.** The pattern shared by `forms`, `state` and `api`
  split a dotted domain at every dot, so a non-matching address cost O(n²): 50,000
  dots took 2.9 seconds to reject, and now take under a millisecond. Consecutive
  dots (`a@b..c`) are now rejected everywhere, and `api` no longer accepts
  addresses containing spaces, tabs or newlines.

  **Six more regexes made linear**, each measured: route compilation in `api`
  (4.7s → 2ms), comment stripping in `core` (307ms → 1ms), HMR stack parsing in
  `client` (4.7s → 0ms), the complexity heuristic in `devtools`, and the three
  tag counters behind `toBeValidHTML` in `tooling`. `minifyHtml` also stops
  leaving an unterminated comment in its output.

  **Smaller hardening.** `core` builds self-closing void elements directly instead
  of rewriting the first `>` in the tag. The `client` HMR overlay narrows error
  line and column to integers before they reach markup, one of them inside a
  quoted attribute. `devtools` seeds profiler session ids from
  `crypto.getRandomValues` rather than `Math.random`.

## 1.1.0

### Minor Changes

- 7c1f5bd: Let the form builder express a production form.

  **Forms work without JavaScript again.** `buildForm()` emitted
  `onsubmit="handleSubmit(event)"` on every form — naming a global the package
  never defines, since `hydrateForm` binds its own listener — plus `novalidate`,
  which turns off the browser validation a no-JS submission depends on.
  `novalidate: false` was ignored. Both are now off by default: the form posts to
  its `action` and validates natively with JavaScript disabled. Opt back in with
  `enhance: true` (or a handler string) and `novalidate: true`. This also stops
  the builder emitting markup that a strict CSP blocks.

  **`attributes` is honoured.** It was declared on `FormField` and read by
  nothing, so `autocomplete`, `maxlength`, `tabindex` and `data-*` were silently
  dropped. Attributes are applied before the builder's own, so `name`, `id`,
  `type` and the `aria-*` pair cannot be overridden, and names that are not valid
  HTML attribute names are rejected — `formatAttributes` escapes attribute values
  but interpolates names raw. `disabled` and `readonly` are honoured too.

  **Class names are yours.** A `classNames` option covers the wrapper, label,
  control, invalid state, error message and submit button, defaulting to the
  previous values and exported as `DEFAULT_CLASS_NAMES`. Per-field `className`
  appends to the control class. `hydrateForm` now finds the field wrapper through
  the `data-field` attribute the builder already emitted rather than
  `.form-field`, and takes the same `classNames` so the classes it writes on
  failure match what the server rendered.

  Together these make a honeypot a plain field, with no dedicated API:

  ```js
  builder.field('website', {
    label: 'Website',
    className: 'contact-form__trap',
    attributes: { tabindex: '-1', autocomplete: 'off' },
  });
  ```

  **Hidden fields are no longer rendered or validated.** `buildForm()` ignored
  `visible: false` and `showWhen`, while `validate()` skipped only `showWhen` —
  so a conditionally hidden field rendered but was never validated, and a
  `visible: false` field could block submission with an error for a control that
  was never on the page. Both now use one predicate, and `visible: false` is
  final rather than something a truthy `showWhen` can override.

  Attributes named `on*` are refused: they are syntactically valid names whose
  string values render as inline handlers, which would reintroduce per field the
  script this release stopped emitting on the form.

  Controls also no longer carry an empty `class=""` or `placeholder=""`.

  Peer ranges on workspace packages move from `workspace:*` to `workspace:^`.
  `workspace:*` publishes as an exact pin — `@coherent.js/forms@1.0.1` required
  `@coherent.js/core` at exactly `1.0.1` — so upgrading any one package
  conflicted with every other, and every release had to move all twelve in
  lockstep. `^` lets a consumer take a core minor without republishing the rest.

## 1.0.1

### Patch Changes

- 2063331: Make published type declarations match the runtime.

  `@coherent.js/forms` 1.0.0 could not build a usable form: `buildForm()`
  returned the builder where its declaration promised a `CoherentNode`, the
  `<form>` element dropped `action`, `method` and `name`, `toHTML()` emitted a
  near-empty form with unescaped labels, and `setAction`, `setMethod`, `build`
  and `render` were declared but absent. Fields typed `textarea` and `select`
  also rendered as `<input type="textarea">` and `<input type="select">`, which
  are not valid controls — they are now `<textarea>` and `<select>` elements.

  The same drift ran through nine packages. `seo.MetaBuilder` declared
  `setTitle`/`setDescription`/`setCanonical` against an implementation of
  `title`/`description`/`canonical`; `state.Observable` declared
  `get`/`set`/`subscribe` against `value`/`watch`/`unwatch`; `i18n.Translator`
  declared `translate`/`addMessages` against `t`/`addTranslations`; and
  `devtools.DevTools` declared `enable`/`disable`/`getReport`, which exist
  nowhere. Each of those packages was unusable from TypeScript in the same way
  `forms` was. The declarations now follow the implementations.

  The reverse gap is closed too: 69 real exports no TypeScript user could see,
  including core's event bus, lifecycle, error boundaries and object factory,
  cli's commands, and client's event-delegation classes.

  Also fixed:

  - `forms.registerValidator()` was a no-op. Two modules export a const named
    `validators` and the star export shadowed one of them, so registrations
    never reached the object consumers get.
  - `@coherent.js/state` now exports `FormState`, `ListState`, `ModalState`,
    `RouterState`, `StateError` and `globalErrorHandler`, all of which were
    declared but unreachable.
  - `integrations/express` declares `createExpressIntegration` and
    `expressEngine`.

  A CI gate now compares each package's declarations against its runtime exports
  at every published entry point, so this class of defect cannot ship again.

- Updated dependencies [2063331]
  - @coherent.js/core@1.0.1

## 1.0.0

### Patch Changes

- @coherent.js/core@1.0.0

## 1.0.0

### Patch Changes

- @coherent.js/core@1.0.0

## 1.0.0-beta.3

### Patch Changes

- CLI generators were producing projects with outdated dependency versions (`1.0.0-beta.1`) instead of the current framework version (`1.0.0-beta.2`), causing installation conflicts and inconsistent package management.

  Updated all hardcoded Coherent.js package versions from `1.0.0-beta.1` to `^1.0.0-beta.2` across all generator files:

  **Files Modified:**
  - `packages/cli/src/generators/runtime-scaffold.js`
  - `packages/cli/src/generators/database-scaffold.js`
  - `packages/cli/src/generators/package-scaffold.js`
  - `packages/cli/src/generators/project-scaffold.js`

  **Packages Updated:**
  - `@coherent.js/core`: `^1.0.0-beta.1` → `^1.0.0-beta.2`
  - `@coherent.js/cli`: `^1.0.0-beta.1` → `^1.0.0-beta.2`
  - `@coherent.js/express`: `1.0.0-beta.1` → `^1.0.0-beta.2`
  - `@coherent.js/fastify`: `1.0.0-beta.1` → `^1.0.0-beta.2`
  - `@coherent.js/koa`: `1.0.0-beta.1` → `^1.0.0-beta.2`
  - `@coherent.js/database`: `^1.0.1` → `^1.0.0-beta.2`
  - `@coherent.js/api`: `^1.0.0` → `^1.0.0-beta.2`
  - `@coherent.js/client`: `^1.0.0` → `^1.0.0-beta.2`
  - `@coherent.js/i18n`: `^1.0.0` → `^1.0.0-beta.2`
  - `@coherent.js/forms`: `^1.0.0` → `^1.0.0-beta.2`
  - `@coherent.js/devtools`: `^1.0.0` → `^1.0.0-beta.2`
  - `@coherent.js/seo`: `^1.0.0` → `^1.0.0-beta.2`
  - `@coherent.js/testing`: `^1.0.0` → `^1.0.0-beta.2`
  - ✅ All 51 CLI tests pass
  - ✅ Generated projects install dependencies correctly
  - ✅ No empty files are generated
  - ✅ TypeScript configuration works properly
  - ✅ All generator types function (components, pages, APIs, models, middleware)
  - **Users now get projects with correct, up-to-date dependency versions**
  - **Eliminates package conflicts during installation**
  - **Ensures consistent framework behavior across generated projects**
  - **Maintains compatibility with latest Coherent.js features**

  Verified with multiple configurations:
  - Basic projects with all runtime options (built-in, Express, Fastify, Koa)
  - Full-stack projects with database integration (PostgreSQL, MySQL, SQLite, MongoDB)
  - Authentication scaffolding (JWT and session-based)
  - All optional packages enabled
  - Both JavaScript and TypeScript projects
  - Component, page, API, model, and middleware generation

  **No breaking changes** - this is a pure bug fix release that ensures version consistency.

- Updated dependencies
  - @coherent.js/core@1.0.0-beta.3

## 1.0.0-beta.2

### Patch Changes

- Added comprehensive TypeScript type definitions
- Updated internal dependencies to use workspace protocol

## 1.0.0-beta.1

### Features

- Initial beta release
- Development tools including logging and component inspection
- TypeScript type definitions included
- Full documentation and examples

### Notes

This is the first beta release of Coherent.js. The API is stable but may receive minor adjustments based on feedback before the 1.0.0 stable release.
