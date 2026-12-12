import { describe, it, expect } from 'vitest';
import { streamBlocks, createScanner } from '../src/stream-blocks.js';
import { mockModel } from '../src/mock-model.js';

async function collect(iterable) {
  const out = [];
  for await (const value of iterable) out.push(value);
  return out;
}

const answer = JSON.stringify({
  blocks: [
    {
      type: 'card',
      title: 'Braces } and ] in "strings" \\ stay text',
      body: 'ok',
    },
    { type: 'list', items: ['a', { nested: [1, 2] }] },
  ],
});

describe('streamBlocks', () => {
  it('yields every block whole, whatever the chunk size', async () => {
    for (const chunkSize of [1, 3, 64, 10_000]) {
      const model = mockModel({ answers: [answer], chunkSize });
      const blocks = await collect(streamBlocks(model.stream({})));
      expect(blocks).toEqual(JSON.parse(answer).blocks);
    }
  });

  it('hands over a block as soon as it closes, before the rest arrives', () => {
    const scanner = createScanner();
    expect([
      ...scanner.push('{ "blocks": [ {"type":"stat","value":3}'),
    ]).toEqual([{ type: 'stat', value: 3 }]);
    expect([...scanner.push(', {"type":"ca')]).toEqual([]);
    expect([...scanner.push('rd"} ] }')]).toEqual([{ type: 'card' }]);
    expect(() => scanner.end()).not.toThrow();
  });

  it('ignores other top-level keys, even ones holding arrays', async () => {
    const text =
      '{"thoughts":[{"a":1}],"blocks":[{"type":"card"}],"tail":{"x":[]}}';
    const blocks = await collect(
      streamBlocks(mockModel({ answers: [text] }).stream({}))
    );
    expect(blocks).toEqual([{ type: 'card' }]);
  });

  it('rejects output that is not a blocks object', async () => {
    for (const text of [
      '[{"type":"card"}]',
      'Sure! {"blocks":[]}',
      '{"blocks":["card"]}',
    ]) {
      await expect(
        collect(streamBlocks(mockModel({ answers: [text] }).stream({})))
      ).rejects.toThrow(SyntaxError);
    }
  });

  it('rejects output cut off before the object closes, after yielding what was complete', async () => {
    const seen = [];
    const run = async () => {
      for await (const block of streamBlocks(
        mockModel({ answers: ['{"blocks":[{"type":"a"},{"type":"b"'] }).stream(
          {}
        )
      )) {
        seen.push(block);
      }
    };
    await expect(run()).rejects.toThrow(/ended before/);
    expect(seen).toEqual([{ type: 'a' }]);
  });
});
