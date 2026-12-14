/**
 * A model that answers from a script instead of a network call, for tests
 * and for running the agent app without Ollama.
 *
 * Each call to `stream` or `chat` takes the next answer of the script, in
 * order. An answer is a string (streamed in `chunkSize` pieces), a function
 * of the request that returns one, or, for `chat`, `{ toolCalls: [{ name,
 * arguments }] }` to call tools. The calls it received are kept in `calls`.
 *
 * @param {{ answers: Array<string | { toolCalls: { name: string, arguments?: object }[] } | ((request: object) => string | object)>, chunkSize?: number }} options
 * @returns {{ stream: (request: object) => AsyncGenerator<string>, chat: (request: object) => Promise<object>, calls: object[] }}
 */
export function mockModel({ answers, chunkSize = 7 }) {
  const calls = [];
  function next(request) {
    const answer = answers[calls.length];
    calls.push(request);
    if (answer === undefined)
      throw new Error(`mockModel: no answer scripted for call ${calls.length}`);
    return typeof answer === 'function' ? answer(request) : answer;
  }
  return {
    calls,
    async *stream(request) {
      const text = next(request);
      if (typeof text !== 'string')
        throw new Error(
          `mockModel: call ${calls.length} streams, but its answer is not a string`
        );
      for (let index = 0; index < text.length; index += chunkSize) {
        if (request?.signal?.aborted) return;
        yield text.slice(index, index + chunkSize);
      }
    },
    async chat(request) {
      const answer = next(request);
      const toolCalls = (
        typeof answer === 'string' ? [] : answer.toolCalls
      ).map((call, index) => ({
        id: `call_${calls.length}_${index}`,
        arguments: {},
        ...call,
      }));
      const content =
        typeof answer === 'string' ? answer : (answer.content ?? '');
      return {
        message: {
          role: 'assistant',
          content,
          ...(toolCalls.length > 0 && {
            tool_calls: toolCalls.map(({ id, name, arguments: args }) => ({
              id,
              function: { name, arguments: args },
            })),
          }),
        },
        toolCalls,
      };
    },
  };
}
