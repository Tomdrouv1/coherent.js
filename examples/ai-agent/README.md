# Coherent agent (Ollama)

A local chat whose model answers with UI: cards, checklists, tables, stats
and callouts from a small catalog, or raw Coherent elements in "free tree"
mode. Each block is validated, rendered in untrusted mode and streamed to the
page as soon as the model finishes it; an invalid block is sent back to the
model once with the errors. Every answer has an inspector with the raw JSON,
the repairs and the timing.

Built on `@coherent.js/app` (an `events` route streams the blocks,
`ctx.defer` covers browsers without JavaScript) and `@coherent.js/ai`.

```bash
ollama pull gemma4:26b           # any model works, pick one on /settings
pnpm install && pnpm build
OLLAMA_MODEL=gemma4:26b OLLAMA_THINK=0 node examples/ai-agent/server.js
# http://localhost:3100
```

Any server with an OpenAI-compatible Chat Completions API works too
(llama.cpp's `llama-server`, vLLM, LM Studio, OpenAI): set `OPENAI_BASE_URL`
and `OPENAI_MODEL`, and `OPENAI_API_KEY` if the server wants one. The model is
then fixed and /settings only shows it. `OPENAI_REASONING_EFFORT` is sent as
`reasoning_effort`: on Ollama's `/v1`, gemma4 thinks by default, and `none`
halved its output tokens (checked on Ollama 0.40.22). With a hosted API, the questions, and
the files and pages the tools read, leave your machine.

```bash
OPENAI_BASE_URL=http://localhost:8080/v1 OPENAI_MODEL=gemma node examples/ai-agent/server.js
```

`OLLAMA_URL` (default `http://localhost:11434`) and `PORT` (default 3100)
are optional. `OLLAMA_THINK=0` or `1` turns a thinking model's thinking off
or on; unset, the model keeps its own default, and gemma4 thinks by default.
`OLLAMA_NUM_CTX` (default 16384) and `OLLAMA_NUM_PREDICT` (default 4096)
cap the context and the output: without them Ollama loads a model at its
full context length, which on a 36 GB Mac pushed mistral-nemo half onto the
CPU. An answer that takes more than two minutes is shown as failed.

Measured on an M4 Max with 36 GB (5 prompts, 16k context, thinking off):

| Model (size)          | Catalog: invalid / failed | First block | Answer | Free tree: failed |
| --------------------- | ------------------------- | ----------- | ------ | ----------------- |
| gemma4:26b (16 GB)    | 0 / 0 (33 blocks)         | 1.3 s       | 8.2 s  | 2/5               |
| mistral-nemo (7 GB)   | 0 / 0 (23 blocks)         | 2.7 s       | 7.8 s  | 0/5               |
| qwen3.8:27b (18 GB)   | 0 / 0 (21 blocks)         | 7.4 s       | 15 s   | 1/5               |

gemma4 shows the first block soonest and writes the richest answers (stats,
tables and warnings beside the checklists); with thinking on, its first
block took 15 s. mistral-nemo is the pick for a smaller machine. In free
tree mode, failures are answers that kept writing blocks until the output
cap, and invalid blocks are mostly elements with more than one key: the
grammar Ollama builds from the schema does not enforce `maxProperties` or
`propertyNames`.

## Tools

```bash
AGENT_FOLDER=~/notes AGENT_WEB=1 OLLAMA_MODEL=gemma4:26b OLLAMA_THINK=0 node examples/ai-agent/server.js
```

`AGENT_FOLDER` lets the model list and read the files of that folder
(`list_files`, `read_file`): paths that lead outside it, through `..` or a
symbolic link, are refused, and so are binary files and files over 1 MB.
`AGENT_WEB=1` lets it open web pages (`fetch_page`): http and https only,
text only, 2 MB at most, and never a host that resolves to a local or
private address, redirects included, since the agent runs next to Ollama and
other local services. Each answer lists the tools the model called, with
what they returned. All tools only read.

With `BENCH_TOOLS=1` (5 prompts, 3 needing a file, 2 needing none), gemma4
called the right tools every time and quoted the files in all 3 answers, in
3.2 s per answer. qwen3.8 also read files for the 2 prompts that needed none
and took 28 s. mistral-nemo once called a tool with a wrong path, then made
up the file's content. gemma4 also read a live web page into a correct table
and refused `http://localhost:11434` without inventing an answer.

To compare models: `OLLAMA_MODEL=<name> node examples/ai-agent/bench.js`
(5 prompts in both modes, one JSON line per run, a summary on stderr). The server
listens on 127.0.0.1 only and answers only requests addressed to
`localhost`, `127.0.0.1` or `[::1]` on its port: there is no login, and a
website that points its own domain at 127.0.0.1 (DNS rebinding) would
otherwise pass the Origin check and could ask the agent to read your files.

## Recorded demo

[coherentjs.dev/demo/agent](https://coherentjs.dev/demo/agent/) runs this
app in a service worker, on a static site with no model: `record.js` ran the
demo questions once on a real model and kept its output (each streamed chunk
with when it came, each tool-call round) and the tools' results, and
`recording.js` plays them back at the speed they came. Only the model is
replaced: `@coherent.js/ai` still parses, validates and renders every block,
and the app still streams them. A question that wasn't recorded gets a
callout saying so.

```bash
OLLAMA_MODEL=gemma4:26b OLLAMA_THINK=0 \
  node examples/ai-agent/record.js examples/ai-agent/recordings/gemma4-26b.json
```

`--only 2` records the second question again and keeps the other answers,
as long as the model, Ollama version, machine and settings haven't changed.
The file tools read a folder of made-up notes created for the run, and the
web tool opens coherentjs.dev. `createAgentApp` takes the options the demo
needs: `base` (the path it is mounted under), `notice` (shown on every page),
`suggestions` (questions offered as buttons) and `fixedSettings`.

Tests run on a scripted model: `pnpm --filter coherent-example-ai-agent test`.
