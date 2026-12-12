import { describe, it, expect } from 'vitest';
import {
  defineCatalog,
  freeTree,
  generate,
  mockModel,
  toHtml,
} from '../src/index.js';

const catalog = defineCatalog({
  note: {
    description: 'A short note.',
    props: {
      type: 'object',
      required: ['text'],
      properties: { text: { type: 'string' }, href: { type: 'string' } },
    },
    view: ({ text, href }) =>
      href ? { a: { href, text } } : { p: { className: 'note', text } },
  },
});

async function collect(iterable) {
  const out = [];
  for await (const value of iterable) out.push(value);
  return out;
}

const answer = (...blocks) => JSON.stringify({ blocks });

describe('defineCatalog', () => {
  it('gives the model a flat schema: one object per component, no $ref', () => {
    expect(JSON.stringify(catalog.schema)).not.toContain('$ref');
    expect(
      catalog.schema.properties.blocks.items.anyOf[0].properties.type
    ).toEqual({ const: 'note' });
  });

  it('rejects unknown components, unknown props and wrong types', () => {
    expect(catalog.toTree({ type: 'chart' }).errors[0]).toMatch(/one of: note/);
    expect(catalog.toTree({ type: 'note', text: 1 }).errors).toHaveLength(1);
    expect(
      catalog.toTree({ type: 'note', text: 'a', onclick: 'x' }).errors[0]
    ).toMatch(/onclick/);
  });
});

describe('toHtml', () => {
  it('renders the view in untrusted mode, so a javascript: URL from the model is refused', () => {
    expect(toHtml(catalog, { type: 'note', text: '<b>hi</b>' }).html).toBe(
      '<p class="note">&lt;b&gt;hi&lt;/b&gt;</p>'
    );
    expect(
      toHtml(catalog, { type: 'note', text: 'x', href: 'javascript:alert(1)' })
        .errors[0]
    ).toMatch(/javascript|URL|scheme/i);
  });

  it('in free-tree mode, refuses script tags and raw html the schema lets through', () => {
    const tree = freeTree();
    expect(toHtml(tree, { p: { text: 'ok' } }).html).toBe('<p>ok</p>');
    expect(toHtml(tree, { script: 'alert(1)' }).errors[0]).toMatch(/script/);
    expect(
      toHtml(tree, { div: { html: '<img src=x onerror=alert(1)>' } }).errors
    ).toBeDefined();
    expect(toHtml(tree, { div: 'a', p: 'b' }).errors).toBeDefined();
  });
});

describe('generate', () => {
  it('yields each valid block as HTML, then stats', async () => {
    const model = mockModel({
      answers: [
        answer({ type: 'note', text: 'one' }, { type: 'note', text: 'two' }),
      ],
    });
    const events = await collect(
      generate({ model, catalog, messages: [{ role: 'user', content: 'hi' }] })
    );
    expect(events.map((event) => event.type)).toEqual([
      'block',
      'block',
      'done',
    ]);
    expect(events[1].html).toBe('<p class="note">two</p>');
    expect(events[2].stats).toMatchObject({
      blocks: 2,
      invalid: 0,
      retries: 0,
    });
  });

  it('sends the schema as format and describes the catalog in the system prompt', async () => {
    const model = mockModel({ answers: [answer({ type: 'note', text: 'x' })] });
    await collect(
      generate({ model, catalog, messages: [{ role: 'user', content: 'hi' }] })
    );
    expect(model.calls[0].schema).toBe(catalog.schema);
    expect(model.calls[0].messages[0]).toMatchObject({ role: 'system' });
    expect(model.calls[0].messages[0].content).toContain(
      '"note": A short note.'
    );
    expect(model.calls[0].messages.at(-1)).toEqual({
      role: 'user',
      content: 'hi',
    });
  });

  it('repairs an invalid block once the answer is complete, with the errors fed back', async () => {
    const model = mockModel({
      answers: [
        answer({ type: 'note', text: 3 }, { type: 'note', text: 'fine' }),
        answer({ type: 'note', text: 'fixed' }),
      ],
    });
    const events = await collect(generate({ model, catalog, messages: [] }));
    expect(events.map((event) => [event.type, event.index])).toEqual([
      ['retrying', 0],
      ['block', 1],
      ['block', 0],
      ['done', undefined],
    ]);
    expect(events[2]).toMatchObject({
      html: '<p class="note">fixed</p>',
      attempts: 2,
    });
    expect(model.calls[1].messages.at(-1).content).toMatch(
      /text: Expected string/
    );
    expect(model.calls[1].messages.at(-2).role).toBe('assistant');
    expect(events[3].stats).toMatchObject({
      blocks: 2,
      invalid: 0,
      retries: 1,
    });
  });

  it('gives up after the retries and says why', async () => {
    const bad = answer({ type: 'note' });
    const model = mockModel({ answers: [bad, bad] });
    const events = await collect(generate({ model, catalog, messages: [] }));
    expect(events.map((event) => event.type)).toEqual([
      'retrying',
      'invalid',
      'done',
    ]);
    expect(events[1].errors.join()).toMatch(/text/);
    expect(events[2].stats).toMatchObject({
      blocks: 0,
      invalid: 1,
      retries: 1,
    });
  });

  it('with retries: 0, settles an invalid block without asking the model again', async () => {
    const model = mockModel({ answers: [answer({ type: 'nope' })] });
    const events = await collect(
      generate({ model, catalog, messages: [], retries: 0 })
    );
    expect(events.map((event) => event.type)).toEqual(['invalid', 'done']);
    expect(model.calls).toHaveLength(1);
  });

  it('reports output that is not a blocks object, with the raw text, after the blocks it got', async () => {
    const model = mockModel({
      answers: ['{"blocks":[{"type":"note","text":"a"}, oops'],
    });
    const events = await collect(generate({ model, catalog, messages: [] }));
    expect(events.map((event) => event.type)).toEqual(['block', 'failed']);
    expect(events[1].raw).toContain(', oop');
  });

  it('stops quietly when aborted', async () => {
    const controller = new globalThis.AbortController();
    const model = {
      async *stream({ signal }) {
        yield '{"blocks":[{"type":"note","text":"a"},';
        controller.abort();
        if (signal.aborted)
          throw new globalThis.DOMException('aborted', 'AbortError');
      },
    };
    const events = await collect(
      generate({ model, catalog, messages: [], signal: controller.signal })
    );
    expect(events.map((event) => event.type)).toEqual(['block']);
  });

  it('gives up on an answer that never ends, with the text so far', async () => {
    const model = {
      async *stream({ signal }) {
        yield '{"blocks":[{"type":"note","text":"a"},';
        while (!signal.aborted) {
          yield ' ';
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
      },
    };
    const events = await collect(
      generate({ model, catalog, messages: [], timeoutMs: 50 })
    );
    expect(events.map((event) => event.type)).toEqual(['block', 'failed']);
    expect(events[1].error).toBe('The model did not finish within 0.05 s');
    expect(events[1].raw).toMatch(/^\{"blocks"/);
  });
});
