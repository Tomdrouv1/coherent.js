#!/usr/bin/env node
/**
 * Static site generator for the Coherent.js website.
 * Imports the same renderFullPage() used by the dev server,
 * so dev and production always produce identical output.
 */
import fs from 'node:fs/promises';
import {
  existsSync,
  readdirSync,
  statSync,
  readFileSync,
  cpSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { marked } from 'marked';
import { createHighlighter } from 'shiki';

// Reuse the same rendering pipeline as the dev server
import {
  renderFullPage,
  pageRoutes,
  getExamplesList,
  highlightCode,
  Layout,
  rewriteDocLinks,
} from './src/index.js';
import { render } from '@coherent.js/core';
import { buildLlmsFiles } from './llms.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const DIST_DIR = path.join(__dirname, 'dist');
const PUBLIC_DIR = path.join(__dirname, 'public');
const DOCS_DIR = path.join(repoRoot, 'docs');

// ---------------------------------------------------------------------------
// Shiki syntax highlighting for markdown docs
// ---------------------------------------------------------------------------
const highlighter = await createHighlighter({
  themes: ['github-dark', 'github-light'],
  langs: [
    'javascript',
    'typescript',
    'html',
    'css',
    'json',
    'bash',
    'shell',
    'yaml',
    'markdown',
    'jsx',
    'tsx',
  ],
});

marked.use({
  renderer: {
    code({ text, lang }) {
      const language = lang || 'text';
      try {
        return highlighter.codeToHtml(text, {
          lang: language,
          themes: { dark: 'github-dark', light: 'github-light' },
          cssVariablePrefix: '--shiki-',
          defaultColor: 'dark',
        });
      } catch {
        const escaped = text
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
        return `<pre class="shiki"><code>${escaped}</code></pre>`;
      }
    },
  },
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function ensureDir(dir) {
  await fs.mkdir(dir, { recursive: true });
}

const SITE_URL = 'https://coherentjs.dev';
const builtRoutes = [];

async function writePage(route, html) {
  const dir = path.join(DIST_DIR, route);
  await ensureDir(dir);
  await fs.writeFile(path.join(dir, 'index.html'), html);
  builtRoutes.push(route.split(path.sep).join('/'));
}

async function writeSitemap() {
  const urls = builtRoutes
    .map((route) => (route ? `${SITE_URL}/${route}` : `${SITE_URL}/`))
    .map((url) => `  <url><loc>${url}</loc></url>`)
    .join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
  await fs.writeFile(path.join(DIST_DIR, 'sitemap.xml'), xml);
  console.log(`Wrote sitemap.xml (${builtRoutes.length} URLs)`);
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function slugify(str) {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

// ---------------------------------------------------------------------------
// Build pages — uses renderFullPage from dev server
// ---------------------------------------------------------------------------

async function buildPages() {
  console.log('Building pages...');

  // Build all routes from the shared route table
  for (const route of pageRoutes) {
    const html = renderFullPage({
      currentPath: route.path,
      componentName: route.component,
      props: route.props,
      title: route.title,
      scripts: route.scripts,
      description: route.description,
    });
    const dir = route.path === '/' ? '' : route.path.replace(/^\//, '');
    await writePage(dir, html);
    console.log(`  ${route.path}`);
  }

  // Examples page (dynamic data). Without highlightCode the page falls back
  // to plain <pre><code>: the dev server passed it, this build did not, so
  // the deployed examples were never highlighted.
  const examplesHtml = renderFullPage({
    currentPath: '/examples',
    componentName: 'Examples',
    props: { items: getExamplesList(), highlightCode },
    title: 'Examples - Coherent.js',
  });
  await writePage('examples', examplesHtml);
  console.log('  /examples');
}

// ---------------------------------------------------------------------------
// Build docs — markdown processing with Shiki highlighting
// ---------------------------------------------------------------------------

async function collectDocs(dir, base = '') {
  const docs = [];
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const rel = base ? `${base}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        // Internal working documents, not user documentation
        if (!base && entry.name === 'superpowers') continue;
        docs.push(...(await collectDocs(path.join(dir, entry.name), rel)));
      } else if (entry.name.endsWith('.md')) {
        docs.push({ rel, full: path.join(dir, entry.name) });
      }
    }
  } catch {}
  return docs;
}

// Logical section order for the docs sidebar (must match index.js)
const SECTION_ORDER = [
  'getting-started',
  'app',
  'components',
  'client',
  'server',
  'api',
  'data',
  'deployment',
  'packages',
  'advanced',
  'examples',
  'migration',
];

function buildSidebar(docs) {
  const groups = {};
  for (const d of docs) {
    const parts = d.rel.replace(/\\/g, '/').split('/');
    const section = parts.length > 1 ? parts[0] : null;
    if (!section) continue; // Skip root-level markdown files (README, etc.)
    if (!groups[section]) groups[section] = [];
    const slug = d.rel
      .replace(/\.md$/i, '')
      .replace(/\\/g, '/')
      .split('/')
      .map(slugify)
      .join('/');
    const label = path
      .basename(d.rel, '.md')
      .replace(/[-_]/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
    groups[section].push({ href: `docs/${slug}`, label });
  }

  const sortedKeys = Object.keys(groups).sort((a, b) => {
    const ia = SECTION_ORDER.indexOf(a);
    const ib = SECTION_ORDER.indexOf(b);
    if (ia === -1 && ib === -1) return a.localeCompare(b);
    if (ia === -1) return 1;
    if (ib === -1) return 1;
    return ia - ib;
  });

  return sortedKeys.map((key) => ({
    title: key.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
    items: groups[key],
  }));
}

async function buildDocs() {
  console.log('Building docs...');
  const docs = await collectDocs(DOCS_DIR);
  if (!docs.length) {
    console.log('  No docs found');
    return;
  }

  const sidebar = buildSidebar(docs);
  const forLlms = [];

  for (const d of docs) {
    const md = await fs.readFile(d.full, 'utf8');
    const rel = d.rel.replace(/\\/g, '/');
    const docDir = rel.includes('/')
      ? rel.split('/').slice(0, -1).join('/')
      : '';
    const htmlBody = rewriteDocLinks(marked.parse(md), docDir);
    const title = (md.match(/^#\s+(.+)$/m) || [null, 'Documentation'])[1];
    const slug = rel.replace(/\.md$/i, '').split('/').map(slugify).join('/');

    // Docs pages still use placeholder approach for breadcrumbs/TOC
    const page = Layout({
      title: `${title} | Coherent.js Docs`,
      sidebar,
      currentPath: `docs/${slug}`,
      baseHref: '/',
    });
    let html = render(page);
    html = '<!DOCTYPE html>\n' + html;
    html = html.replace(
      '[[[COHERENT_CONTENT_PLACEHOLDER]]]',
      `<div class="markdown-body">${htmlBody}</div>`
    );
    html = html.replace('[[[COHERENT_BREADCRUMBS_PLACEHOLDER]]]', '');
    html = html.replace('[[[COHERENT_TOC_PLACEHOLDER]]]', '');

    await writePage(path.join('docs', slug), html);
    console.log(`  /docs/${slug}`);
    forLlms.push({ rel, markdown: md, title });
  }

  const llms = buildLlmsFiles({ docs: forLlms, slugify });
  for (const file of llms.markdown) {
    await fs.writeFile(path.join(DIST_DIR, file.path), file.content);
  }
  await fs.writeFile(path.join(DIST_DIR, 'llms.txt'), llms.index);
  await fs.writeFile(path.join(DIST_DIR, 'llms-full.txt'), llms.full);
  console.log(
    `  /llms.txt, /llms-full.txt and ${llms.markdown.length} /docs/*.md`
  );

  // Docs index
  const { DocsIndexPage } = await import('./src/pages/DocsPage.js');
  const indexPage = Layout({
    title: 'Documentation | Coherent.js',
    sidebar,
    currentPath: 'docs',
    baseHref: '/',
    content: DocsIndexPage({}),
  });
  const indexHtml = '<!DOCTYPE html>\n' + render(indexPage);
  await writePage('docs', indexHtml);
  console.log('  /docs (index)');
}

// ---------------------------------------------------------------------------
// Copy static assets
// ---------------------------------------------------------------------------

async function copyPublic() {
  console.log('Copying public assets...');
  if (existsSync(PUBLIC_DIR)) {
    cpSync(PUBLIC_DIR, DIST_DIR, { recursive: true });
  }
}

// ---------------------------------------------------------------------------
// Live demo
// ---------------------------------------------------------------------------

// packages/app/demo runs in a service worker (website/src/demo/sw.js): this
// static site has no server. demo/index.html registers the worker. The agent
// demo (website/src/agent-demo/sw.js) does the same at /demo/agent, on
// recorded model answers.
async function buildDemo() {
  console.log('Building the live demos...');
  const { buildDemo: build } = await import('./src/demo/build-demo.js');
  await build(DIST_DIR);
  console.log('  /demo');
  console.log('  /demo/agent');
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  console.log('Building Coherent.js website...\n');

  // Clean dist
  await fs.rm(DIST_DIR, { recursive: true, force: true });
  await ensureDir(DIST_DIR);

  // Copy public assets first (pages overwrite index.html)
  await copyPublic();

  // Build pages using the same renderFullPage as dev server
  await buildPages();

  // Build docs with Shiki highlighting
  await buildDocs();

  // Live demos in service workers: the todo app of @coherent.js/app, and
  // the agent on recorded answers
  await buildDemo();

  // Sitemap covers every page written above
  await writeSitemap();

  console.log(`\nBuilt website to ${DIST_DIR}`);
}

main().catch((err) => {
  console.error('Build failed:', err);
  process.exit(1);
});
