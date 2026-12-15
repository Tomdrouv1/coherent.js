/**
 * The website's agent demo: examples/ai-agent answering in a service worker
 * on recorded model answers (examples/ai-agent/recordings), as on
 * coherentjs.dev/demo/agent/. Builds only the demos and serves them as
 * static files.
 */

import { test, expect } from '@playwright/test';
import http from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildDemo } from '../../website/src/demo/build-demo.js';

const TYPES = { '.js': 'text/javascript', '.html': 'text/html' };
const recording = JSON.parse(
  await readFile(
    new URL(
      '../../examples/ai-agent/recordings/gemma4-26b.json',
      import.meta.url
    ),
    'utf8'
  )
);

async function serve(root) {
  const server = http.createServer(async (request, response) => {
    let file = path.join(root, new URL(request.url, 'http://x').pathname);
    if (file.endsWith('/')) file = path.join(file, 'index.html');
    try {
      const body = await readFile(file);
      response.writeHead(200, {
        'content-type': TYPES[path.extname(file)] ?? 'text/plain',
      });
      response.end(body);
    } catch {
      response.writeHead(404);
      response.end('not found');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, url: `http://127.0.0.1:${server.address().port}` };
}

/** The recorded question that used a tool and took the least time. */
function quickToolQuestion() {
  const length = ({ calls, runs }) =>
    calls.reduce(
      (total, call) => total + (call.ms ?? call.chunks.at(-1)?.[0] ?? 0),
      0
    ) + runs.reduce((total, run) => total + run.ms, 0);
  return recording.sessions
    .filter((session) => session.runs.some((run) => run.error === undefined))
    .sort((a, b) => length(a) - length(b))[0];
}

test.describe('website agent demo', () => {
  let dir;
  let site;

  test.beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'coherent-agent-demo-'));
    await buildDemo(dir);
    site = await serve(dir);
  });

  test.afterAll(async () => {
    site?.server.close();
    await rm(dir, { recursive: true, force: true });
  });

  test('plays back a recorded answer with its tool calls, next to the todo demo', async ({
    context,
  }) => {
    test.setTimeout(90_000);
    // The todo demo's worker, registered first, controls /demo/ and must
    // leave /demo/agent/ to the agent's own worker.
    const todo = await context.newPage();
    await todo.goto(`${site.url}/demo/`);
    await todo.waitForURL('**/demo/login', { timeout: 15_000 });

    const page = await context.newPage();
    await page.goto(`${site.url}/demo/agent/`);
    await expect(page.locator('.notice')).toContainText('A recording.', {
      timeout: 15_000,
    });
    await expect(page.locator('.notice')).toContainText(recording.model);
    const buttons = page.locator('form.suggestions button');
    await expect(buttons).toHaveCount(recording.sessions.length);

    const session = quickToolQuestion();
    await page
      .locator('form.suggestions button', { hasText: session.question })
      .click();
    await expect(page.locator('#turn-1 .question')).toHaveText(
      session.question
    );
    const turn = page.locator('#turn-1');
    await expect(turn.locator(':scope > details > summary')).toContainText(
      /^Inspector: /,
      { timeout: 60_000 }
    );
    await expect(turn.locator('.steps li')).toHaveCount(session.runs.length);
    await expect(turn.locator('.steps summary').first()).toHaveText(
      session.runs[0].error === undefined
        ? session.runs[0].label
        : `${session.runs[0].label}: failed`
    );
    await expect(turn.locator('.block').first()).toBeVisible();
    await expect(turn).not.toHaveAttribute('data-coherent-events');

    // A question nobody recorded gets the notice that it can't be answered.
    await page.fill('textarea[name=message]', 'Write me a poem');
    await page.click('form.ask button');
    await expect(page.locator('#turn-2 .block')).toContainText(
      'plays back recorded answers',
      { timeout: 15_000 }
    );

    await page.click('a[href="/demo/agent/settings"]');
    await expect(page.locator('dl.settings')).toContainText(recording.model);
    await expect(page.locator('form')).toHaveCount(0);

    await todo.reload();
    await expect(todo).toHaveURL(/\/demo\/login$/);
  });
});
