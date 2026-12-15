/**
 * llms.txt for coherentjs.dev (https://llmstxt.org): what a coding agent
 * reads to write a Coherent.js app. The build writes
 *
 * - /llms.txt: a short primer and a list of the docs, each linked as markdown;
 * - /llms-full.txt: the primer and every doc of the main sections, in one file;
 * - /docs/<slug>.md: each doc's markdown, next to its HTML page.
 *
 * Every doc under docs/ must be listed in LLMS_SECTIONS (a test checks it),
 * so a new page can't be left out of what agents read.
 */

export const SITE_URL = 'https://coherentjs.dev';

/**
 * Docs by section, with what each one answers. A section marked `optional`
 * is listed in llms.txt but left out of llms-full.txt (the spec's
 * "Optional" section: what an agent can skip when its context is short).
 */
export const LLMS_SECTIONS = [
  {
    title: 'Start',
    docs: {
      'getting-started/quick-start.md':
        'Install, render an object, build a one-route app with a form, test it with app.fetch',
      'getting-started/installation.md':
        'Requirements (Node 22.12+, ESM) and packages',
      'app/guide.md':
        'createApp: routes, forms and actions, sessions and login, ctx.defer streaming, events (SSE), channels, deployment',
      'api/reference.md': 'Every export of core, app and client',
    },
  },
  {
    title: 'Rendering',
    docs: {
      'components/basics.md': 'Writing and composing trees of plain objects',
      'components/styling.md':
        'Classes, inline styles, CSS files and scoped CSS',
      'server/ssr.md': 'Server rendering and streaming with renderToStream',
      'client/partial-updates.md':
        'Updating parts of a page from the server without a client framework',
      'client/hydration.md': 'Attaching browser event handlers to server HTML',
      'client/router.md': 'Client-side navigation',
    },
  },
  {
    title: 'Security and data',
    docs: {
      'deployment/security.md':
        'Escaping, untrusted render mode and untrusted(), forms and CSRF, sessions, headers',
      'data/bring-your-own-database.md':
        'Data access in plain functions; no ORM in the framework',
      'advanced/errors.md':
        'Error codes (`code`, `docsUrl`) and their common causes',
    },
  },
  {
    title: 'Deployment',
    docs: {
      'deployment/index.md':
        'Docker, Kubernetes, AWS, serverless, CI pipelines and monitoring',
      'deployment/performance.md':
        'Caching, streaming and server settings for production',
    },
  },
  {
    title: 'Upgrading',
    docs: {
      'migration/upgrading-to-3.0.md':
        'From 2.x: the removed exports and their replacements',
    },
  },
  {
    title: 'Optional',
    optional: true,
    docs: {
      'README.md': 'Map of the documentation',
      'migration/guide.md':
        'Moving an app from React, Vue, template engines or Express',
      'migration/upgrading-from-1.1.md': 'From 1.1 to 2.x',
      'examples/performance.md': 'A browser rendering benchmark page',
      'packages/vscode-extension.md': 'The VS Code extension',
    },
  },
];

/**
 * What an agent gets wrong without being told: written for llms.txt, kept
 * short, every name checked against the code it describes.
 */
const PRIMER = `> Coherent.js builds server-rendered web apps from plain JavaScript objects and functions: a page is an object, a route is an object, and there is no template language, JSX or build step. Version 3 publishes three packages: \`@coherent.js/core\` (render a tree to HTML, as a string or a stream), \`@coherent.js/app\` (routes, forms, validation, sessions, streaming and live updates on Web-standard \`fetch\`) and \`@coherent.js/client\` (optional browser code for partial updates and hydration). ESM only, Node.js 22.12 or later.

Rules that code written from 2.x examples or other frameworks gets wrong:

- An element is an object with one key, its tag name: \`{ p: { className: 'note', text: 'Hi' } }\`. Siblings go in an array, never as several keys of one object. Child nodes go under \`children\`: \`{ li: { children: [{ code: 'x' }, ': done'] } }\`. An array as an element's value (\`{ li: [...] }\`) throws.
- \`text\` and attribute values are escaped. Raw HTML only goes through \`html\` or \`dangerouslySetInnerContent()\`. \`false\`, \`null\` and \`undefined\` render nothing, so \`cond && node\` works.
- A component is a plain function returning a tree. There is no component class, \`withState\`, \`createComponent\`, \`h()\` or event bus in 3.0 (see Upgrading to 3.0).
- An app is \`createApp({ routes, layout, context, error })\` from \`@coherent.js/app\`; a route is \`{ path, params, load, view, input, action, events, meta, middleware }\`. \`input\` and \`params\` are JSON Schemas. \`app.fetch(request)\` returns a \`Response\`; \`serve(app)\` from \`@coherent.js/app/node\` runs it on Node; \`createAppClient(app)\` from \`@coherent.js/app/testing\` tests it without a server.
- Forms work without browser JavaScript: a POST is checked against the request's \`Origin\`, validated against \`input\`, and an invalid one renders the view again with \`ctx.form.errors\` and status 422. An action returns \`redirect()\`, \`fail()\`, data or a \`Response\`.
- A tree that is data (a model's answer, parsed JSON, user input) is checked with \`validateTree(tree)\` from \`@coherent.js/core/validate\` and rendered with \`untrusted(tree)\` inside a page, or \`render(tree, { untrusted: true })\`: no raw HTML, event handlers, script URLs, forms or script tags. \`validate(schema, value)\` from the same entry point checks any JSON Schema. The tree's own schema is \`@coherent.js/core/schema.json\`.
- \`@coherent.js/app/mcp\` (and the \`coherent-mcp\` binary) is an MCP server that gives an agent the app's routes, schemas, a view preview and page fetches.`;

/** Doc path (relative to docs/) to its URL slug, as the HTML pages use it. */
export function docSlug(rel, slugify) {
  return rel.replace(/\.md$/i, '').split('/').map(slugify).join('/');
}

function markdownUrl(rel, slugify) {
  return `${SITE_URL}/docs/${docSlug(rel, slugify)}.md`;
}

/** Point a doc's relative `.md` links at the published markdown copies. */
export function absoluteLinks(markdown, rel, slugify) {
  const dir = rel.includes('/') ? rel.split('/').slice(0, -1) : [];
  return markdown.replace(
    /\]\((?!https?:|#|mailto:)([^)\s]+?\.md)(#[^)\s]*)?\)/g,
    (match, target, hash = '') => {
      const parts = [...dir];
      for (const part of target.split('/')) {
        if (part === '..') {
          if (parts.length === 0) return match; // outside docs/: leave it
          parts.pop();
        } else if (part !== '.') parts.push(part);
      }
      return `](${markdownUrl(parts.join('/'), slugify)}${hash})`;
    }
  );
}

/** The docs that LLMS_SECTIONS lists, in order. */
export function listedDocs() {
  return LLMS_SECTIONS.flatMap((section) => Object.keys(section.docs));
}

/**
 * @param {Object} options
 * @param {Array<{rel: string, markdown: string, title: string}>} options.docs - Every doc under docs/
 * @param {(s: string) => string} options.slugify - The site's slug function
 * @returns {{ index: string, full: string, markdown: Array<{ path: string, content: string }> }}
 */
export function buildLlmsFiles({ docs, slugify }) {
  const byRel = new Map(docs.map((doc) => [doc.rel, doc]));
  const missing = docs
    .map((doc) => doc.rel)
    .filter((rel) => !listedDocs().includes(rel));
  const stale = listedDocs().filter((rel) => !byRel.has(rel));
  if (missing.length || stale.length) {
    throw new Error(
      `llms.txt: update LLMS_SECTIONS in website/llms.js (not listed: ${missing.join(', ') || 'none'}; listed but missing: ${stale.join(', ') || 'none'})`
    );
  }

  const index = [
    '# Coherent.js',
    '',
    PRIMER,
    '',
    ...LLMS_SECTIONS.flatMap((section) => [
      `## ${section.title}`,
      '',
      ...Object.entries(section.docs).map(
        ([rel, note]) =>
          `- [${byRel.get(rel).title}](${markdownUrl(rel, slugify)}): ${note}`
      ),
      '',
    ]),
  ].join('\n');

  const full = [
    '# Coherent.js',
    '',
    PRIMER,
    '',
    ...LLMS_SECTIONS.filter((section) => !section.optional).flatMap((section) =>
      Object.keys(section.docs).map((rel) =>
        [
          '---',
          '',
          `Source: ${markdownUrl(rel, slugify)}`,
          '',
          absoluteLinks(byRel.get(rel).markdown.trim(), rel, slugify),
          '',
        ].join('\n')
      )
    ),
  ].join('\n');

  const markdown = docs.map((doc) => ({
    path: `docs/${docSlug(doc.rel, slugify)}.md`,
    content: absoluteLinks(doc.markdown, doc.rel, slugify),
  }));

  return { index, full, markdown };
}
