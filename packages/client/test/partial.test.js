/**
 * Server-driven partial updates: the client swaps core's partial() templates
 * into the page, morphing so the elements that stay keep their identity and
 * live state.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, partial } from '@coherent.js/core';
import {
  applyPartials,
  morph,
  createPartialSplitter,
  fetchPartial,
  enablePartials,
} from '../src/partial.js';
import { installDom, ShimEvent } from './helpers/dom.js';

let dom;

beforeEach(() => {
  dom = installDom();
  dom.window.CustomEvent = class extends ShimEvent {
    constructor(type, init = {}) {
      super(type, init);
      this.detail = init.detail;
    }
  };
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  dom.uninstall();
});

const $ = (id) => document.getElementById(id);

describe('applyPartials()', () => {
  it('morphs a target, keeping the elements that stay', () => {
    dom.mount(
      '<div id="cart"><span id="count">1</span><ul id="items"><li id="a">A</li></ul></div>'
    );
    const items = $('items');
    const li = $('a');

    const result = applyPartials(
      render(
        partial('cart', {
          div: {
            id: 'cart',
            className: 'full',
            children: [
              { span: { id: 'count', text: '2' } },
              {
                ul: {
                  id: 'items',
                  children: [
                    { li: { id: 'a', text: 'A' } },
                    { li: { id: 'b', text: 'B' } },
                  ],
                },
              },
            ],
          },
        })
      )
    );

    expect(result).toEqual({ applied: ['cart'], missing: [] });
    expect($('cart').className).toBe('full');
    expect($('count').textContent).toBe('2');
    expect($('items')).toBe(items);
    expect($('a')).toBe(li);
    expect($('b').textContent).toBe('B');
  });

  it('moves reordered children by id instead of rebuilding them', () => {
    dom.mount(
      '<ul id="list"><li id="x">X</li><li id="y">Y</li><li id="z">Z</li></ul>'
    );
    const [x, y, z] = ['x', 'y', 'z'].map($);
    applyPartials(
      render(
        partial('list', {
          ul: {
            id: 'list',
            children: ['z', 'x'].map((id) => ({
              li: { id, text: id.toUpperCase() },
            })),
          },
        })
      )
    );
    const ids = $('list').children.map((el) => el.id);
    expect(ids).toEqual(['z', 'x']);
    expect($('z')).toBe(z);
    expect($('x')).toBe(x);
    expect(y.parentNode).toBe(null);
  });

  it('keeps typed and focused input, but takes a value the server changed', () => {
    dom.mount(
      '<form id="f"><input id="typed" value="a"><input id="focused" value="a"><input id="reset" value="a"></form>'
    );
    $('typed').value = 'user text';
    $('focused').value = 'typing…';
    $('focused').focus();
    $('reset').value = 'stale';

    applyPartials(
      render(
        partial('f', {
          form: {
            id: 'f',
            children: [
              { input: { id: 'typed', value: 'a' } },
              { input: { id: 'focused', value: 'server' } },
              { input: { id: 'reset', value: '' } },
            ],
          },
        })
      )
    );

    expect($('typed').value).toBe('user text');
    expect($('focused').value).toBe('typing…');
    expect($('reset').value).toBe('');
  });

  it('leaves elements marked data-coherent-morph="skip" alone', () => {
    dom.mount(
      '<div id="page"><div id="island" data-coherent-morph="skip"><b>live</b></div><p>old</p></div>'
    );
    const island = $('island');
    applyPartials(
      render(
        partial('page', {
          div: {
            id: 'page',
            children: [
              { div: { id: 'island', 'data-coherent-morph': 'skip' } },
              { p: { text: 'new' } },
            ],
          },
        })
      )
    );
    expect($('island')).toBe(island);
    expect(island.innerHTML).toBe('<b>live</b>');
    expect($('page').querySelector('p').textContent).toBe('new');
  });

  it('keeps the target id when the content root has none', () => {
    dom.mount('<p><span id="cart-count">0</span></p>');
    const span = $('cart-count');
    applyPartials(render(partial('cart-count', { span: { text: '3' } })));
    expect($('cart-count')).toBe(span);
    expect(span.textContent).toBe('3');
    const second = applyPartials(
      render(partial('cart-count', { span: { text: '4' } }))
    );
    expect(second).toEqual({ applied: ['cart-count'], missing: [] });
    expect(span.textContent).toBe('4');
  });

  it("keeps the user's <select> choice unless the server changes it", () => {
    dom.mount(
      '<form id="f"><select id="s"><option id="a" selected>A</option><option id="b">B</option></select></form>'
    );
    const select = (first) => ({
      form: {
        id: 'f',
        children: [
          {
            select: {
              id: 's',
              children: [
                { option: { id: 'a', selected: first === 'a', text: 'A' } },
                { option: { id: 'b', selected: first === 'b', text: 'B' } },
              ],
            },
          },
        ],
      },
    });
    $('a').selected = false;
    $('b').selected = true;
    applyPartials(render(partial('f', select('a'))));
    expect($('b').selected).toBe(true);

    applyPartials(render(partial('f', select('b'))));
    expect($('b').selected).toBe(true);
    expect($('a').hasAttribute('selected')).toBe(false);
  });

  it('replaces a target whose tag changed', () => {
    dom.mount('<div id="wrap"><p id="msg">a</p></div>');
    applyPartials(
      render(partial('msg', { section: { id: 'msg', text: 'b' } }))
    );
    expect($('msg').nodeName.toLowerCase()).toBe('section');
  });

  it('supports inner, replace, append, prepend and remove', () => {
    dom.mount(
      '<div><ul id="log"><li>1</li></ul><p id="box"><b>x</b></p><p id="old">o</p><p id="gone">g</p></div>'
    );
    applyPartials(
      render([
        partial('log', { li: { text: '2' } }, { swap: 'append' }),
        partial('log', { li: { text: '0' } }, { swap: 'prepend' }),
        partial('box', [{ i: { text: 'y' } }, 'z'], { swap: 'inner' }),
        partial('old', { p: { id: 'new', text: 'n' } }, { swap: 'replace' }),
        partial('gone', null, { swap: 'remove' }),
      ])
    );
    expect($('log').textContent).toBe('012');
    expect($('box').innerHTML).toBe('<i>y</i>z');
    expect($('old')).toBe(null);
    expect($('new').textContent).toBe('n');
    expect($('gone')).toBe(null);
  });

  it('reports missing targets and dispatches coherent:partial', () => {
    dom.mount('<p id="here">a</p>');
    const seen = [];
    document.addEventListener('coherent:partial', (event) =>
      seen.push(event.detail)
    );
    const result = applyPartials(
      render([
        partial('here', { p: { id: 'here', text: 'b' } }),
        partial('nowhere', 'x'),
      ])
    );
    expect(result).toEqual({ applied: ['here'], missing: ['nowhere'] });
    expect(seen).toEqual([{ target: 'here', swap: 'morph' }]);
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining('#nowhere')
    );
  });

  it('does not run scripts from partials', () => {
    dom.mount('<div id="t"></div>');
    applyPartials(
      '<template data-coherent-target="t" data-coherent-swap="inner"><script>globalThis.__ran = true</script></template>'
    );
    expect(globalThis.__ran).toBeUndefined();
  });
});

describe('morph()', () => {
  it('returns the element now in the page', () => {
    const el = dom.mount('<div id="a" class="x">1</div>');
    const holder = document.createElement('div');
    holder.innerHTML = '<div id="a" class="y">2</div>';
    expect(morph(el, holder.firstChild)).toBe(el);
    expect(el.className).toBe('y');
  });
});

describe('createPartialSplitter()', () => {
  it('emits each top-level template once complete, across arbitrary chunk cuts', () => {
    const html = render([
      partial('a', { template: { children: [{ b: { text: 'nested' } }] } }),
      partial('b', { p: { text: 'two' } }),
    ]);
    for (let size = 1; size <= html.length; size += 7) {
      const out = [];
      const splitter = createPartialSplitter((piece) => out.push(piece));
      for (let i = 0; i < html.length; i += size)
        splitter.push(html.slice(i, i + size));
      splitter.end();
      expect(out.join('')).toBe(html);
      expect(out).toHaveLength(2);
    }
  });
});

function streamedResponse(chunks, init = {}) {
  const encoder = new TextEncoder();
  let i = 0;
  const body = new ReadableStream({
    pull(controller) {
      if (i < chunks.length) controller.enqueue(encoder.encode(chunks[i++]));
      else controller.close();
    },
  });
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/html' },
    ...init,
  });
}

describe('fetchPartial()', () => {
  it('sends the partial header and applies partials as they stream in', async () => {
    dom.mount('<div><p id="one">-</p><p id="two">-</p></div>');
    const first = render(partial('one', { p: { id: 'one', text: '1' } }));
    const second = render(partial('two', { p: { id: 'two', text: '2' } }));
    const order = [];
    document.addEventListener('coherent:partial', (event) =>
      order.push(event.detail.target)
    );

    const fetchMock = vi.fn(async () =>
      streamedResponse([
        first.slice(0, 20),
        first.slice(20) + second.slice(0, 5),
        second.slice(5),
      ])
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchPartial('/update', { method: 'POST' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/update');
    expect(init.method).toBe('POST');
    expect(init.headers.get('Coherent-Partial')).toBe('1');
    expect(result.applied).toEqual(['one', 'two']);
    expect(order).toEqual(['one', 'two']);
    expect($('two').textContent).toBe('2');
  });

  it('rejects a redirected response and a response with no partials', async () => {
    dom.mount('<p id="one">-</p>');
    const redirected = new Response('<html><body>Login</body></html>');
    Object.defineProperty(redirected, 'redirected', { value: true });
    Object.defineProperty(redirected, 'url', { value: 'http://x/login' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => redirected)
    );
    await expect(fetchPartial('/x')).rejects.toMatchObject({
      reason: 'redirect',
      url: 'http://x/login',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<!DOCTYPE html><html></html>'))
    );
    await expect(fetchPartial('/x')).rejects.toMatchObject({
      reason: 'not-partial',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(''))
    );
    await expect(fetchPartial('/x')).resolves.toEqual({
      applied: [],
      missing: [],
    });
    expect($('one').textContent).toBe('-');
  });

  it('rejects without swapping on an error status', async () => {
    dom.mount('<p id="one">-</p>');
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response(render(partial('one', 'x')), { status: 500 })
      )
    );
    await expect(fetchPartial('/x')).rejects.toMatchObject({ status: 500 });
    expect($('one').textContent).toBe('-');
  });

  it('applies the partials of a 422 response (a form sent back with errors)', async () => {
    dom.mount('<p id="one">-</p>');
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            render(partial('one', { p: { text: 'Invalid email' } })),
            {
              status: 422,
            }
          )
      )
    );
    await expect(fetchPartial('/x')).resolves.toMatchObject({
      applied: ['one'],
    });
    expect($('one').textContent).toBe('Invalid email');
  });

  it('shows the address from Coherent-Location once the partials are applied', async () => {
    dom.mount('<p id="one">-</p>');
    const pushState = vi.fn();
    dom.window.location = { href: 'http://x/login', assign: vi.fn() };
    dom.window.history = { pushState };
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(render(partial('one', { p: { text: 'todos' } })), {
            headers: { 'coherent-location': '/todos' },
          })
      )
    );
    await fetchPartial('/login', { method: 'POST' });
    expect($('one').textContent).toBe('todos');
    expect(pushState).toHaveBeenCalledOnce();
    expect(String(pushState.mock.calls[0][2])).toBe('http://x/todos');
  });

  it('sets document.title from Coherent-Title', async () => {
    dom.mount('<p id="one">-</p>');
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(render(partial('one', { p: { text: 'todos' } })), {
            headers: {
              'coherent-title': encodeURIComponent('Tâches – 3 restantes'),
            },
          })
      )
    );
    await fetchPartial('/todos');
    expect(document.title).toBe('Tâches – 3 restantes');
  });

  it('navigates for real on Coherent-Redirect, applying nothing', async () => {
    dom.mount('<p id="one">-</p>');
    const assign = vi.fn();
    dom.window.location = { href: 'http://x/', assign };
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(render(partial('one', 'ignored')), {
            headers: { 'coherent-redirect': 'https://auth.example/oauth' },
          })
      )
    );
    await expect(fetchPartial('/x')).resolves.toEqual({
      applied: [],
      missing: [],
    });
    expect(assign).toHaveBeenCalledWith('https://auth.example/oauth');
    expect($('one').textContent).toBe('-');
  });
});

/** FormData stand-in for the shim DOM: iterates the given entries. */
function fakeFormData(entries) {
  return class FakeFormData {
    constructor(form, submitter) {
      this.form = form;
      this.submitter = submitter;
      this.entries = entries;
    }
    [Symbol.iterator]() {
      return this.entries[Symbol.iterator]();
    }
  };
}

describe('enablePartials()', () => {
  it('applies the partial events of data-coherent-events streams and closes them with their element', () => {
    dom.mount(
      '<div id="page"><ul id="todos" data-coherent-events="/todos"></ul></div>'
    );
    const sources = [];
    class FakeEventSource {
      constructor(url) {
        this.url = url;
        this.listeners = {};
        this.closed = false;
        sources.push(this);
      }
      addEventListener(type, fn) {
        this.listeners[type] = fn;
      }
      close() {
        this.closed = true;
      }
      emit(type, data) {
        this.listeners[type]?.({ data });
      }
    }
    const off = enablePartials({ EventSource: FakeEventSource });
    expect(sources.map((s) => s.url)).toEqual(['/todos']);

    sources[0].emit(
      'partial',
      render(
        partial(
          'todos',
          { li: { id: 'milk', text: 'Milk' } },
          { swap: 'append' }
        )
      )
    );
    expect($('todos').innerHTML).toBe('<li id="milk">Milk</li>');

    // A stream that replaces the list removes the element: its stream closes,
    // and the new element's stream opens.
    sources[0].emit(
      'partial',
      render(
        partial(
          'page',
          { ul: { id: 'other', 'data-coherent-events': '/other' } },
          { swap: 'inner' }
        )
      )
    );
    expect(sources[0].closed).toBe(true);
    expect(sources.map((s) => s.url)).toEqual(['/todos', '/other']);

    off();
    expect(sources[1].closed).toBe(true);
  });

  it('requests data-coherent-get / -post on click and marks the element busy', async () => {
    dom.mount(
      '<div><button id="add" data-coherent-post="/add"><span id="label">Add</span></button></div>'
    );
    let busy;
    const fetchStub = vi.fn(async () => {
      busy = $('add').getAttribute('aria-busy');
      return { applied: [], missing: [] };
    });
    const off = enablePartials({ fetch: fetchStub });

    const event = dom.fire($('label'), 'click');
    await Promise.resolve();
    expect(event.defaultPrevented).toBe(true);
    expect(fetchStub).toHaveBeenCalledWith(
      '/add',
      expect.objectContaining({ method: 'POST' })
    );
    expect(busy).toBe('true');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect($('add').hasAttribute('aria-busy')).toBe(false);

    off();
    dom.fire($('add'), 'click');
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it('loads data-coherent-trigger="load" elements once, including ones partials insert', async () => {
    dom.mount(
      '<div><div id="recs" data-coherent-get="/recs" data-coherent-trigger="load">Loading…</div></div>'
    );
    const calls = [];
    const fetchStub = vi.fn(async (url, init) => {
      calls.push(url);
      if (url === '/recs') {
        const updated = morph(
          $('recs'),
          Object.assign(document.createElement('div'), {
            innerHTML:
              '<div id="recs"><div id="more" data-coherent-get="/more" data-coherent-trigger="load"></div></div>',
          }).firstChild
        );
        init.onSwap(updated, 'recs');
      }
      return { applied: [], missing: [] };
    });
    enablePartials({ fetch: fetchStub });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toEqual(['/recs', '/more']);
  });

  it('submits a data-coherent-partial form, resetting it only after success', async () => {
    vi.stubGlobal('FormData', fakeFormData([['title', 'Milk']]));
    dom.mount(
      '<form id="f" action="/todos" method="post" data-coherent-partial data-coherent-reset><input></form>'
    );
    const form = $('f');
    form.reset = vi.fn();
    const calls = [];
    let fail = true;
    enablePartials({
      fetch: async (url, init) => {
        calls.push([url, init.method, String(init.body)]);
        if (fail) throw new Error('no');
        return { applied: [], missing: [] };
      },
    });
    const event = dom.fire(form, 'submit');
    expect(event.defaultPrevented).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(form.reset).not.toHaveBeenCalled();
    fail = false;
    dom.fire(form, 'submit');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(form.reset).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([
      ['/todos', 'POST', 'title=Milk'],
      ['/todos', 'POST', 'title=Milk'],
    ]);
  });

  it('sends multipart only for enctype="multipart/form-data", honouring the submitter', async () => {
    vi.stubGlobal('FormData', fakeFormData([['q', 'a b']]));
    dom.mount(
      '<form id="f" action="/save" method="post" data-coherent-partial>' +
        '<button id="go" formaction="/other" formenctype="multipart/form-data">Go</button></form>'
    );
    const calls = [];
    enablePartials({
      fetch: async (url, init) => {
        calls.push([url, init.method, init.body instanceof FormData]);
        return { applied: [], missing: [] };
      },
    });
    dom.fire($('f'), 'submit');
    dom.fire($('f'), 'submit', { submitter: $('go') });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toEqual([
      ['/save', 'POST', false],
      ['/other', 'POST', true],
    ]);
  });

  it('replaces the action query for GET forms and ignores method="dialog"', async () => {
    vi.stubGlobal('FormData', fakeFormData([['q', 'cat']]));
    document.baseURI = 'http://example.test/';
    dom.mount(
      '<div><form id="g" action="/search?q=old&page=2" data-coherent-partial></form>' +
        '<form id="d" method="dialog" data-coherent-partial></form></div>'
    );
    const urls = [];
    enablePartials({
      fetch: async (url) => {
        urls.push(url);
        return { applied: [], missing: [] };
      },
    });
    dom.fire($('g'), 'submit');
    const dialog = dom.fire($('d'), 'submit');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(urls).toEqual(['http://example.test/search?q=cat']);
    expect(dialog.defaultPrevented).toBe(false);
  });

  it('leaves modifier and middle clicks to the browser, and skips other origins', async () => {
    dom.mount(
      '<div><a id="a" href="/x" data-coherent-get="/x">x</a><a id="o" data-coherent-get="https://evil.test/x">o</a></div>'
    );
    document.location = {
      origin: 'http://example.test',
      href: 'http://example.test/',
    };
    const fetchStub = vi.fn(async () => ({ applied: [], missing: [] }));
    enablePartials({ fetch: fetchStub });
    expect(dom.fire($('a'), 'click', { metaKey: true }).defaultPrevented).toBe(
      false
    );
    expect(dom.fire($('a'), 'click', { button: 1 }).defaultPrevented).toBe(
      false
    );
    dom.fire($('o'), 'click');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetchStub).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining('cross-origin')
    );
    dom.fire($('a'), 'click');
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it('dispatches coherent:partial-error when a request fails', async () => {
    dom.mount('<button id="b" data-coherent-get="/b">b</button>');
    const errors = [];
    document.addEventListener('coherent:partial-error', (event) =>
      errors.push(event.detail.error.message)
    );
    enablePartials({
      fetch: async () => {
        throw new Error('offline');
      },
    });
    dom.fire($('b'), 'click');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(errors).toEqual(['offline']);
  });
});
