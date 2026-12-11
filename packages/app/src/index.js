/**
 * @coherent.js/app — the Coherent.js application layer.
 *
 * An app is an object, a route is an object, everything else is a function:
 *
 *   createApp({ layout, middleware, context, error, onError, routes: [
 *     { path, params, middleware, load, view, input, action, events, meta },
 *   ] })
 *
 * See packages/app/README.md.
 */

export {
  createApp,
  BODY_ID,
  LOCATION_HEADER,
  REDIRECT_HEADER,
  TITLE_HEADER,
} from './app.js';
export { validateManifest, manifestSchema } from './manifest.js';
export { DEFER_SCRIPT_HASH, isCrawler } from './stream.js';
export { channel, memoryAdapter } from './channel.js';
export {
  redirect,
  json,
  fail,
  HttpError,
  httpError,
  notFound,
} from './responses.js';
export { session, memoryStore, auth, requireUser } from './session.js';
export { getCookie, setCookie, deleteCookie } from './cookies.js';
export { partial } from '@coherent.js/core';
