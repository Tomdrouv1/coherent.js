/**
 * Record what a model and its tools did on real questions, and play it back
 * later at the speed it happened: for a demo on a site that has no model
 * (coherentjs.dev/demo/agent), and for tests on real answers.
 *
 * Only the model's output and the tools' results are recorded. On playback
 * everything else runs for real: @coherent.js/ai parses the stream, checks
 * each block against the catalog and renders it in untrusted mode, and the
 * app streams it to the page. No Node API here, so it runs in a browser.
 */

/** Chunks closer than this to the previous one are merged when recorded. */
const MERGE_MS = 50;

const now = () => performance.now();

/**
 * A model that answers like `model` and keeps each call: `chat` replies
 * with how long they took, `stream` chunks with when they came.
 *
 * @param {{ name?: string, stream: Function, chat?: Function }} model
 * @returns {{ name?: string, stream: Function, chat: Function, calls: object[] }}
 */
export function recordModel(model) {
  const calls = [];
  return {
    name: model.name,
    calls,
    async *stream(request) {
      const started = now();
      const chunks = [];
      calls.push({ kind: 'stream', chunks });
      for await (const text of model.stream(request)) {
        const at = Math.round(now() - started);
        const last = chunks.at(-1);
        if (last && at - last[0] < MERGE_MS) last[1] += text;
        else chunks.push([at, text]);
        yield text;
      }
    },
    async chat(request) {
      const started = now();
      const reply = await model.chat(request);
      calls.push({
        kind: 'chat',
        ms: Math.round(now() - started),
        content: reply.message.content ?? '',
        toolCalls: reply.toolCalls.map(({ name, arguments: args }) => ({
          name,
          arguments: args,
        })),
      });
      return reply;
    },
  };
}

/**
 * The same tools, each keeping its runs: arguments, result or error, time.
 *
 * @param {Record<string, { run: Function, label?: Function }>} tools
 * @returns {{ tools: Record<string, object>, runs: object[] }}
 */
export function recordTools(tools) {
  const runs = [];
  const wrapped = Object.fromEntries(
    Object.entries(tools).map(([name, tool]) => [
      name,
      {
        ...tool,
        async run(args, options) {
          const started = now();
          const entry = {
            name,
            arguments: args,
            label: tool.label?.(args) ?? name,
          };
          runs.push(entry);
          try {
            const value = await tool.run(args, options);
            entry.result =
              typeof value === 'string' ? value : JSON.stringify(value);
            return value;
          } catch (error) {
            entry.error = error.message;
            throw error;
          } finally {
            entry.ms = Math.round(now() - started);
          }
        },
      },
    ])
  );
  return { tools: wrapped, runs };
}

/**
 * A model that plays `calls` back in order, as `recordModel` kept them, with
 * the recorded delays divided by `speed`. A call of another kind than the
 * next recorded one, or one past the end, throws: the answer is then not
 * the recorded one.
 *
 * @param {{ calls: object[], name?: string, speed?: number }} options
 */
export function replayModel({ calls, name = 'recording', speed = 1 }) {
  let next = 0;
  const take = (kind) => {
    const call = calls[next];
    if (call?.kind !== kind)
      throw new Error(
        `This answer was not recorded (call ${next + 1} is a ${kind}, the recording has ${call ? `a ${call.kind}` : 'no more calls'})`
      );
    next += 1;
    return call;
  };
  return {
    name,
    async *stream({ signal } = {}) {
      const { chunks } = take('stream');
      let elapsed = 0;
      for (const [at, text] of chunks) {
        await sleep((at - elapsed) / speed, signal);
        elapsed = at;
        if (signal?.aborted) return;
        yield text;
      }
    },
    async chat({ signal } = {}) {
      const call = take('chat');
      await sleep(call.ms / speed, signal);
      const toolCalls = call.toolCalls.map((toolCall, index) => ({
        id: `call_${next}_${index}`,
        ...toolCall,
      }));
      return {
        message: {
          role: 'assistant',
          content: call.content,
          ...(toolCalls.length > 0 && {
            tool_calls: toolCalls.map(
              ({ id, name: tool, arguments: args }) => ({
                id,
                function: { name: tool, arguments: args },
              })
            ),
          }),
        },
        toolCalls,
      };
    },
  };
}

/**
 * Tools that give back the recorded result of a run with the same
 * arguments, after the recorded time; any other run fails, as a tool would.
 *
 * @param {{ specs: Record<string, { description: string, parameters?: object }>, runs: object[], speed?: number }} options
 */
export function replayTools({ specs, runs, speed = 1 }) {
  const key = (name, args) => `${name} ${JSON.stringify(sorted(args ?? {}))}`;
  const recorded = new Map(
    runs.map((run) => [key(run.name, run.arguments), run])
  );
  return Object.fromEntries(
    Object.entries(specs).map(([name, spec]) => [
      name,
      {
        ...spec,
        label: (args) => recorded.get(key(name, args))?.label ?? name,
        async run(args, { signal } = {}) {
          const run = recorded.get(key(name, args));
          if (!run) throw new Error('Not in the recording');
          await sleep(run.ms / speed, signal);
          if (run.error !== undefined) throw new Error(run.error);
          return run.result;
        },
      },
    ])
  );
}

/**
 * The agent app's model and tools from a recording made by record.js. A
 * recorded question gets the answer recorded for it; any other question
 * gets `fallback`, a raw answer written for the catalog, without tools.
 *
 *   const replay = replayRecording(recording, { fallback });
 *   createAgentApp({ createModel: replay.createModel, tools: replay.tools });
 *
 * @param {{ model: string, tools: Record<string, object>, sessions: { question: string, calls: object[], runs: object[] }[] }} recording
 * @param {{ fallback: string, speed?: number }} options
 */
export function replayRecording(recording, { fallback, speed = 1 }) {
  const sessions = new Map(
    recording.sessions.map((session) => [normalize(session.question), session])
  );
  const name = recording.model;
  const notRecorded = {
    name,
    chat: async () => ({
      message: { role: 'assistant', content: 'ready' },
      toolCalls: [],
    }),
    async *stream() {
      yield fallback;
    },
  };
  return {
    questions: recording.sessions.map((session) => session.question),
    tools: replayTools({
      specs: recording.tools,
      runs: recording.sessions.flatMap((session) => session.runs),
      speed,
    }),
    /** A model for one turn: it picks its session on the first call. */
    createModel() {
      let model;
      const pick = (request) => {
        if (!model) {
          const session = sessions.get(normalize(lastQuestion(request)));
          model = session
            ? replayModel({ calls: session.calls, name, speed })
            : notRecorded;
        }
        return model;
      };
      return {
        name,
        stream: (request) => pick(request).stream(request),
        chat: (request) => pick(request).chat(request),
      };
    },
  };
}

function lastQuestion({ messages = [] }) {
  return messages.findLast((message) => message.role === 'user')?.content ?? '';
}

function normalize(text) {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** `value` with object keys sorted, so equal arguments compare equal. */
function sorted(value) {
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((name) => [name, sorted(value[name])])
  );
}

function sleep(ms, signal) {
  if (!(ms > 0) || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });
}
