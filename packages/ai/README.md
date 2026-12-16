# @coherent.js/ai (experimental, 0.x)

A model answers with UI instead of prose. It fills the props of a component
catalog (or writes Coherent elements directly), and every block is checked,
rendered with `render(tree, { untrusted: true })` and handed over as soon as
the model has finished writing it.

Experimental: it is grown in [examples/ai-agent](../../examples/ai-agent),
and its 0.x minor versions may break the API until it settles. It ships
without TypeScript types for now.

```bash
npm install @coherent.js/ai @coherent.js/core
```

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
- `generate({ model, catalog, messages, tools, maxToolRounds = 4, retries = 1, signal, system })`
  yields `block` (with `html`), `retrying`, `invalid`, then `done` (stats and
  the raw text) or `failed`. Invalid blocks are repaired after the answer is
  complete, with the validation errors fed back to the model. With `tools`,
  `tool-call` and `tool-result` events come first (see below).
- `ollama({ url, model, options, think })`: `stream()` posts `/api/chat`
  with the answer's schema as `format`; `chat()` posts the tools without
  one. `listOllamaModels({ url })` reads `/api/tags`.
- `openaiCompatible({ baseUrl, model, apiKey, headers, body, strict, usage })`:
  the same two calls against any OpenAI-compatible Chat Completions API
  (`baseUrl` defaults to `https://api.openai.com/v1`; llama.cpp's
  `llama-server`, vLLM, LM Studio and Ollama's `/v1` serve one too).
  `stream()` sends the schema as `response_format` (`json_schema`, `strict`
  off by default: OpenAI's strict mode wants every property in `required`)
  and the tools with `tool_choice: "none"`; `chat()` assembles the streamed
  tool calls. `body` adds fields to every request, such as `temperature` or
  `reasoning_effort`; `lastStats.reasoningChars` shows how much a thinking
  model wrote before answering. Checked against Ollama 0.40.22's `/v1` with
  gemma4:26b: catalog answers, tool calls and repairs all worked.
- `mockModel({ answers })`: a scripted model for tests; an answer can be
  `{ toolCalls: [{ name, arguments }] }`.

## Tools

```js
const tools = {
  read_file: {
    description: 'Read a file from the notes folder',
    parameters: { type: 'object', required: ['path'], properties: { path: { type: 'string' } } },
    run: ({ path }, { signal }) => readNote(path),
  },
};
for await (const event of generate({ model, catalog, messages, tools })) ...
```

Ollama (0.40.22, measured on gemma4, qwen3.8 and mistral-nemo) returns no
tool call when the request also has a `format` schema: the models wrote the
call, or a made-up answer, as JSON text. So the tools run first, in calls
without `format`, until the model stops calling them (at most
`maxToolRounds`), and the answer is then asked for with their results in
view. A tool call arrived whole in the first streamed chunk on all three, so
a reply that starts with text ends that phase at once instead of being
written out.

A tool's arguments are checked against its `parameters` schema. An unknown
tool, invalid arguments or a tool that throws gives a `tool-result` with
`ok: false` and the reason, which the model reads. Results are cut at 8,000
characters. What a tool returns is untrusted text the model reads: the
answer is still rendered in untrusted mode, but a page can steer what the
model says.
- `streamBlocks(chunks)` / `createScanner()`: the incremental parser of
  `{ "blocks": [...] }`.

## Why a catalog by default

Ollama turns `format` into a grammar with llama.cpp's schema converter, whose
[README](https://github.com/ggml-org/llama.cpp/blob/master/grammars/README.md)
says nested `$ref`s are broken and unsupported keywords are skipped without a
warning. A flat catalog schema is one the grammar can actually enforce; the
node schema is probably only partly enforced, so the validator and untrusted
render are what keep a free tree safe. The agent app measures both.
