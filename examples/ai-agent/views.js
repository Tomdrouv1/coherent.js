/**
 * The agent's pages: plain functions returning plain objects. A turn renders
 * the same way in the full page, in each streamed update and at the end.
 */

const CSS = `
:root { font-family: system-ui, sans-serif; color-scheme: light dark; }
body { margin: 0; }
header { display: flex; gap: 1rem; align-items: center; padding: .75rem 1.5rem; border-bottom: 1px solid #8884; }
header nav { display: flex; gap: 1rem; margin-left: auto; }
main { max-width: 52rem; margin: 0 auto; padding: 1rem 1.5rem 0; }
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
.composer { position: sticky; bottom: 0; margin-top: 1.5rem; padding: 1rem 0; background: Canvas; border-top: 1px solid #8884; }
form.ask { display: flex; gap: .5rem; }
form.ask textarea { flex: 1; font: inherit; padding: .5rem; min-height: 2.5rem; }
form.suggestions { display: flex; flex-wrap: wrap; gap: .5rem; padding-bottom: .75rem; }
@media (max-width: 40rem) {
  #log:not(:empty) ~ .composer form.suggestions { flex-wrap: nowrap; overflow-x: auto; }
  #log:not(:empty) ~ .composer form.suggestions button { white-space: nowrap; }
}
form.suggestions button { text-align: left; border: 1px solid #8886; border-radius: 1rem; padding: .3rem .8rem; background: none; color: inherit; font: inherit; font-size: .85rem; cursor: pointer; }
.notice { background: #2563eb1a; border-bottom: 1px solid #2563eb55; padding: .6rem 1.5rem; font-size: .9rem; }
.notice p { max-width: 52rem; margin: 0 auto; }
dl.settings { display: grid; grid-template-columns: max-content 1fr; gap: .4rem 1.5rem; }
dl.settings dd { margin: 0; }
label { display: block; margin: .75rem 0 .25rem; }
`;

export const Layout = ({ title, children, base = '', notice = null }) => ({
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
                html: `import { enablePartials } from '${base}/coherent-partial.js'; enablePartials();`,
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
                        { a: { href: `${base}/`, text: 'Chat' } },
                        { a: { href: `${base}/settings`, text: 'Settings' } },
                      ],
                    },
                  },
                ],
              },
            },
            notice && {
              div: {
                className: 'notice',
                role: 'note',
                children: { p: { children: notice } },
              },
            },
            { main: { children } },
          ],
        },
      },
    ],
  },
});

/** @param {{ turns: object[], settings: object, tools: Record<string, object>, defer: Function, pending: Map<number, Promise<void>>, base?: string, suggestions?: string[] }} props */
export const ChatPage = ({
  turns,
  settings,
  tools,
  defer,
  pending,
  base = '',
  suggestions = [],
}) => [
  {
    p: {
      className: 'meta',
      children: [
        `${settings.model || 'no model chosen'} · ${settings.mode === 'free-tree' ? 'free tree' : 'catalog'} mode · ${toolSummary(tools)} · `,
        { a: { href: `${base}/settings`, text: 'settings' } },
      ],
    },
  },
  {
    div: {
      id: 'log',
      children: turns.map((turn) =>
        pending.has(turn.id)
          ? defer(pending.get(turn.id), () => Turn(turn, base), {
              fallback: Turn(turn, base),
            })
          : Turn(turn, base)
      ),
    },
  },
  turns.length > 0 && {
    form: {
      method: 'post',
      action: `${base}/reset`,
      'data-coherent-partial': true,
      children: [{ button: { text: 'Clear the conversation' } }],
    },
  },
  {
    div: {
      className: 'composer',
      children: [
        suggestions.length > 0 && {
          form: {
            className: 'suggestions',
            method: 'post',
            action: `${base}/`,
            'data-coherent-partial': true,
            'aria-label': 'Suggested questions',
            children: suggestions.map((question) => ({
              button: { name: 'message', value: question, text: question },
            })),
          },
        },
        {
          form: {
            className: 'ask',
            method: 'post',
            action: `${base}/`,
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
      ],
    },
  },
];

/** Whether the turn has its last event, even if the run loop hasn't flagged it yet. */
export const isFinished = (turn) =>
  turn.finished ||
  turn.events.some(({ type }) => type === 'done' || type === 'failed');

export const Turn = (turn, base = '') => {
  const finished = isFinished(turn);
  return {
    article: {
      id: `turn-${turn.id}`,
      className: 'turn',
      ...(!finished && {
        'data-coherent-events': `${base}/turns/${turn.id}`,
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
  base = '',
  fixedSettings = false,
}) => [
  { h1: 'Settings' },
  form?.status === 'ok' && { p: { role: 'status', text: 'Saved.' } },
  fixedSettings
    ? FixedSettings(settings)
    : SettingsForm({ settings, models, modelsError, base }),
  ToolList(tools),
];

const MODES = {
  catalog: 'Catalog: the model fills components',
  'free-tree': 'Free tree: the model writes elements',
};

function FixedSettings(settings) {
  const rows = [
    ['Model', settings.model],
    ['Answer mode', MODES[settings.mode]],
    ['Temperature', String(settings.temperature)],
    ['Repairs per invalid block', String(settings.retries)],
  ];
  return [
    { p: "These settings can't be changed here." },
    {
      dl: {
        className: 'settings',
        children: rows.flatMap(([term, value]) => [
          { dt: term },
          { dd: value },
        ]),
      },
    },
  ];
}

function SettingsForm({ settings, models, modelsError, base }) {
  return {
    form: {
      method: 'post',
      action: `${base}/settings`,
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
            children: Object.entries(MODES).map(([value, text]) => ({
              option: { value, selected: settings.mode === value, text },
            })),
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
  };
}

function ToolList(tools) {
  return [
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
}

export const ErrorPage = ({ status, error }) => [
  { h1: `Error ${status}` },
  { p: error?.message ?? '' },
];
