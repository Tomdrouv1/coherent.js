/**
 * Server-driven partial updates.
 *
 * The server answers with partials, made by core's partial(): `<template>`
 * elements that each name a target element id and a swap. This module swaps
 * them into the page, morphing by default so the elements that stay keep
 * their focus, selection, scroll position and typed input. No component code
 * is shipped: the server renders, the client only applies HTML.
 *
 *   import { enablePartials } from '@coherent.js/client/partial';
 *   enablePartials();
 *
 *   <button data-coherent-post="/cart/add?sku=42">Add</button>
 *   <form action="/search" data-coherent-partial>…</form>
 *   <div id="recs" data-coherent-get="/recs" data-coherent-trigger="load">Loading…</div>
 *
 * A response is applied as it streams in: each partial is swapped as soon as
 * its closing `</template>` arrives.
 *
 * Scripts in swapped content never run, as with innerHTML. Elements marked
 * `data-coherent-morph="skip"` (a hydrated island, a third-party widget) are
 * left alone by morphing.
 *
 * @module @coherent.js/client/partial
 */

/** Request header sent with every partial request (see core's isPartialRequest). */
export const PARTIAL_HEADER = 'Coherent-Partial';

const TARGET_ATTR = 'data-coherent-target';
const SWAP_ATTR = 'data-coherent-swap';
const SKIP_ATTR = 'data-coherent-morph';
const EVENTS_ATTR = 'data-coherent-events';

// ---------------------------------------------------------------------------
// Morphing
// ---------------------------------------------------------------------------

const ELEMENT = 1;
const TEXT = 3;
const COMMENT = 8;

function isSkipped(node) {
  return node.nodeType === ELEMENT && node.getAttribute(SKIP_ATTR) === 'skip';
}

function keyOf(node) {
  return node.nodeType === ELEMENT ? node.getAttribute('id') || null : null;
}

function activeElementOf(node) {
  const doc = node.ownerDocument;
  return doc ? doc.activeElement : null;
}

/**
 * Copy `to`'s attributes onto `from`, and bring live form state in line the
 * way htmx 4 does: a field keeps what the user typed unless the server
 * changed its `value`/`checked` attribute, and the focused field always
 * keeps its value.
 */
function morphAttributes(from, to) {
  const focused = activeElementOf(from) === from;
  const valueBefore = from.getAttribute('value');
  const checkedBefore = from.hasAttribute('checked');
  const selectedBefore = from.hasAttribute('selected');

  for (const name of from.getAttributeNames()) {
    if (!to.hasAttribute(name)) from.removeAttribute(name);
  }
  for (const name of to.getAttributeNames()) {
    const value = to.getAttribute(name);
    if (from.getAttribute(name) !== value) from.setAttribute(name, value);
  }

  if (focused) return;
  const tag = from.nodeName.toLowerCase();
  if (tag === 'input') {
    const valueAfter = from.getAttribute('value');
    if (valueAfter !== valueBefore && 'value' in from)
      from.value = valueAfter ?? '';
    const checkedAfter = from.hasAttribute('checked');
    if (checkedAfter !== checkedBefore && 'checked' in from)
      from.checked = checkedAfter;
  } else if (tag === 'option') {
    // Like checked: the user's choice stays unless the server changed the
    // attribute, and never while the user is in the <select>.
    const select = from.closest ? from.closest('select') : null;
    if (select && activeElementOf(select) === select) return;
    const selectedAfter = from.hasAttribute('selected');
    if (selectedAfter !== selectedBefore && 'selected' in from)
      from.selected = selectedAfter;
  }
}

/** Two nodes can be morphed into each other rather than replaced. */
function compatible(a, b) {
  if (a.nodeType !== b.nodeType) return false;
  if (a.nodeType !== ELEMENT) return true;
  return a.nodeName === b.nodeName && keyOf(a) === keyOf(b);
}

function morphNode(from, to) {
  if (from.nodeType === TEXT || from.nodeType === COMMENT) {
    if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue;
    return from;
  }
  if (isSkipped(from)) return from;
  morphAttributes(from, to);
  const tag = from.nodeName.toLowerCase();
  if (tag === 'textarea') {
    // A textarea's text is its default value; keep what the user typed
    // unless the server changed it, and always while it has focus.
    const before = from.textContent;
    const after = to.textContent;
    if (before !== after) {
      from.textContent = after;
      if (activeElementOf(from) !== from && 'value' in from) from.value = after;
    }
    return from;
  }
  morphChildren(from, to);
  return from;
}

/**
 * Morph `from`'s children into `to`'s. Children with an id are matched by id
 * wherever they are, so reordering moves them instead of rebuilding them;
 * other children are matched in order by node type and tag. Unmatched new
 * children are moved in from `to`, unmatched old ones are removed.
 */
export function morphChildren(from, to) {
  const keyed = new Map();
  for (const child of Array.from(from.childNodes)) {
    const key = keyOf(child);
    if (key) keyed.set(key, child);
  }

  let cursor = from.firstChild;
  for (const next of Array.from(to.childNodes)) {
    const key = keyOf(next);
    let match = null;
    if (key) {
      const candidate = keyed.get(key);
      if (
        candidate &&
        candidate.parentNode === from &&
        compatible(candidate, next)
      ) {
        match = candidate;
      }
    } else if (cursor && compatible(cursor, next)) {
      match = cursor;
    }

    if (match) {
      if (match === cursor) cursor = cursor.nextSibling;
      else from.insertBefore(match, cursor);
      morphNode(match, next);
    } else {
      from.insertBefore(next, cursor);
    }
  }

  while (cursor) {
    const stale = cursor;
    cursor = cursor.nextSibling;
    from.removeChild(stale);
  }
}

/**
 * Morph element `from` into `to` and return the element now in the page:
 * `from` itself, or `to` when the two differ in tag or id and `from` was
 * replaced.
 *
 * @param {Element} from - element in the page
 * @param {Element} to - new version (moved into the page as needed)
 * @returns {Element}
 */
export function morph(from, to) {
  if (!compatible(from, to)) {
    from.parentNode.replaceChild(to, from);
    return to;
  }
  return morphNode(from, to);
}

// ---------------------------------------------------------------------------
// Applying partials
// ---------------------------------------------------------------------------

/** The nodes a `<template>` carries (its inert content in a browser). */
function contentOf(template) {
  return template.content ?? template;
}

function significantNodes(parent) {
  return Array.from(parent.childNodes).filter(
    (node) =>
      !(node.nodeType === TEXT && node.nodeValue.trim() === '') &&
      node.nodeType !== COMMENT
  );
}

function insertAll(parent, nodes, before) {
  for (const node of nodes) parent.insertBefore(node, before);
}

function dispatch(target, detail) {
  const view = target.ownerDocument && target.ownerDocument.defaultView;
  const EventCtor = (view && view.CustomEvent) || globalThis.CustomEvent;
  if (typeof EventCtor !== 'function') return;
  target.dispatchEvent(
    new EventCtor('coherent:partial', { bubbles: true, detail })
  );
}

/**
 * Swap one partial template into `doc`.
 * @returns {Element|null} the updated element, or null when the target is missing
 */
function applyTemplate(template, doc) {
  const id = template.getAttribute(TARGET_ATTR);
  const swap = template.getAttribute(SWAP_ATTR) || 'morph';
  const target = id ? doc.getElementById(id) : null;
  if (!target) return null;

  const content = contentOf(template);
  let updated = target;
  switch (swap) {
    case 'morph': {
      const nodes = significantNodes(content);
      if (nodes.length === 1 && nodes[0].nodeType === ELEMENT) {
        // A root without an id keeps the target's, so the next partial
        // still finds it: partial('count', { span: { text: '3' } }).
        if (!nodes[0].hasAttribute('id')) nodes[0].setAttribute('id', id);
        updated = morph(target, nodes[0]);
      } else {
        const parent = target.parentNode;
        insertAll(parent, nodes, target);
        parent.removeChild(target);
        updated = parent;
      }
      break;
    }
    case 'inner':
      morphChildren(target, content);
      break;
    case 'replace': {
      const parent = target.parentNode;
      insertAll(parent, Array.from(content.childNodes), target);
      parent.removeChild(target);
      updated = parent;
      break;
    }
    case 'append':
      insertAll(target, Array.from(content.childNodes), null);
      break;
    case 'prepend':
      insertAll(target, Array.from(content.childNodes), target.firstChild);
      break;
    case 'remove': {
      const parent = target.parentNode;
      parent.removeChild(target);
      updated = parent;
      break;
    }
    default:
      throw new Error(`Unknown partial swap "${swap}" for #${id}`);
  }

  if (updated) dispatch(updated, { target: id, swap });
  return updated;
}

function parseTemplates(html, doc) {
  const holder = doc.createElement('template');
  holder.innerHTML = html;
  return Array.from(contentOf(holder).childNodes).filter(
    (node) =>
      node.nodeType === ELEMENT && node.nodeName.toLowerCase() === 'template'
  );
}

/**
 * Apply every partial in an HTML string.
 *
 * @param {string} html - server output made of partial() templates
 * @param {{ document?: Document }} [options]
 * @returns {{ applied: string[], missing: string[] }} target ids
 */
export function applyPartials(html, options = {}) {
  const doc = options.document ?? globalThis.document;
  const result = { applied: [], missing: [] };
  for (const template of parseTemplates(html, doc)) {
    applyOne(template, doc, result, options);
  }
  return result;
}

function applyOne(template, doc, result, options) {
  const id = template.getAttribute(TARGET_ATTR);
  const updated = applyTemplate(template, doc);
  if (updated) {
    result.applied.push(id);
    if (options.onSwap) options.onSwap(updated, id);
  } else {
    result.missing.push(id);
    if (typeof console !== 'undefined') {
      console.warn(`[Coherent.js] partial target #${id} is not in the page`);
    }
  }
}

/**
 * Split a stream of partial HTML into complete top-level `<template>`
 * elements as they arrive. Coherent escapes `<` in text and attributes, so
 * template tags in its output are real tags; only raw `html:` content that
 * contains a literal "<template" or "</template>" string can confuse it.
 */
export function createPartialSplitter(onTemplateHTML) {
  const TAG = /<(\/?)template(?=[\s>/])[^>]*>/gi;
  let buffer = '';

  function drain() {
    let depth = 0;
    let start = -1;
    let consumed = 0;
    TAG.lastIndex = 0;
    let match;
    while ((match = TAG.exec(buffer))) {
      if (match[1]) {
        if (depth === 0) continue;
        depth--;
        if (depth === 0) {
          const end = TAG.lastIndex;
          onTemplateHTML(buffer.slice(start, end));
          consumed = end;
        }
      } else {
        if (depth === 0) start = match.index;
        depth++;
      }
    }
    // Keep what is not yet complete: from an open template, or the tail
    // where a tag may be cut in two.
    if (depth > 0) buffer = buffer.slice(start);
    else {
      const tail = buffer.slice(consumed);
      const lt = tail.lastIndexOf('<');
      buffer = lt === -1 ? '' : tail.slice(lt);
    }
  }

  return {
    push(text) {
      buffer += text;
      drain();
    },
    end() {
      drain();
      buffer = '';
    },
  };
}

/**
 * Fetch `url` as a partial request and apply the partials while the response
 * streams in. The promise rejects with an error carrying `reason`
 * ('status', 'redirect' or 'not-partial'), `status`, `url` and `response`
 * when the response is outside 2xx and not 422 (nothing applied), was
 * redirected (nothing applied), or has content but no partial (a full page).
 *
 * A 422 is applied: it is a form sent back with its errors. The server can
 * also answer `Coherent-Location: /path` (it followed a redirect itself and
 * rendered the new page as partials: the address bar is updated) or
 * `Coherent-Redirect: url` (navigate there for real, nothing is applied).
 *
 * @param {string} url
 * @param {RequestInit & { document?: Document, onSwap?: Function }} [init]
 * @returns {Promise<{ applied: string[], missing: string[] }>}
 */
export async function fetchPartial(url, init = {}) {
  const { document: docOption, onSwap, ...requestInit } = init;
  const doc = docOption ?? globalThis.document;
  const headers = new Headers(requestInit.headers);
  headers.set(PARTIAL_HEADER, '1');
  if (!headers.has('Accept')) headers.set('Accept', 'text/html');

  const response = await fetch(url, { ...requestInit, headers });
  const fail = (message, reason) => {
    const error = new Error(message);
    error.reason = reason;
    error.status = response.status;
    error.url = response.url || url;
    error.response = response;
    return error;
  };
  // 422 is a form sent back with its errors (as Turbo does): apply it.
  if (!response.ok && response.status !== 422) {
    throw fail(
      `Partial request to ${url} failed with ${response.status}`,
      'status'
    );
  }
  // A redirect (an expired session sent to /login, say) answers with a page
  // the partial client cannot apply: report it rather than doing nothing.
  if (response.redirected) {
    throw fail(
      `Partial request to ${url} was redirected to ${response.url}`,
      'redirect'
    );
  }

  // The server asks for a full navigation (a redirect it could not render
  // as partials, such as to another site).
  const view = doc?.defaultView;
  const redirectTo = response.headers.get('coherent-redirect');
  if (redirectTo) {
    view?.location.assign(redirectTo);
    return { applied: [], missing: [] };
  }

  const result = { applied: [], missing: [] };
  const options = { onSwap };
  let templates = 0;
  let text = false;
  const splitter = createPartialSplitter((html) => {
    for (const template of parseTemplates(html, doc)) {
      templates++;
      applyOne(template, doc, result, options);
    }
  });
  const push = (chunk) => {
    if (!text && /\S/.test(chunk)) text = true;
    splitter.push(chunk);
  };

  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      push(decoder.decode(value, { stream: true }));
    }
    push(decoder.decode());
  } else {
    push(await response.text());
  }
  splitter.end();
  // Content without a single partial is a full page or an error page. An
  // empty body is fine: the server had nothing to update.
  if (text && templates === 0) {
    throw fail(`Response from ${url} contains no partials`, 'not-partial');
  }
  // A partial navigation keeps <head>: the server sends the new page's title
  // URI-encoded (header values are Latin-1).
  const title = response.headers.get('coherent-title');
  if (title !== null && doc) {
    try {
      doc.title = decodeURIComponent(title);
    } catch {
      doc.title = title;
    }
  }
  // The server followed a redirect itself and rendered the new page as
  // partials: show its address.
  const location = response.headers.get('coherent-location');
  if (location && view?.history && view.location) {
    const next = new URL(location, view.location.href);
    if (next.href !== view.location.href)
      view.history.pushState(null, '', next);
  }
  return result;
}

// ---------------------------------------------------------------------------
// Declarative attributes
// ---------------------------------------------------------------------------

const TRIGGER_SELECTOR = '[data-coherent-get], [data-coherent-post]';

function requestFor(element) {
  const post = element.getAttribute('data-coherent-post');
  if (post !== null) return { url: post, init: { method: 'POST' } };
  return {
    url: element.getAttribute('data-coherent-get'),
    init: { method: 'GET' },
  };
}

/** A submitter's formaction/formmethod/formenctype win over the form's. */
function formSetting(form, submitter, name) {
  const fromSubmitter =
    submitter && submitter.getAttribute
      ? submitter.getAttribute(`form${name}`)
      : null;
  return fromSubmitter || form.getAttribute(name) || '';
}

/** The request a native submit would send, or null for method="dialog". */
function formRequest(form, submitter) {
  const method = (
    formSetting(form, submitter, 'method') || 'GET'
  ).toUpperCase();
  if (method === 'DIALOG') return null;
  const action =
    formSetting(form, submitter, 'action') ||
    form.ownerDocument.location?.href ||
    '';
  const enctype = formSetting(form, submitter, 'enctype').toLowerCase();
  const data = new FormData(form, submitter ?? undefined);
  if (method !== 'GET' && enctype === 'multipart/form-data') {
    return { url: action, init: { method, body: data } };
  }
  const params = new URLSearchParams();
  for (const [name, value] of data) {
    params.append(name, typeof value === 'string' ? value : value.name);
  }
  if (method === 'GET') {
    // As a browser does: the form's fields replace the action's query.
    const base =
      form.ownerDocument.baseURI || form.ownerDocument.location?.href;
    const url = new URL(action, base);
    url.search = params.toString();
    return { url: url.toString(), init: { method } };
  }
  return { url: action, init: { method, body: params } };
}

/** Same origin as the page, unless the page has no origin to compare. */
function sameOrigin(url, doc) {
  const here = doc.location && doc.location.origin;
  if (!here || here === 'null') return true;
  try {
    return new URL(url, doc.baseURI || doc.location.href).origin === here;
  } catch {
    return false;
  }
}

/**
 * Turn on the declarative attributes inside `root`:
 *
 * - `data-coherent-get="/url"` / `data-coherent-post="/url"` on any element:
 *   clicking it requests the URL and applies the partials it returns.
 * - `data-coherent-partial` on a `<form>`: submitting it sends the form to
 *   its action with its method, and applies the partials. Add
 *   `data-coherent-reset` to clear the form once that succeeded: morphing
 *   keeps the value of the focused field, so the server cannot clear it.
 * - `data-coherent-trigger="load"` with `data-coherent-get`: request as soon
 *   as the element is in the page, whose content is the fallback until then
 *   (a server island). Also applies to such elements that partials insert.
 * - `data-coherent-events="/url"` on any element: listen to the URL's
 *   server-sent events (an `events` route of @coherent.js/app; an empty value
 *   means the current page) and apply each `partial` event. The connection
 *   closes when the element leaves the page; EventSource reconnects on its
 *   own after a network error.
 *
 * The element that made a request gets `aria-busy="true"` until it is done.
 * Failures (an error status, a redirect, a response with no partials) are
 * dispatched as a `coherent:partial-error` event on it. Requests to another
 * origin are skipped unless `allowCrossOrigin` is set; clicks with a
 * modifier key or another mouse button are left to the browser.
 *
 * @param {{ root?: Document|Element, fetch?: typeof fetchPartial, allowCrossOrigin?: boolean, EventSource?: typeof EventSource }} [options]
 * @returns {() => void} turns the attributes off again
 */
export function enablePartials(options = {}) {
  const root = options.root ?? globalThis.document;
  const doc = root.ownerDocument ?? root;
  const request = options.fetch ?? fetchPartial;
  const loaded = new WeakSet();
  const EventSourceCtor =
    options.EventSource ??
    doc.defaultView?.EventSource ??
    globalThis.EventSource;
  /** @type {Map<Element, { url: string, source: EventSource }>} */
  const streams = new Map();

  function onSwapped(scope) {
    loadTriggers(scope);
    syncEvents();
  }

  /** Open a stream per data-coherent-events element, close orphaned ones. */
  function syncEvents() {
    for (const [element, stream] of streams) {
      if (
        !element.isConnected ||
        element.getAttribute(EVENTS_ATTR) === null ||
        resolveUrl(element.getAttribute(EVENTS_ATTR), doc) !== stream.url
      ) {
        stream.source.close();
        streams.delete(element);
      }
    }
    if (typeof EventSourceCtor !== 'function') return;
    if (typeof root.querySelectorAll !== 'function') return;
    for (const element of root.querySelectorAll(`[${EVENTS_ATTR}]`)) {
      if (streams.has(element)) continue;
      const url = resolveUrl(element.getAttribute(EVENTS_ATTR), doc);
      if (!options.allowCrossOrigin && !sameOrigin(url, doc)) {
        console.warn(
          `[Coherent.js] cross-origin event stream ${url} skipped (pass allowCrossOrigin: true)`
        );
        continue;
      }
      const source = new EventSourceCtor(url);
      source.addEventListener('partial', (event) => {
        applyPartials(event.data, { document: doc, onSwap: onSwapped });
      });
      streams.set(element, { url, source });
    }
  }

  async function run(element, url, init) {
    if (!url) return;
    if (!options.allowCrossOrigin && !sameOrigin(url, doc)) {
      console.warn(
        `[Coherent.js] cross-origin partial request to ${url} skipped (pass allowCrossOrigin: true)`
      );
      return;
    }
    element.setAttribute('aria-busy', 'true');
    try {
      await request(url, { ...init, document: doc, onSwap: onSwapped });
      if (
        element.hasAttribute('data-coherent-reset') &&
        typeof element.reset === 'function'
      ) {
        element.reset();
      }
    } catch (error) {
      const view = doc.defaultView;
      const EventCtor = (view && view.CustomEvent) || globalThis.CustomEvent;
      if (typeof EventCtor === 'function') {
        element.dispatchEvent(
          new EventCtor('coherent:partial-error', {
            bubbles: true,
            detail: { error },
          })
        );
      } else if (typeof console !== 'undefined') {
        console.error('[Coherent.js] partial request failed', error);
      }
    } finally {
      element.removeAttribute('aria-busy');
    }
  }

  function loadTriggers(scope) {
    if (!scope || typeof scope.querySelectorAll !== 'function') return;
    const candidates = Array.from(
      scope.querySelectorAll('[data-coherent-trigger="load"]')
    );
    if (
      scope.nodeType === ELEMENT &&
      scope.getAttribute('data-coherent-trigger') === 'load'
    ) {
      candidates.unshift(scope);
    }
    for (const element of candidates) {
      if (loaded.has(element)) continue;
      loaded.add(element);
      const { url, init } = requestFor(element);
      run(element, url, init);
    }
  }

  function onClick(event) {
    // Leave new-tab / new-window clicks and other buttons to the browser.
    if (
      event.button > 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const element = event.target?.closest?.(TRIGGER_SELECTOR);
    if (!element || !root.contains(element)) return;
    if (element.nodeName.toLowerCase() === 'form') return;
    event.preventDefault();
    const { url, init } = requestFor(element);
    run(element, url, init);
  }

  function onSubmit(event) {
    const form = event.target;
    if (!form || form.nodeName?.toLowerCase() !== 'form') return;
    if (!form.hasAttribute('data-coherent-partial')) return;
    const request = formRequest(form, event.submitter);
    if (!request) return;
    event.preventDefault();
    run(form, request.url, request.init);
  }

  root.addEventListener('click', onClick);
  root.addEventListener('submit', onSubmit);
  loadTriggers(root);
  syncEvents();

  return () => {
    root.removeEventListener('click', onClick);
    root.removeEventListener('submit', onSubmit);
    for (const { source } of streams.values()) source.close();
    streams.clear();
  };
}

function resolveUrl(value, doc) {
  const base = doc.location?.href ?? doc.baseURI;
  try {
    return new URL(value || base, base).href;
  } catch {
    return value;
  }
}
