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
ollama pull qwen3:8b            # any model works, pick one on /settings
pnpm install && pnpm build
OLLAMA_MODEL=qwen3:8b node examples/ai-agent/server.js
# http://localhost:3100
```

`OLLAMA_URL` (default `http://localhost:11434`), `PORT` (default 3100) and
`OLLAMA_THINK=1` (let a thinking model think first) are optional, and so
are `OLLAMA_NUM_CTX` (default 16384) and `OLLAMA_NUM_PREDICT` (default 4096):
without them Ollama loads a model at its full context length, which on a
36 GB Mac pushed mistral-nemo half onto the CPU. An answer that takes more
than two minutes is shown as failed.

To compare models: `OLLAMA_MODEL=<name> node examples/ai-agent/bench.js`
(5 prompts in both modes, one JSON line per run, a summary on stderr). The server
listens on 127.0.0.1 only: there is no login.

Tests run on a scripted model: `pnpm --filter coherent-example-ai-agent test`.
