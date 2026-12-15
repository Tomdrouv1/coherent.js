import { describe, it, expect } from 'vitest';
import { openaiCompatible } from '../src/openai-compatible.js';
import { defineCatalog } from '../src/catalog.js';
import { generate } from '../src/generate.js';

/** A Chat Completions stream: one `data:` event per chunk, then [DONE]. */
function sseResponse(chunks, { split = 7, newline = '\n' } = {}) {
  const text = `${[...chunks.map((chunk) => JSON.stringify(chunk)), '[DONE]']
    .map((data) => `data: ${data}${newline}${newline}`)
    .join('')}: keep-alive${newline}`;
  const bytes = new TextEncoder().encode(text);
  return new Response(
    new ReadableStream({
      start(controller) {
        for (let index = 0; index < bytes.length; index += split)
          controller.enqueue(bytes.slice(index, index + split));
        controller.close();
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } }
  );
}

const delta = (fields, finish = null) => ({
  choices: [{ index: 0, delta: fields, finish_reason: finish }],
});

function recordingFetch(responses) {
  const requests = [];
  const fetch = async (url, init) => {
    requests.push({
      url: String(url),
      headers: init.headers,
      body: JSON.parse(init.body),
    });
    const next = responses[requests.length - 1];
    return typeof next === 'function' ? next(init) : next;
  };
  return { fetch, requests };
}

describe('openaiCompatible', () => {
  it('streams the content of a chat completion asked for with the answer schema', async () => {
    const { fetch, requests } = recordingFetch([
      sseResponse([
        delta({ role: 'assistant', content: '', reasoning: 'Hmm.' }),
        delta({ reasoning_content: 'OK' }),
        delta({ content: '{"blocks"' }),
        delta({ content: ':[]}' }),
        delta({}, 'stop'),
        { choices: [], usage: { prompt_tokens: 40, completion_tokens: 9 } },
      ]),
    ]);
    const model = openaiCompatible({
      baseUrl: 'http://llama.test:8080/v1/',
      model: 'gemma',
      apiKey: 'sk-test',
      body: { temperature: 0 },
      fetch,
    });
    const chunks = [];
    for await (const chunk of model.stream({
      messages: [{ role: 'user', content: 'hi' }],
      schema: { type: 'object' },
    }))
      chunks.push(chunk);

    expect(chunks.join('')).toBe('{"blocks":[]}');
    expect(requests[0].url).toBe('http://llama.test:8080/v1/chat/completions');
    expect(requests[0].headers.authorization).toBe('Bearer sk-test');
    expect(requests[0].body).toEqual({
      temperature: 0,
      model: 'gemma',
      messages: [{ role: 'user', content: 'hi' }],
      stream: true,
      stream_options: { include_usage: true },
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'answer',
          schema: { type: 'object' },
          strict: false,
        },
      },
    });
    expect(model.name).toBe('openai-compatible:gemma');
    expect(model.lastStats).toMatchObject({
      doneReason: 'stop',
      promptTokens: 40,
      outputTokens: 9,
      reasoningChars: 6,
    });
  });

  it('defaults to the OpenAI API and sends no key when none is given', async () => {
    const { fetch, requests } = recordingFetch([sseResponse([])]);
    const model = openaiCompatible({ model: 'gpt-test', usage: false, fetch });
    for await (const _chunk of model.stream({ messages: [] })) {
      // nothing streamed
    }
    expect(requests[0].url).toBe('https://api.openai.com/v1/chat/completions');
    expect(requests[0].headers.authorization).toBeUndefined();
    expect(requests[0].body.stream_options).toBeUndefined();
    expect(requests[0].body.response_format).toBeUndefined();
  });

  it('reads events split across reads and written with CRLF', async () => {
    const { fetch } = recordingFetch([
      sseResponse([delta({ content: 'a' }), delta({ content: 'bc' })], {
        split: 1,
        newline: '\r\n',
      }),
    ]);
    const model = openaiCompatible({ model: 'm', fetch });
    let text = '';
    for await (const chunk of model.stream({ messages: [] })) text += chunk;
    expect(text).toBe('abc');
  });

  it('chat() joins the parts of streamed tool calls and parses their arguments', async () => {
    const { fetch, requests } = recordingFetch([
      sseResponse([
        delta({
          role: 'assistant',
          tool_calls: [
            {
              index: 0,
              id: 'call_a',
              type: 'function',
              function: { name: 'read_file', arguments: '' },
            },
          ],
        }),
        delta({ tool_calls: [{ index: 0, function: { arguments: '{"pa' } }] }),
        delta({
          tool_calls: [
            { index: 0, function: { arguments: 'th":"notes.txt"}' } },
          ],
        }),
        delta({
          tool_calls: [
            {
              index: 1,
              id: 'call_b',
              function: { name: 'list_files', arguments: '{}' },
            },
          ],
        }),
        delta({}, 'tool_calls'),
      ]),
    ]);
    const model = openaiCompatible({ model: 'm', fetch });
    const tools = [
      {
        name: 'read_file',
        description: 'Read',
        parameters: { type: 'object' },
      },
    ];
    const reply = await model.chat({ messages: [], tools });

    expect(requests[0].body.tools).toEqual([
      {
        type: 'function',
        function: {
          name: 'read_file',
          description: 'Read',
          parameters: { type: 'object' },
        },
      },
    ]);
    expect(requests[0].body.tool_choice).toBeUndefined();
    expect(reply.toolCalls).toEqual([
      { id: 'call_a', name: 'read_file', arguments: { path: 'notes.txt' } },
      { id: 'call_b', name: 'list_files', arguments: {} },
    ]);
    expect(reply.message.tool_calls[0]).toEqual({
      id: 'call_a',
      type: 'function',
      function: { name: 'read_file', arguments: { path: 'notes.txt' } },
    });
  });

  it('keeps arguments that are not JSON as text, for the schema check to report', async () => {
    const { fetch } = recordingFetch([
      sseResponse([
        delta({
          tool_calls: [
            { index: 0, id: 'c', function: { name: 't', arguments: '{oops' } },
          ],
        }),
      ]),
    ]);
    const model = openaiCompatible({ model: 'm', fetch });
    const reply = await model.chat({ messages: [], tools: [] });
    expect(reply.toolCalls[0].arguments).toBe('{oops');
  });

  it('chat() with stopAtText stops reading once the reply starts with text', async () => {
    let cancelled = false;
    const encoder = new TextEncoder();
    const { fetch } = recordingFetch([
      (init) =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(
                encoder.encode(
                  `data: ${JSON.stringify(delta({ content: 'ready' }))}\n\n`
                )
              );
              init.signal.addEventListener('abort', () => {
                cancelled = true;
              });
            },
          })
        ),
    ]);
    const model = openaiCompatible({ model: 'm', fetch });
    const reply = await model.chat({
      messages: [],
      tools: [],
      stopAtText: true,
    });
    expect(reply).toEqual({
      message: { role: 'assistant', content: 'ready' },
      toolCalls: [],
    });
    expect(cancelled).toBe(true);
  });

  it('sends tool calls and results in Chat Completions form', async () => {
    const { fetch, requests } = recordingFetch([sseResponse([])]);
    const model = openaiCompatible({ model: 'm', fetch });
    const tools = [{ name: 'read_file', parameters: { type: 'object' } }];
    for await (const _chunk of model.stream({
      tools,
      messages: [
        { role: 'user', content: 'What is in my notes?' },
        {
          role: 'assistant',
          content: '',
          tool_calls: [
            {
              id: 'x1',
              function: { name: 'read_file', arguments: { path: 'a' } },
            },
            { function: { name: 'read_file', arguments: '{"path":"b"}' } },
          ],
        },
        { role: 'tool', tool_name: 'read_file', content: 'A' },
        { role: 'tool', tool_name: 'read_file', content: 'B' },
      ],
    })) {
      // nothing streamed
    }
    const { messages, tool_choice } = requests[0].body;
    expect(tool_choice).toBe('none');
    expect(messages.slice(1)).toEqual([
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'x1',
            type: 'function',
            function: { name: 'read_file', arguments: '{"path":"a"}' },
          },
          {
            id: 'call_1',
            type: 'function',
            function: { name: 'read_file', arguments: '{"path":"b"}' },
          },
        ],
      },
      { role: 'tool', tool_call_id: 'x1', content: 'A' },
      { role: 'tool', tool_call_id: 'call_1', content: 'B' },
    ]);
  });

  it('reports an HTTP error, an error event and a refusal', async () => {
    const run = async (response) => {
      const model = openaiCompatible({
        model: 'm',
        fetch: async () => response,
      });
      for await (const _chunk of model.stream({ messages: [] })) {
        // drain
      }
    };
    await expect(
      run(new Response('{"error":"no such model"}', { status: 404 }))
    ).rejects.toThrow(/answered 404: \{"error":"no such model"\}/);
    await expect(
      run(sseResponse([{ error: { message: 'context too long' } }]))
    ).rejects.toThrow('Model server: context too long');
    await expect(run(sseResponse([delta({ refusal: 'No.' })]))).rejects.toThrow(
      'The model refused: No.'
    );
  });

  it('requires a model', () => {
    expect(() => openaiCompatible({})).toThrow(/`model` is required/);
  });

  it('drives generate() through a tool call and a streamed answer', async () => {
    const catalog = defineCatalog({
      note: {
        description: 'A note.',
        props: { required: ['text'], properties: { text: { type: 'string' } } },
        view: ({ text }) => ({ p: text }),
      },
    });
    const answer = '{"blocks":[{"type":"note","text":"Buy milk <b>"}]}';
    const { fetch, requests } = recordingFetch([
      sseResponse([
        delta({
          tool_calls: [
            {
              index: 0,
              id: 'call_n',
              function: { name: 'read_notes', arguments: '{}' },
            },
          ],
        }),
      ]),
      sseResponse([delta({ content: 'ready' })]),
      sseResponse(
        [...answer].map((character) => delta({ content: character }))
      ),
    ]);
    const events = [];
    for await (const event of generate({
      model: openaiCompatible({ model: 'm', fetch }),
      catalog,
      messages: [{ role: 'user', content: 'What do I need?' }],
      tools: {
        read_notes: {
          description: 'Read the notes',
          parameters: { type: 'object', properties: {} },
          run: () => 'Buy milk',
        },
      },
    }))
      events.push(event);

    expect(events.map((event) => event.type)).toEqual([
      'tool-call',
      'tool-result',
      'block',
      'done',
    ]);
    expect(events[2].html).toBe('<p>Buy milk &lt;b&gt;</p>');
    const final = requests[2].body;
    expect(final.response_format.json_schema.schema).toEqual(catalog.schema);
    expect(final.messages.at(-1)).toEqual({
      role: 'tool',
      tool_call_id: 'call_n',
      content: 'Buy milk',
    });
  });
});
