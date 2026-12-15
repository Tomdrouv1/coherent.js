import { describe, it, expect } from 'vitest';
import { generate, mockModel } from '@coherent.js/ai';
import { catalog } from '../catalog.js';
import {
  recordModel,
  recordTools,
  replayModel,
  replayTools,
  replayRecording,
} from '../recording.js';

const answer = (...blocks) => JSON.stringify({ blocks });

const notesTool = {
  description: 'Read a note',
  parameters: {
    type: 'object',
    required: ['path'],
    properties: { path: { type: 'string' } },
  },
  label: ({ path }) => `Read ${path}`,
  run: ({ path }) => {
    if (path !== 'notes.txt') throw new Error(`${path} does not exist`);
    return 'Call Anna on Friday.';
  },
};

async function collect(events) {
  const seen = [];
  for await (const event of events) seen.push(event);
  return seen;
}

/** What a page shows of a turn: everything but timings and call ids. */
const shown = (events) =>
  events.map(({ id, stats, ...event }) =>
    stats ? { ...event, blocks: stats.blocks, raw: stats.raw } : event
  );

/** A recording as record.js writes it, from scripted answers. */
async function record(question, answers) {
  const model = recordModel({ ...mockModel({ answers }), name: 'mock' });
  const tools = recordTools({ read_note: notesTool });
  const events = await collect(
    generate({
      model,
      catalog,
      messages: [{ role: 'user', content: question }],
      tools: tools.tools,
    })
  );
  return {
    events,
    session: { question, calls: model.calls, runs: tools.runs },
  };
}

const recordingOf = (...sessions) => ({
  model: 'mock',
  tools: {
    read_note: {
      description: notesTool.description,
      parameters: notesTool.parameters,
    },
  },
  sessions,
});

describe('recording and playing back a model', () => {
  it('plays back the same answer, tools included, without the model', async () => {
    const question = "What's in my notes?";
    const { events, session } = await record(question, [
      {
        toolCalls: [{ name: 'read_note', arguments: { path: 'missing.txt' } }],
      },
      { toolCalls: [{ name: 'read_note', arguments: { path: 'notes.txt' } }] },
      'ready',
      answer({ type: 'callout', tone: 'tip', text: 'Call Anna on Friday.' }),
    ]);
    expect(session.runs).toMatchObject([
      {
        name: 'read_note',
        label: 'Read missing.txt',
        error: 'missing.txt does not exist',
      },
      {
        name: 'read_note',
        label: 'Read notes.txt',
        result: 'Call Anna on Friday.',
      },
    ]);
    // The recording is plain JSON.
    const recording = JSON.parse(JSON.stringify(recordingOf(session)));

    const replay = replayRecording(recording, { fallback: '', speed: 1000 });
    const played = await collect(
      generate({
        model: replay.createModel(),
        catalog,
        messages: [{ role: 'user', content: question }],
        tools: replay.tools,
      })
    );
    expect(shown(played)).toEqual(shown(events));
    expect(played.map(({ type }) => type)).toEqual([
      'tool-call',
      'tool-result',
      'tool-call',
      'tool-result',
      'block',
      'done',
    ]);
    expect(played[1]).toMatchObject({ ok: false });
    expect(replay.tools.read_note.label({ path: 'notes.txt' })).toBe(
      'Read notes.txt'
    );
  });

  it('answers a question it has no recording for with the fallback', async () => {
    const { session } = await record('Plan my move', [
      'ready',
      answer({ type: 'stat', label: 'Days left', value: '21' }),
    ]);
    const fallback = answer({
      type: 'callout',
      tone: 'info',
      text: 'This is a recording.',
    });
    const replay = replayRecording(recordingOf(session), { fallback });
    expect(replay.questions).toEqual(['Plan my move']);

    const ask = async (content) =>
      collect(
        generate({
          model: replay.createModel(),
          catalog,
          messages: [{ role: 'user', content }],
          tools: replay.tools,
        })
      );
    const other = await ask('Write me a poem');
    expect(other.find(({ type }) => type === 'block').html).toContain(
      'This is a recording.'
    );
    // Case and spacing don't matter.
    const same = await ask('  plan my   MOVE ');
    expect(same.find(({ type }) => type === 'block').html).toContain('21');
  });

  it('keeps when each chunk came, merging close ones, and replays at that pace', async () => {
    const model = recordModel({
      name: 'slow',
      async *stream() {
        yield 'a';
        yield 'b';
        await new Promise((resolve) => setTimeout(resolve, 120));
        yield 'c';
      },
    });
    const text = [];
    for await (const chunk of model.stream({})) text.push(chunk);
    expect(text).toEqual(['a', 'b', 'c']);
    const [{ chunks }] = model.calls;
    expect(chunks.map(([, chunk]) => chunk)).toEqual(['ab', 'c']);
    expect(chunks[1][0]).toBeGreaterThanOrEqual(100);

    const started = performance.now();
    const replayed = [];
    for await (const chunk of replayModel({
      calls: model.calls,
      speed: 2,
    }).stream({}))
      replayed.push(chunk);
    const elapsed = performance.now() - started;
    expect(replayed).toEqual(['ab', 'c']);
    expect(elapsed).toBeGreaterThanOrEqual(45);
    expect(elapsed).toBeLessThan(110);
  });

  it('stops playing when the turn is cancelled', async () => {
    const model = replayModel({
      calls: [
        {
          kind: 'stream',
          chunks: [
            [0, 'a'],
            [5000, 'b'],
          ],
        },
      ],
    });
    const controller = new AbortController();
    const replayed = [];
    const started = performance.now();
    for await (const chunk of model.stream({ signal: controller.signal })) {
      replayed.push(chunk);
      controller.abort();
    }
    expect(replayed).toEqual(['a']);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('refuses calls that differ from the recording', async () => {
    const model = replayModel({
      calls: [{ kind: 'chat', ms: 0, content: 'ready', toolCalls: [] }],
    });
    await expect(collect(model.stream({}))).rejects.toThrow(
      'call 1 is a stream, the recording has a chat'
    );
    await model.chat({});
    await expect(model.chat({})).rejects.toThrow('no more calls');
  });

  it('fails a tool run that was not recorded, as a tool would', async () => {
    const tools = replayTools({
      specs: { read_note: { description: 'Read a note' } },
      runs: [
        {
          name: 'read_note',
          arguments: { path: 'a', options: { x: 1, y: 2 } },
          label: 'Read a',
          ms: 0,
          result: 'A',
        },
      ],
    });
    // Same arguments in another key order.
    await expect(
      tools.read_note.run({ options: { y: 2, x: 1 }, path: 'a' })
    ).resolves.toBe('A');
    await expect(tools.read_note.run({ path: 'b' })).rejects.toThrow(
      'Not in the recording'
    );
    expect(tools.read_note.label({ path: 'b' })).toBe('read_note');
  });
});
