/**
 * @coherent.js/app — prototype of the Coherent.js 3.0 application layer.
 *
 * An app is an object, a route is an object, everything else is a function:
 *
 *   createApp({ layout, middleware, context, error, routes: [
 *     { path, params, middleware, load, view, input, action, meta },
 *   ] })
 *
 * See packages/app/README.md and the design doc linked there.
 */

export { createApp, BODY_ID, LOCATION_HEADER, REDIRECT_HEADER } from './app.js';
export {
  redirect,
  json,
  fail,
  HttpError,
  httpError,
  notFound,
} from './responses.js';
export { session, memoryStore, auth, requireUser } from './session.js';
export { partial } from '@coherent.js/core';
