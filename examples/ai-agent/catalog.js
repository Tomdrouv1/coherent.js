/**
 * The components the model may answer with. Props are flat JSON so the
 * grammar Ollama derives from the schema stays simple; each view is a plain
 * function from props to a Coherent tree, rendered in untrusted mode anyway.
 */

import { defineCatalog } from '@coherent.js/ai';

const text = (description, extra = {}) => ({
  type: 'string',
  description,
  ...extra,
});
const strings = (description) => ({
  type: 'array',
  items: { type: 'string' },
  description,
});

export const catalog = defineCatalog({
  card: {
    description: 'A titled box of text, for an explanation or a summary.',
    props: {
      required: ['title', 'body'],
      properties: {
        title: text('Heading'),
        body: text('Plain text, may contain line breaks'),
      },
    },
    view: ({ title, body }) => ({
      section: {
        className: 'ui-card',
        children: [{ h3: title }, ...paragraphs(body)],
      },
    }),
  },
  list: {
    description: 'A titled bullet list.',
    props: {
      required: ['title', 'items'],
      properties: {
        title: text('Heading'),
        items: strings('One entry per item'),
      },
    },
    view: ({ title, items }) => ({
      section: {
        className: 'ui-list',
        children: [
          { h3: title },
          { ul: { children: items.map((item) => ({ li: item })) } },
        ],
      },
    }),
  },
  checklist: {
    description: 'Tasks to tick off, some possibly already done.',
    props: {
      required: ['title', 'tasks'],
      properties: {
        title: text('Heading'),
        tasks: {
          type: 'array',
          items: {
            type: 'object',
            required: ['label', 'done'],
            additionalProperties: false,
            properties: { label: text('Task'), done: { type: 'boolean' } },
          },
        },
      },
    },
    view: ({ title, tasks }) => ({
      section: {
        className: 'ui-checklist',
        children: [
          { h3: title },
          {
            ul: {
              children: tasks.map(({ label, done }) => ({
                li: {
                  children: [
                    {
                      input: {
                        type: 'checkbox',
                        checked: done,
                        'aria-label': label,
                      },
                    },
                    ' ',
                    label,
                  ],
                },
              })),
            },
          },
        ],
      },
    }),
  },
  table: {
    description: 'Rows of values under column headers, for comparisons.',
    props: {
      required: ['title', 'columns', 'rows'],
      properties: {
        title: text('Heading'),
        columns: strings('Column headers'),
        rows: { type: 'array', items: strings('One cell per column') },
      },
    },
    view: ({ title, columns, rows }) => ({
      section: {
        className: 'ui-table',
        children: [
          { h3: title },
          {
            table: {
              children: [
                {
                  thead: {
                    children: {
                      tr: {
                        children: columns.map((column) => ({ th: column })),
                      },
                    },
                  },
                },
                {
                  tbody: {
                    children: rows.map((row) => ({
                      tr: { children: row.map((cell) => ({ td: cell })) },
                    })),
                  },
                },
              ],
            },
          },
        ],
      },
    }),
  },
  stat: {
    description:
      'One number that matters, with its label and an optional note.',
    props: {
      required: ['label', 'value'],
      properties: {
        label: text('What is measured'),
        value: text('The figure, with its unit'),
        note: text('Context, optional'),
      },
    },
    view: ({ label, value, note }) => ({
      section: {
        className: 'ui-stat',
        children: [
          { span: { className: 'value', text: value } },
          { span: { className: 'label', text: label } },
          note && { p: note },
        ],
      },
    }),
  },
  callout: {
    description: 'A short warning, tip or important point.',
    props: {
      required: ['tone', 'text'],
      properties: {
        tone: { type: 'string', enum: ['info', 'tip', 'warning'] },
        text: text('One or two sentences'),
      },
    },
    view: ({ tone, text: body }) => ({
      aside: { className: `ui-callout ${tone}`, role: 'note', text: body },
    }),
  },
});

function paragraphs(body) {
  return body
    .split(/\n{2,}/)
    .filter((paragraph) => paragraph.trim())
    .map((paragraph) => ({ p: paragraph }));
}
