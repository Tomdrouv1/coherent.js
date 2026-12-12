/**
 * A model that answers from a script instead of a network call, for tests
 * and for running the agent app without Ollama.
 *
 * Each call to `stream` takes the next answer of the script. An answer is a
 * string (streamed in `chunkSize` pieces) or a function of the request that
 * returns one. The calls it received are kept in `calls`.
 *
 * @param {{ answers: Array<string | ((request: object) => string)>, chunkSize?: number }} options
 * @returns {{ stream: (request: object) => AsyncGenerator<string>, calls: object[] }}
 */
export function mockModel({ answers, chunkSize = 7 }) {
  const calls = [];
  return {
    calls,
    async *stream(request) {
      const answer = answers[calls.length];
      calls.push(request);
      if (answer === undefined)
        throw new Error(
          `mockModel: no answer scripted for call ${calls.length}`
        );
      const text = typeof answer === 'function' ? answer(request) : answer;
      for (let index = 0; index < text.length; index += chunkSize) {
        if (request?.signal?.aborted) return;
        yield text.slice(index, index + chunkSize);
      }
    },
  };
}
