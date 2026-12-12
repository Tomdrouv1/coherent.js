# @coherent.js/ai (private, v0)

A model answers with UI instead of prose. It fills the props of a component
catalog (or writes Coherent elements directly), and every block is checked,
rendered with `render(tree, { untrusted: true })` and handed over as soon as
the model has finished writing it.

Not published: it is grown in [examples/ai-agent](../../examples/ai-agent)
until the API settles.

```js
import { defineCatalog, generate, ollama } from '@coherent.js/ai';

const catalog = defineCatalog({
  card: {
    description: 'A titled box of text.',
    props: {
      required: ['title', 'body'],
      properties: { title: { type: 'string' }, body: { type: 'string' } },
    },
    view: ({ title, body }) => ({ section: { children: [{ h3: title }, { p: body }] } }),
  },
});

for await (const event of generate({
  model: ollama({ model: 'qwen3:8b' }),
  catalog,
  messages: [{ role: 'user', content: 'Explain HTTP caching' }],
})) {
  if (event.type === 'block') send(event.html);
}
```

## Pieces

- `defineCatalog(entries)`: each entry is `{ description, props, view }`,
  `props` a JSON Schema object (`required`, `properties`), `view` a plain
  function from props to a Coherent tree. The schema sent to the model is one
  flat `anyOf` of objects told apart by a `type` const, with no `$ref`.
- `freeTree()`: the model writes Coherent elements, checked against
  `@coherent.js/core/schema.json`. Its schema has nested `$ref`s.
- `generate({ model, catalog, messages, retries = 1, signal, system })`
  yields `block` (with `html`), `retrying`, `invalid`, then `done` (stats and
  the raw text) or `failed`. Invalid blocks are repaired after the answer is
  complete, with the validation errors fed back to the model.
- `ollama({ url, model, options, think })`: streams `/api/chat` with the
  answer's schema as `format`. `listOllamaModels({ url })` reads `/api/tags`.
- `mockModel({ answers })`: a scripted model for tests.
- `streamBlocks(chunks)` / `createScanner()`: the incremental parser of
  `{ "blocks": [...] }`.

## Why a catalog by default

Ollama turns `format` into a grammar with llama.cpp's schema converter, whose
[README](https://github.com/ggml-org/llama.cpp/blob/master/grammars/README.md)
says nested `$ref`s are broken and unsupported keywords are skipped without a
warning. A flat catalog schema is one the grammar can actually enforce; the
node schema is probably only partly enforced, so the validator and untrusted
render are what keep a free tree safe. The agent app measures both.

## Limits

- `untrusted: true` still renders `<form>`, `formaction` and `form=`, so a
  free tree can show a button that posts to one of the app's own routes. The
  catalog mode has no form component.
