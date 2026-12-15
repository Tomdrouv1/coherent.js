import { describe, it, expect } from 'vitest';
import { defineCatalog, generate, mockModel } from '../src/index.js';

const catalog = defineCatalog({
  note: {
    description: 'A short note.',
    props: {
      type: 'object',
      required: ['text'],
      properties: { text: { type: 'string' } },
    },
    view: ({ text }) => ({ p: { text } }),
  },
});

const answer = (...blocks) => JSON.stringify({ blocks });

function notesTools(files = { 'notes.txt': 'Buy milk. Call Anna on Friday.' }) {
  const reads = [];
  return {
    reads,
    tools: {
      read_file: {
        description: 'Read a file from the notes folder',
        parameters: {
          type: 'object',
          required: ['path'],
          properties: { path: { type: 'string' } },
        },
        run({ path }) {
          reads.push(path);
          if (!(path in files)) throw new Error(`No file named ${path}`);
          return files[path];
        },
      },
    },
  };
}

async function collect(iterable) {
  const out = [];
  for await (const value of iterable) out.push(value);
  return out;
}

const ask = [{ role: 'user', content: "What's in notes.txt?" }];

describe('generate with tools', () => {
  it('runs the tool the model calls, then asks for the answer with the result in view', async () => {
    const { tools, reads } = notesTools();
    const model = mockModel({
      answers: [
        {
          toolCalls: [{ name: 'read_file', arguments: { path: 'notes.txt' } }],
        },
        'ready',
        answer({ type: 'note', text: 'Buy milk, call Anna on Friday.' }),
      ],
    });
    const events = await collect(
      generate({ model, catalog, messages: ask, tools })
    );

    expect(events.map((event) => event.type)).toEqual([
      'tool-call',
      'tool-result',
      'block',
      'done',
    ]);
    expect(reads).toEqual(['notes.txt']);
    expect(events[1]).toMatchObject({
      name: 'read_file',
      ok: true,
      content: 'Buy milk. Call Anna on Friday.',
    });
    expect(events[3].stats.toolCalls).toBe(1);

    const [first, second, final] = model.calls;
    expect(first.schema).toBeUndefined();
    expect(first.tools).toEqual([
      expect.objectContaining({
        name: 'read_file',
        parameters: tools.read_file.parameters,
      }),
    ]);
    expect(second.messages.at(-1)).toEqual({
      role: 'tool',
      tool_name: 'read_file',
      tool_call_id: 'call_1_0',
      content: 'Buy milk. Call Anna on Friday.',
    });
    expect(final.schema).toBe(catalog.schema);
    expect(final.messages.slice(-2)).toEqual([
      expect.objectContaining({
        role: 'assistant',
        tool_calls: expect.any(Array),
      }),
      expect.objectContaining({
        role: 'tool',
        content: 'Buy milk. Call Anna on Friday.',
      }),
    ]);
  });

  it('goes straight to the answer when the model calls no tool, without its reply', async () => {
    const { tools, reads } = notesTools();
    const model = mockModel({
      answers: ['ready', answer({ type: 'note', text: 'Sleep tips' })],
    });
    const events = await collect(
      generate({ model, catalog, messages: ask, tools })
    );

    expect(events.map((event) => event.type)).toEqual(['block', 'done']);
    expect(reads).toEqual([]);
    expect(
      model.calls[1].messages.map((message) => message.content)
    ).not.toContain('ready');
  });

  it.each([
    [
      'an unknown tool',
      { name: 'delete_file', arguments: { path: 'x' } },
      /Unknown tool "delete_file". Tools: read_file/,
    ],
    [
      'arguments outside the schema',
      { name: 'read_file', arguments: { file: 'x' } },
      /Invalid arguments: .*path/,
    ],
    [
      'a tool that throws',
      { name: 'read_file', arguments: { path: 'nope.txt' } },
      /Error: No file named nope.txt/,
    ],
  ])(
    'hands %s back to the model as a failed result',
    async (_label, call, reason) => {
      const { tools } = notesTools();
      const model = mockModel({
        answers: [
          { toolCalls: [call] },
          'ready',
          answer({ type: 'note', text: 'Sorry' }),
        ],
      });
      const events = await collect(
        generate({ model, catalog, messages: ask, tools })
      );
      const result = events.find((event) => event.type === 'tool-result');

      expect(result.ok).toBe(false);
      expect(result.content).toMatch(reason);
      expect(model.calls[1].messages.at(-1).content).toBe(result.content);
      expect(events.at(-1).type).toBe('done');
    }
  );

  it('stops calling tools after maxToolRounds and answers with what it has', async () => {
    const { tools, reads } = notesTools();
    const again = {
      toolCalls: [{ name: 'read_file', arguments: { path: 'notes.txt' } }],
    };
    const model = mockModel({
      answers: [again, again, answer({ type: 'note', text: 'Done' })],
    });
    const events = await collect(
      generate({ model, catalog, messages: ask, tools, maxToolRounds: 2 })
    );

    expect(reads).toHaveLength(2);
    expect(model.calls).toHaveLength(3);
    expect(events.at(-1)).toMatchObject({
      type: 'done',
      stats: { toolCalls: 2 },
    });
  });

  it('cuts a long result before the model reads it', async () => {
    const { tools } = notesTools({ 'big.txt': 'x'.repeat(9000) });
    const model = mockModel({
      answers: [
        { toolCalls: [{ name: 'read_file', arguments: { path: 'big.txt' } }] },
        'ready',
        answer({ type: 'note', text: 'Big' }),
      ],
    });
    const events = await collect(
      generate({ model, catalog, messages: ask, tools })
    );
    const result = events.find((event) => event.type === 'tool-result');

    expect(result.content).toHaveLength(
      8000 + '\n[cut: 1000 more characters]'.length
    );
    expect(result.content.endsWith('[cut: 1000 more characters]')).toBe(true);
  });

  it('never calls chat when no tools are given', async () => {
    const model = mockModel({
      answers: [answer({ type: 'note', text: 'Hi' })],
    });
    const events = await collect(generate({ model, catalog, messages: ask }));

    expect(events.map((event) => event.type)).toEqual(['block', 'done']);
    expect(model.calls[0].tools).toBeUndefined();
  });
});
