/**
 * JSON Schema of what app.manifest() returns. The source of truth:
 * schema/app-manifest.schema.json is the same object as a file, for tools
 * that read JSON (a test keeps the two identical).
 */
export const manifestSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://coherentjs.dev/schema/app-manifest.schema.json',
  title: 'Coherent.js app manifest',
  description:
    'What app.manifest() returns: the routes of a Coherent.js app, their methods, the JSON Schemas of their params and input, and their meta. Code (load, view, action, middleware) is not part of it. Use it to check a proposed app structure before writing its code.',
  type: 'object',
  required: ['coherent', 'routes'],
  additionalProperties: false,
  properties: {
    coherent: {
      description: 'Manifest format version.',
      const: 'app/3.0',
    },
    origin: {
      description: 'Public origin of the app, when it is configured.',
      type: 'string',
      pattern: '^https?://[^/?#\\s]+$',
    },
    routes: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        required: ['path', 'methods'],
        additionalProperties: false,
        properties: {
          path: {
            description:
              'Starts with /. Segments written :name are parameters.',
            type: 'string',
            pattern: '^/[^\\s?#]*$',
          },
          methods: {
            description:
              'GET when the route has a view, a load or events, POST when it has an action.',
            type: 'array',
            minItems: 1,
            maxItems: 2,
            items: {
              enum: ['GET', 'POST'],
            },
          },
          params: {
            description:
              'JSON Schema of the path parameters. Values are coerced from strings.',
            type: 'object',
          },
          input: {
            description:
              'JSON Schema of the submitted form or JSON body. Needs POST.',
            type: 'object',
          },
          events: {
            description:
              'The route streams server-sent events on GET (text/event-stream). Needs GET.',
            const: true,
          },
          meta: {
            description: 'Free JSON. title is the page title.',
            type: 'object',
            properties: {
              title: {
                type: 'string',
              },
            },
          },
        },
      },
    },
  },
};
