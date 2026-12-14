/**
 * The agent's pages: plain functions returning plain objects. A turn renders
 * the same way in the full page, in each streamed update and at the end.
 */

const CSS = `
:root { font-family: system-ui, sans-serif; color-scheme: light dark; }
body { margin: 0; }
header { display: flex; gap: 1rem; align-items: center; padding: .75rem 1.5rem; border-bottom: 1px solid #8884; }
header nav { display: flex; gap: 1rem; margin-left: auto; }
main { max-width: 52rem; margin: 0 auto; padding: 1rem 1.5rem 8rem; }
.meta { color: #888; font-size: .85rem; }
.turn { margin: 1.5rem 0; }
.question { background: #8882; border-radius: .75rem; padding: .5rem .9rem; width: fit-content; max-width: 80%; margin-left: auto; white-space: pre-wrap; }
.blocks { display: grid; gap: .75rem; margin-top: .75rem; }
.block section, .block aside { border: 1px solid #8884; border-radius: .6rem; padding: .75rem 1rem; }
.block h3 { margin: 0 0 .5rem; font-size: 1rem; }
.block p { margin: .4rem 0; }
.block table { border-collapse: collapse; width: 100%; }
.block th, .block td { text-align: left; padding: .3rem .5rem; border-bottom: 1px solid #8883; }
.ui-checklist ul { list-style: none; padding: 0; }
.ui-stat .value { font-size: 2rem; font-weight: 700; display: block; }
.ui-callout.warning { border-color: #d97706; }
.ui-callout.tip { border-color: #059669; }
.pending { color: #888; font-style: italic; }
.steps { margin: 0; padding-left: 1.25rem; color: #888; font-size: .9rem; }
.steps details { margin: 0; }
.failed-step summary { color: #dc2626; }
.invalid, .failed { border: 1px dashed #dc2626; border-radius: .6rem; padding: .5rem 1rem; color: #dc2626; }
details { margin-top: .5rem; font-size: .85rem; }
pre { overflow: auto; background: #8881; padding: .75rem; border-radius: .5rem; max-height: 24rem; }
form.ask { position: fixed; bottom: 0; left: 0; right: 0; display: flex; gap: .5rem; padding: 1rem max(1.5rem, calc(50% - 26rem)); background: Canvas; border-top: 1px solid #8884; }
form.ask textarea { flex: 1; font: inherit; padding: .5rem; min-height: 2.5rem; }
label { display: block; margin: .75rem 0 .25rem; }
`;

export const Layout = ({ title, children }) => ({
  html: {
    lang: 'en',
    children: [
      {
        head: {
          children: [
            { meta: { charset: 'utf-8' } },
            {
              meta: {
                name: 'viewport',
                content: 'width=device-width, initial-scale=1',
              },
            },
            { title: title ? `${title} · Coherent agent` : 'Coherent agent' },
            { style: { html: CSS } },
            {
              script: {
                type: 'module',
                html: "import { enablePartials } from '/coherent-partial.js'; enablePartials();",
              },
            },
          ],
        },
      },
      {
        body: {
          children: [
            {
              header: {
                children: [
                  { strong: 'Coherent agent' },
                  {
                    nav: {
                      children: [
                        { a: { href: '/', text: 'Chat' } },
                        { a: { href: '/settings', text: 'Settings' } },
                      ],
                    },
                  },
                ],
              },
            },
            { main: { children } },
          ],
        },
      },
    ],
  },
});

/** @param {{ turns: object[], settings: object, tools: Record<string, object>, defer: Function, pending: Map<number, Promise<void>> }} props */
export const ChatPage = ({ turns, settings, tools, defer, pending }) => [
  {
    p: {
      className: 'meta',
      children: [
        `${settings.model || 'no model chosen'} · ${settings.mode === 'free-tree' ? 'free tree' : 'catalog'} mode · ${toolSummary(tools)} · `,
        { a: { href: '/settings', text: 'change' } },
      ],
    },
  },
  {
    div: {
      id: 'log',
      children: turns.map((turn) =>
        pending.has(turn.id)
          ? defer(pending.get(turn.id), () => Turn(turn), {
              fallback: Turn(turn),
            })
          : Turn(turn)
      ),
    },
  },
  turns.length > 0 && {
    form: {
      method: 'post',
      action: '/reset',
      'data-coherent-partial': true,
      children: [{ button: { text: 'Clear the conversation' } }],
    },
  },
  {
    form: {
      className: 'ask',
      method: 'post',
      action: '/',
      'data-coherent-partial': true,
      'data-coherent-reset': true,
      children: [
        {
          textarea: {
            name: 'message',
            required: true,
            placeholder:
              'Ask for something to look at: a plan, a comparison, a checklist…',
            'aria-label': 'Message',
          },
        },
        { button: { text: 'Send' } },
      ],
    },
  },
];

/** Whether the turn has its last event, even if the run loop hasn't flagged it yet. */
export const isFinished = (turn) =>
  turn.finished ||
  turn.events.some(({ type }) => type === 'done' || type === 'failed');

export const Turn = (turn) => {
  const finished = isFinished(turn);
  return {
    article: {
      id: `turn-${turn.id}`,
      className: 'turn',
      ...(!finished && {
        'data-coherent-events': `/turns/${turn.id}`,
        'aria-busy': 'true',
      }),
      children: [
        { div: { className: 'question', text: turn.question } },
        Blocks(turn),
        finished
          ? Inspector(turn)
          : { p: { className: 'pending', text: 'Answering…' } },
      ],
    },
  };
};

export const Blocks = (turn) => ({
  div: {
    id: `turn-${turn.id}-blocks`,
    className: 'blocks',
    children: [Steps(turn.events), ...slots(turn.events).map(Slot)],
  },
});

/** The tools the model called, each with its result once it has one. */
function Steps(events) {
  const results = new Map(
    events
      .filter(({ type }) => type === 'tool-result')
      .map((result) => [result.id, result])
  );
  const calls = events.filter(({ type }) => type === 'tool-call');
  if (calls.length === 0) return null;
  return {
    ol: {
      className: 'steps',
      children: calls.map((call) => Step(call, results.get(call.id))),
    },
  };
}

function Step(call, result) {
  const label = call.label ?? call.name;
  if (!result) return { li: { className: 'pending', text: `${label}…` } };
  return {
    li: {
      className: result.ok ? 'step' : 'step failed-step',
      children: {
        details: {
          children: [
            { summary: result.ok ? label : `${label}: failed` },
            { pre: { text: clip(result.content, 2000) } },
          ],
        },
      },
    },
  };
}

function clip(text, max) {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** The latest state of each block, in answer order, and the failure if any. */
function slots(events) {
  const byIndex = new Map();
  const rest = [];
  for (const event of events) {
    if (event.type === 'tool-call' || event.type === 'tool-result') continue;
    if ('index' in event) byIndex.set(event.index, event);
    else if (event.type === 'failed') rest.push(event);
  }
  return [...[...byIndex.values()].sort((a, b) => a.index - b.index), ...rest];
}

function Slot(event) {
  if (event.type === 'block') {
    // event.html was rendered with { untrusted: true } by @coherent.js/ai.
    return { div: { className: 'block', html: event.html } };
  }
  if (event.type === 'retrying')
    return {
      div: { className: 'block pending', text: 'Fixing an invalid block…' },
    };
  if (event.type === 'invalid') {
    return {
      div: {
        className: 'block invalid',
        children: [
          { strong: 'The model sent a block that could not be shown:' },
          { ul: { children: event.errors.map((error) => ({ li: error })) } },
        ],
      },
    };
  }
  return {
    div: {
      className: 'block failed',
      text: `The answer could not be read: ${event.error}`,
    },
  };
}

function Inspector(turn) {
  const done = turn.events.find(({ type }) => type === 'done');
  const failed = turn.events.find(({ type }) => type === 'failed');
  const raw = done?.stats.raw ?? failed?.raw ?? '';
  const tools = done?.stats.toolCalls
    ? `${done.stats.toolCalls} tool ${done.stats.toolCalls === 1 ? 'call' : 'calls'}, `
    : '';
  const summary = done
    ? `${tools}${done.stats.blocks} blocks, ${done.stats.invalid} invalid, ${done.stats.retries} ${done.stats.retries === 1 ? 'retry' : 'retries'}, ${(done.stats.ms / 1000).toFixed(1)} s`
    : 'failed';
  return {
    details: {
      children: [
        { summary: `Inspector: ${summary} · ${turn.modelName} · ${turn.mode}` },
        { pre: { text: pretty(raw) } },
      ],
    },
  };
}

function pretty(raw) {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

function toolSummary(tools) {
  const names = Object.keys(tools);
  return names.length > 0 ? `tools: ${names.join(', ')}` : 'no tools';
}

export const SettingsPage = ({
  settings,
  tools,
  models,
  modelsError,
  form,
}) => [
  { h1: 'Settings' },
  form?.status === 'ok' && { p: { role: 'status', text: 'Saved.' } },
  {
    form: {
      method: 'post',
      action: '/settings',
      children: [
        { label: { for: 'url', text: 'Ollama URL' } },
        {
          input: {
            id: 'url',
            name: 'url',
            value: settings.url,
            required: true,
          },
        },
        { label: { for: 'model', text: 'Model' } },
        models.length > 0
          ? {
              select: {
                id: 'model',
                name: 'model',
                children: models.map((name) => ({
                  option: {
                    value: name,
                    selected: name === settings.model,
                    text: name,
                  },
                })),
              },
            }
          : {
              input: {
                id: 'model',
                name: 'model',
                value: settings.model,
                required: true,
              },
            },
        modelsError && {
          p: {
            className: 'meta',
            text: `Could not list the installed models: ${modelsError}`,
          },
        },
        { label: { for: 'mode', text: 'Answer mode' } },
        {
          select: {
            id: 'mode',
            name: 'mode',
            children: [
              {
                option: {
                  value: 'catalog',
                  selected: settings.mode === 'catalog',
                  text: 'Catalog: the model fills components',
                },
              },
              {
                option: {
                  value: 'free-tree',
                  selected: settings.mode === 'free-tree',
                  text: 'Free tree: the model writes elements',
                },
              },
            ],
          },
        },
        { label: { for: 'temperature', text: 'Temperature' } },
        {
          input: {
            id: 'temperature',
            name: 'temperature',
            type: 'number',
            min: 0,
            max: 2,
            step: 0.1,
            value: settings.temperature,
          },
        },
        { label: { for: 'retries', text: 'Repairs per invalid block' } },
        {
          input: {
            id: 'retries',
            name: 'retries',
            type: 'number',
            min: 0,
            max: 3,
            value: settings.retries,
          },
        },
        { p: { children: { button: { text: 'Save' } } } },
      ],
    },
  },
  { h2: 'Tools' },
  Object.keys(tools).length > 0
    ? {
        ul: {
          children: Object.entries(tools).map(([name, tool]) => ({
            li: { children: [{ code: name }, `: ${tool.description}`] },
          })),
        },
      }
    : {
        p: 'None. Start the server with AGENT_FOLDER=<folder> to let the model read the files in that folder, and AGENT_WEB=1 to let it open web pages.',
      },
];

export const ErrorPage = ({ status, error }) => [
  { h1: `Error ${status}` },
  { p: error?.message ?? '' },
];
