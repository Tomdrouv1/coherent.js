import express from 'express';
import { createRouter } from '@coherent.js/api';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { readFileSync, readdirSync, statSync } from 'fs';
import {
  render,
  renderWithTemplate,
  performanceMonitor,
  registerComponent,
  getComponent,
  createErrorBoundary,
} from '@coherent.js/core';
import { marked } from 'marked';
import { containedPath, escapeHtml, findDoc, stripTags } from './docs-path.js';
import { loadChangelog } from './changelog.js';
import { playgroundEnabled, isDirectLocalRequest, findBlockedUsage } from './playground-guard.js';
import { rateLimit } from 'express-rate-limit';
import { createHighlighter } from 'shiki';

// Initialize Shiki for syntax highlighting
const highlighter = await createHighlighter({
  themes: ['github-dark', 'github-light'],
  langs: ['javascript', 'typescript', 'html', 'css', 'json', 'bash', 'shell'],
});

// Configure marked to use Shiki
marked.use({
  renderer: {
    code({ text, lang }) {
      try {
        return highlighter.codeToHtml(text, {
          lang: lang || 'text',
          themes: { dark: 'github-dark', light: 'github-light' },
          cssVariablePrefix: '--shiki-',
          defaultColor: 'dark',
        });
      } catch {
        const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        return `<pre class="shiki"><code>${escaped}</code></pre>`;
      }
    }
  }
});

export function highlightCode(code, lang = 'javascript') {
  try {
    return highlighter.codeToHtml(code, {
      lang,
      themes: { dark: 'github-dark', light: 'github-light' },
      cssVariablePrefix: '--shiki-',
      defaultColor: 'dark',
    });
  } catch {
    const escaped = code.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return `<pre class="shiki"><code>${escaped}</code></pre>`;
  }
}
import { Examples } from './pages/Examples.js';
import { Home } from './pages/Home.js';
import { DocsPage, DocsIndexPage } from './pages/DocsPage.js';
import { Playground } from './pages/Playground.js';
import { Performance } from './pages/Performance.js';
import { Coverage } from './pages/Coverage.js';
import { StarterAppPage } from './pages/StarterApp.js';
import { Changelog } from './pages/Changelog.js';
import { Layout } from './layout/Layout.js';

// ---------------------------------------------------------------------------
// Component Registry
// ---------------------------------------------------------------------------
registerComponent('Home', Home);
registerComponent('Examples', Examples);
registerComponent('DocsPage', DocsPage);
registerComponent('DocsIndex', DocsIndexPage);
registerComponent('Playground', Playground);
registerComponent('Performance', Performance);
registerComponent('Coverage', Coverage);
registerComponent('StarterApp', StarterAppPage);
registerComponent('Changelog', Changelog);

// Error boundary
const withPageErrorBoundary = createErrorBoundary({
  fallback: (error) => ({
    div: {
      className: 'error-page',
      children: [
        { h1: { text: 'Something went wrong' } },
        { p: { text: error?.message || 'An unexpected error occurred while rendering this page.' } },
        { a: { href: '/', className: 'button primary', text: 'Go Home' } },
      ],
    },
  }),
  onError: (error) => console.error('[Coherent.js] Page render error:', error),
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const websiteRoot = join(__dirname, '..');
const repoRoot = join(__dirname, '../..');

const port = process.env.PORT || 3000;

// ---------------------------------------------------------------------------
// Shared rendering — exported for use by build.js
// ---------------------------------------------------------------------------

export function renderFullPage({ currentPath, componentName, props = {}, title = 'Coherent.js', scripts = [], description }) {
  const Component = getComponent(componentName);
  const SafeComponent = withPageErrorBoundary(Component);
  const content = SafeComponent(props);
  const layoutPath = currentPath === '/' ? '' : currentPath.replace(/^\//, '');
  const page = Layout({ title, currentPath: layoutPath, content, scripts, description });
  return renderWithTemplate(page, { template: '<!DOCTYPE html>\n{{content}}' });
}

export const pageRoutes = [
  { path: '/', component: 'Home', title: 'Coherent.js - Modern Object-Based UI Framework', props: { highlightCode }, scripts: ['/coherent-hydrate.js', '/counter-demo.js'], description: 'Fast server-side rendering and hydration with plain JavaScript objects. Minimal API, no JSX, no build step.' },
  { path: '/playground', component: 'Playground', title: 'Playground - Coherent.js', scripts: ['/codemirror-editor.js', '/playground.js'], description: 'Try Coherent.js in the browser — edit object components and see the rendered HTML live.' },
  { path: '/performance', component: 'Performance', title: 'Performance - Coherent.js', scripts: ['/performance.js'], description: 'Interactive benchmarks for Coherent.js server-side rendering performance.' },
  { path: '/coverage', component: 'Coverage', title: 'Coverage - Coherent.js', description: 'Test coverage reports for the Coherent.js packages.' },
  { path: '/starter-app', component: 'StarterApp', title: 'Starter App - Coherent.js', props: { highlightCode }, description: 'Build your first Coherent.js app in 10 minutes with the starter application.' },
  { path: '/changelog', component: 'Changelog', title: 'Changelog - Coherent.js', props: { entries: loadChangelog(join(repoRoot, 'CHANGELOG.md'), { rewriteLinks: (html) => rewriteDocLinks(html, '') }) }, description: 'Release notes and version history for Coherent.js.' },
];

export { getExamplesList, Layout };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function slugify(str) {
  return str.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

/**
 * Rewrite relative links in rendered docs HTML so they work as site URLs.
 * Markdown docs cross-link each other as relative *.md paths; the site serves
 * them as extensionless directory URLs. Links that resolve outside docs/ are
 * pointed at the GitHub repository instead.
 * `docDir` is the doc's directory relative to docs/ ('' for root-level files).
 */
export function rewriteDocLinks(html, docDir) {
  return html.replace(/href="([^"]+)"/g, (match, href) => {
    if (/^(https?:|mailto:|#)/.test(href)) return match;
    // Root-absolute links: only /docs/*.md needs rewriting (site pages are fine)
    if (href.startsWith('/') && !/^\/docs\/.+\.md(#|$)/i.test(href)) return match;
    const [pathPart, hash] = href.split('#');
    if (!pathPart) return match;
    const anchor = hash ? `#${hash}` : '';
    const isDir = pathPart.endsWith('/');

    // Resolve against the repo root: docs/<docDir>/<href> (absolute /docs/...
    // links are already repo-root-relative)
    const base = pathPart.startsWith('/') ? pathPart.slice(1) : `docs/${docDir ? `${docDir}/` : ''}${pathPart}`;
    const segments = base.split('/');
    const out = [];
    for (const seg of segments) {
      if (seg === '' || seg === '.') continue;
      if (seg === '..') {
        if (out.length === 0) return match; // escapes the repo — leave as-is
        out.pop();
      } else {
        out.push(seg);
      }
    }
    const resolved = out.join('/');

    if (resolved.startsWith('docs/')) {
      if (!/\.md$/i.test(resolved)) return match; // assets / extensionless — leave
      const slug = resolved.slice('docs/'.length).replace(/\.md$/i, '').split('/').map(slugify).join('/');
      return `href="docs/${slug}${anchor}"`;
    }

    // Resolves outside docs/ (examples, root README, …) — link to the repo
    const kind = isDir ? 'tree' : 'blob';
    return `href="https://github.com/Tomdrouv1/coherent.js/${kind}/main/${resolved}${anchor}"`;
  });
}

// Logical section order for the docs sidebar
const SECTION_ORDER = [
  'getting-started',
  'components',
  'client',
  'server',
  'api',
  'database',
  'deployment',
  'packages',
  'advanced',
  'examples',
  'migration',
];

function getDocsSidebar() {
  const docsDir = join(repoRoot, 'docs');
  const groups = {};

  function scan(dir, base = '') {
    try {
      const entries = readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const rel = base ? `${base}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          // Internal working documents, not user documentation
          if (!base && entry.name === 'superpowers') continue;
          scan(join(dir, entry.name), rel);
        } else if (entry.name.endsWith('.md')) {
          const section = rel.includes('/') ? rel.split('/')[0] : null;
          if (!section) continue; // Skip root-level markdown files (README, etc.)
          if (!groups[section]) groups[section] = [];
          const slug = rel.replace(/\.md$/i, '').split('/').map(slugify).join('/');
          const label = entry.name.replace(/\.md$/i, '').replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
          groups[section].push({ href: `docs/${slug}`, label });
        }
      }
    } catch {}
  }

  scan(docsDir);

  // Sort sections by defined order, unknown sections go at the end
  const sortedKeys = Object.keys(groups).sort((a, b) => {
    const ia = SECTION_ORDER.indexOf(a);
    const ib = SECTION_ORDER.indexOf(b);
    if (ia === -1 && ib === -1) return a.localeCompare(b);
    if (ia === -1) return 1;
    if (ib === -1) return 1;
    return ia - ib;
  });

  return sortedKeys.map(key => ({
    title: key.replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
    items: groups[key]
  }));
}

export { getDocsSidebar };

const CATEGORY_ORDER = ['Getting Started', 'Components', 'Features', 'Client-Side', 'Integrations', 'Full Apps'];

function getExamplesList() {
  const examplesDir = join(repoRoot, 'examples');

  const files = readdirSync(examplesDir).filter(file => {
    const filePath = join(examplesDir, file);
    return statSync(filePath).isFile() &&
           file.endsWith('.js') &&
           !file.endsWith('.test.js');
  });

  return files.map(file => {
    const filePath = join(examplesDir, file);
    let code = '';
    let description = '';
    let label = '';
    let category = 'Other';

    try {
      code = readFileSync(filePath, 'utf-8');

      // Parse @name, @category, @description from JSDoc
      const nameMatch = code.match(/@name\s+(.+)/);
      const catMatch = code.match(/@category\s+(.+)/);
      const descMatch = code.match(/@description\s+(.+)/);

      label = nameMatch ? nameMatch[1].trim() : file.replace('.js', '').split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
      category = catMatch ? catMatch[1].trim() : 'Other';
      description = descMatch ? descMatch[1].trim() : 'Explore this Coherent.js example.';
    } catch (error) {
      console.error(`Error reading ${file}:`, error.message);
      description = 'Explore this Coherent.js example.';
      label = file.replace('.js', '');
    }

    return {
      file,
      label,
      category,
      description,
      runCmd: `node examples/${file}`,
      code
    };
  }).sort((a, b) => {
    const ia = CATEGORY_ORDER.indexOf(a.category);
    const ib = CATEGORY_ORDER.indexOf(b.category);
    if (ia !== ib) return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    return a.label.localeCompare(b.label);
  });
}

// ---------------------------------------------------------------------------
// Express app (only starts when run directly, not when imported by build.js)
// ---------------------------------------------------------------------------

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const app = express();
  app.set('strict routing', true);

  // Number of reverse proxies in front of this server (TRUST_PROXY=1 behind
  // one). The rate limiters below and the API router key on the client
  // address; behind a proxy that is not trusted, every client shares one
  // budget, and trusting X-Forwarded-For without a proxy lets clients pick
  // their own address.
  const trustedProxies = Number.parseInt(process.env.TRUST_PROXY ?? '', 10);
  const proxyHops = Number.isInteger(trustedProxies) && trustedProxies > 0 ? trustedProxies : 0;
  if (proxyHops > 0) app.set('trust proxy', proxyHops);

  // Page routes — before static files
  for (const route of pageRoutes) {
    app.get(route.path, (req, res) => {
      const html = renderFullPage({
        currentPath: route.path,
        componentName: route.component,
        props: route.props,
        title: route.title,
        scripts: route.scripts,
        description: route.description,
      });
      res.type('html').send(html);
    });
  }

  app.get(['/examples', '/examples/'], (req, res) => {
    const html = renderFullPage({
      currentPath: '/examples',
      componentName: 'Examples',
      props: { items: getExamplesList(), highlightCode },
      title: 'Examples - Coherent.js',
    });
    res.type('html').send(html);
  });

  // Docs index — with sidebar
  app.get('/docs', (req, res) => {
    const sidebar = getDocsSidebar();
    const page = Layout({ title: 'Documentation | Coherent.js', sidebar, currentPath: 'docs', baseHref: '/', content: DocsIndexPage({}) });
    const html = '<!DOCTYPE html>\n' + render(page);
    res.type('html').send(html);
  });

  // Dynamic docs routes — reads markdown from docs/ and renders with Layout.
  // Rate-limited because every request stats and reads files.
  const docsLimiter = rateLimit({
    windowMs: 60_000,
    limit: 240,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
  });
  // A regex route, so the slug arrives as one string in req.params[0]. The
  // Express 5 wildcard `/docs/*slug` would hand it over split into an array of
  // path segments instead.
  app.get(/^\/docs\/(.+)$/, docsLimiter, (req, res) => {
    const slug = req.params[0];
    if (!slug) { res.redirect('/docs'); return; }
    const docsDir = join(repoRoot, 'docs');

    // The slug only selects a page from the listing of docs/: the file read
    // and the slug put back into the page come from that listing, never
    // from the URL, so '../../secrets' or a slug carrying markup through a
    // '/..' segment ('x"><img …/../guide') reaches nothing.
    const doc = findDoc(docsDir, slug);
    if (!doc) {
      res.status(404).type('html').send(renderFullPage({
        currentPath: '/docs',
        componentName: 'DocsPage',
        props: { title: 'Not Found', html: '<p>Documentation page not found.</p>' },
        title: 'Not Found - Coherent.js',
      }));
      return;
    }

    const md = readFileSync(doc.file, 'utf-8');
    // Relative links resolve from the file's own directory (for a directory
    // index that is the directory itself, not its parent).
    const htmlBody = rewriteDocLinks(marked.parse(md), doc.dir);
    const title = (md.match(/^#\s+(.+)$/m) || [null, 'Documentation'])[1];

    // Extract headings from the rendered HTML (not raw markdown) for accurate matching
    const headings = [];
    const htmlHeadingRegex = /<(h[23])>([\s\S]*?)<\/\1>/gi;
    let hMatch;
    while ((hMatch = htmlHeadingRegex.exec(htmlBody)) !== null) {
      const level = hMatch[1].toLowerCase();
      const innerHtml = hMatch[2];
      // Strip tags, then drop any leftover angle brackets: tag stripping
      // alone leaves '<script' behind on malformed input like '<a <script'.
      // This is a plain-text label, so stray brackets are not worth keeping.
      const plainText = stripTags(innerHtml).replace(/[<>]/g, '').trim();
      const id = slugify(plainText);
      headings.push({ level, text: plainText, id, original: hMatch[0] });
    }

    // `doc.slug` (from the listing) and `h.text` (from the document) both
    // land in markup here, so every interpolated value is escaped for the
    // attribute or element it lands in. slugify() already reduces h.id to
    // [a-z0-9-], making its escaping a no-op in practice — it is there so the
    // safety holds at each sink rather than depending on how the id was built.
    // Smooth scrolling lives in toc-active.js, which reads data-toc-target;
    // an inline handler would put the id inside a JS string, where HTML
    // escaping does not help because the attribute is decoded before it runs.
    const currentDocPath = escapeHtml(`docs/${doc.slug}`);
    const tocHtml = headings.length > 0
      ? `<div class="toc-box"><div class="toc-title">On this page</div><ul class="toc-list">${headings.map(h => {
          const id = escapeHtml(h.id);
          return `<li class="${h.level}"><a href="${currentDocPath}#${id}" data-toc-target="${id}">${escapeHtml(h.text)}</a></li>`;
        }).join('')}</ul></div>`
      : '';

    // Inject IDs into the heading tags in the rendered HTML
    let contentHtml = htmlBody;
    for (const h of headings) {
      contentHtml = contentHtml.replace(
        h.original,
        `<${h.level} id="${escapeHtml(h.id)}">${h.original.slice(h.level.length + 2, -(h.level.length + 3))}</${h.level}>`
      );
    }

    // Render with Layout
    const sidebar = getDocsSidebar();
    const page = Layout({ title: `${title} | Coherent.js Docs`, sidebar, currentPath: `docs/${doc.slug}`, baseHref: '/' });
    let html = '<!DOCTYPE html>\n' + render(page);
    html = html.replace('[[[COHERENT_CONTENT_PLACEHOLDER]]]', `<div class="markdown-body">${contentHtml}</div>`);
    html = html.replace('[[[COHERENT_BREADCRUMBS_PLACEHOLDER]]]', '');
    html = html.replace('[[[COHERENT_TOC_PLACEHOLDER]]]', tocHtml);

    res.type('html').send(html);
  });

  // Static files
  const isDev = process.env.NODE_ENV !== 'production';
  const staticOpts = isDev ? { etag: false, lastModified: false, maxAge: 0 } : { maxAge: '1h' };
  app.use(express.static(join(websiteRoot, 'public'), staticOpts));
  app.use('/examples-src', express.static(join(repoRoot, 'examples'), staticOpts));

  // API routes
  const apiRouter = createRouter({
    '/api': {
      examples: {
        GET: {
          handler: (req, res) => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(getExamplesList()));
          }
        },
        ':filename': {
          GET: {
            handler: (req, res) => {
              const { filename } = req.params;
              const filePath = containedPath(join(repoRoot, 'examples'), filename);
              if (!filePath) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Invalid filename' }));
                return;
              }
              try {
                if (!statSync(filePath).isFile()) {
                  res.writeHead(404, { 'Content-Type': 'application/json' });
                  res.end(JSON.stringify({ error: 'Example file not found' }));
                  return;
                }
                res.writeHead(200, { 'Content-Type': 'text/plain' });
                res.end(readFileSync(filePath, 'utf-8'));
              } catch (error) {
                const code = error.code === 'ENOENT' ? 404 : 500;
                res.writeHead(code, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: error.code === 'ENOENT' ? 'Example file not found' : error.message }));
              }
            }
          }
        }
      }
    }
  }, { trustProxy: proxyHops });

  app.get('/api/perf', (req, res) => { res.json(performanceMonitor.getStats()); });

  // Search index — built from actual docs and pages
  app.get('/api/search-index', (req, res) => {
    const index = [];

    // Add page routes
    for (const route of pageRoutes) {
      index.push({ title: route.title.replace(' - Coherent.js', ''), url: route.path, type: 'page' });
    }
    index.push({ title: 'Examples & Demos', url: '/examples', type: 'page' });

    // Add docs
    const docsDir = join(repoRoot, 'docs');
    function scanDocs(dir, base) {
      try {
        const entries = readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          const rel = base ? `${base}/${entry.name}` : entry.name;
          if (entry.isDirectory()) { scanDocs(join(dir, entry.name), rel); }
          else if (entry.name.endsWith('.md')) {
            const content = readFileSync(join(dir, entry.name), 'utf-8');
            const title = (content.match(/^#\s+(.+)$/m) || [null, entry.name.replace('.md', '')])[1];
            const slug = rel.replace(/\.md$/i, '').split('/').map(s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-')).join('/');
            const snippet = content.replace(/^#.+$/gm, '').replace(/[#*`\[\]()]/g, '').trim().substring(0, 150);
            index.push({ title, url: `/docs/${slug}`, content: snippet, type: 'docs' });
          }
        }
      } catch {}
    }
    scanDocs(docsDir, '');

    res.json(index);
  });

  // Playground execution. Runs the submitted code in a child node process,
  // which is arbitrary command execution for whoever can reach it, so it is a
  // local development tool: off in production and only answered for requests
  // made directly from this machine. See playground-guard.js.
  // Each request spawns a node process, so this limit is much tighter.
  const playgroundLimiter = rateLimit({
    windowMs: 60_000,
    limit: 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
  });
  const playgroundOn = playgroundEnabled();
  app.post('/__playground/run', playgroundLimiter, express.json({ limit: '100kb' }), (req, res) => {
    if (!playgroundOn) {
      return res.status(404).json({ code: 1, stderr: 'Server-side code execution is disabled in production. Run the website locally (pnpm website:dev) to execute code.' });
    }
    if (!isDirectLocalRequest(req)) {
      return res.status(403).json({ code: 1, stderr: 'Server-side code execution is only available from localhost.' });
    }
    const { code } = req.body ?? {};
    if (typeof code !== 'string' || !code) return res.status(400).json({ code: 1, stderr: 'No code provided' });
    if (code.length > 102400) return res.status(400).json({ code: 1, stderr: 'Code exceeds maximum size (100KB)' });

    const blocked = findBlockedUsage(code);
    if (blocked) return res.status(400).json({ code: 1, stderr: blocked });

    // Snippets may end in a top-level `return` (the default one returns App()),
    // which only parses inside a function, so they run wrapped. Example files
    // use static import/export, which only parse at module top level, so they
    // run as written; `--input-type=module` already allows top-level await.
    const isModule = /^\s*(?:import(?!\s*\()|export)\b/m.test(code);
    const program = isModule ? code : `(async () => {\n${code}\n})().catch(console.error);`;
    import('child_process').then(({ spawn }) => {
      // Code on stdin resolves bare imports from the working directory. Run it
      // from examples/, which depends on every @coherent.js package, rather
      // than wherever the server was started (the repo root links none).
      const child = spawn('node', ['--input-type=module'], {
        cwd: join(repoRoot, 'examples'),
        timeout: 5000,
        env: { NODE_ENV: 'sandbox', PATH: process.env.PATH },
      });
      let stdout = '', stderr = '';
      child.stdout.on('data', (d) => { stdout += d.toString(); });
      child.stderr.on('data', (d) => { stderr += d.toString(); });
      child.on('close', (exitCode) => { res.json({ code: exitCode || 0, stdout, stderr }); });
      child.on('error', (error) => { if (!res.headersSent) res.status(500).json({ code: 1, stdout: '', stderr: error.message }); });
      child.stdin.write(program);
      child.stdin.end();
    });
  });

  // The API router answers every request it is given (a JSON 404 when no route
  // matches) and resolves to undefined, so only /api/ requests go to it. It
  // reads request bodies itself: no body parser runs in front of it.
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/')) return next();
    apiRouter.handle(req, res).catch(next);
  });

  // Loopback by default: this server is for local development and its
  // playground runs code. HOST=0.0.0.0 exposes it on the network.
  const host = process.env.HOST || '127.0.0.1';
  app.listen(port, host, () => {
    console.log(`Coherent.js website running at http://${host === '127.0.0.1' ? 'localhost' : host}:${port}`);
    if (!playgroundOn) console.log('  Playground code execution: disabled (NODE_ENV=production)');
    console.log('  Stack: Express + @coherent.js/integrations/express + @coherent.js/api + @coherent.js/core SSR');
  });
}
