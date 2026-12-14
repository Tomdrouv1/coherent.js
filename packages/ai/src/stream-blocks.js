/**
 * Read a model's streamed answer, shaped `{ "blocks": [ {...}, {...} ] }`,
 * and yield each block as soon as its closing brace arrives, so the first
 * block can be rendered while the model is still writing the next one.
 *
 * Only objects are accepted as blocks, and only the `blocks` key of the
 * top-level object is read; other keys are skipped.
 *
 * @param {AsyncIterable<string>} chunks - Text as the model streams it.
 * @returns {AsyncGenerator<Record<string, unknown>>} Each block, parsed.
 * @throws {SyntaxError} When the text isn't a `{ "blocks": [...] }` object,
 *   or ends before it is closed.
 */
export async function* streamBlocks(chunks) {
  const scanner = createScanner();
  for await (const chunk of chunks) {
    yield* scanner.push(chunk);
  }
  scanner.end();
}

/**
 * The incremental scanner behind streamBlocks: push text, get back the
 * blocks it completed. Blocks completed before a syntax error are yielded
 * before the error is thrown.
 *
 * @returns {{ push: (text: string) => Generator<Record<string, unknown>>, end: () => void }}
 */
export function createScanner() {
  const state = {
    text: '',
    position: 0,
    depth: 0,
    inString: false,
    escaped: false,
    stringStart: -1,
    lastKey: null,
    inBlocks: false,
    blockStart: -1,
    done: false,
  };
  return {
    push: (text) => scan(state, text),
    end: () => {
      if (!state.done)
        throw new SyntaxError(
          'Model output ended before the blocks object was closed'
        );
    },
  };
}

/**
 * @param {object} state
 * @param {string} text
 * @returns {Generator<Record<string, unknown>>}
 */
function* scan(state, text) {
  state.text += text;
  for (; state.position < state.text.length; state.position += 1) {
    const char = state.text[state.position];
    if (state.inString) {
      readStringChar(state, char);
      continue;
    }
    const block = readStructuralChar(state, char);
    if (block) yield block;
  }
}

/**
 * @param {object} state
 * @param {string} char
 */
function readStringChar(state, char) {
  if (state.escaped) {
    state.escaped = false;
    return;
  }
  if (char === '\\') {
    state.escaped = true;
    return;
  }
  if (char !== '"') return;
  state.inString = false;
  if (state.depth === 1) {
    state.lastKey = JSON.parse(
      state.text.slice(state.stringStart, state.position + 1)
    );
  }
}

/**
 * @param {object} state
 * @param {string} char
 * @returns {Record<string, unknown> | undefined} A block it just closed.
 */
function readStructuralChar(state, char) {
  if (state.done) {
    if (!/\s/.test(char))
      throw new SyntaxError('Unexpected text after the blocks object');
    return undefined;
  }
  if (state.inBlocks && state.depth === 2 && !/[\s,{\]]/.test(char)) {
    throw new SyntaxError('Every entry of "blocks" must be an object');
  }
  if (char === '"') {
    state.inString = true;
    state.stringStart = state.position;
    return undefined;
  }
  if (char === '{' || char === '[') return open(state, char);
  if (char === '}' || char === ']') return close(state);
  if (state.depth === 0 && !/\s/.test(char)) {
    throw new SyntaxError(
      'Model output must be a JSON object { "blocks": [...] }'
    );
  }
  return undefined;
}

/**
 * @param {object} state
 * @param {string} char
 * @returns {undefined}
 */
function open(state, char) {
  if (state.depth === 0 && char !== '{') {
    throw new SyntaxError(
      'Model output must be a JSON object { "blocks": [...] }'
    );
  }
  if (state.depth === 1 && char === '[' && state.lastKey === 'blocks')
    state.inBlocks = true;
  if (state.inBlocks && state.depth === 2) state.blockStart = state.position;
  state.depth += 1;
  return undefined;
}

/**
 * @param {object} state
 * @returns {Record<string, unknown> | undefined}
 */
function close(state) {
  state.depth -= 1;
  if (state.depth < 0)
    throw new SyntaxError('Unbalanced brackets in model output');
  if (state.depth === 0) {
    state.done = true;
    return undefined;
  }
  if (state.inBlocks && state.depth === 1) {
    state.inBlocks = false;
    return undefined;
  }
  if (!state.inBlocks || state.depth !== 2) return undefined;
  const source = state.text.slice(state.blockStart, state.position + 1);
  state.blockStart = -1;
  return JSON.parse(source);
}
