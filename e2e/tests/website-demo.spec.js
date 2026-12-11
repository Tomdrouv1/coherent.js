/**
 * The website's live demo: the todo app of @coherent.js/app answering in a
 * service worker, as on coherentjs.dev (a static site). Builds only the demo
 * (website/src/demo/build-demo.js) and serves it as static files.
 */

import { test, expect } from '@playwright/test';
import http from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildDemo } from '../../website/src/demo/build-demo.js';

const TYPES = { '.js': 'text/javascript', '.html': 'text/html' };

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

test.describe('website live demo', () => {
  let dir;
  let site;
  let evil;

  test.beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'coherent-demo-'));
    await buildDemo(dir);
    site = await serve(dir);
  });

  test.afterAll(async () => {
    site?.server.close();
    evil?.close();
    await rm(dir, { recursive: true, force: true });
  });

  test('signs up, keeps two tabs in sync and refuses cross-site posts', async ({
    context,
  }) => {
    const page = await context.newPage();
    await page.goto(`${site.url}/demo/`);
    await page.waitForURL('**/demo/login', { timeout: 15_000 });

    await page.goto(`${site.url}/demo/register`);
    await page.fill('input[name=email]', 'ada@example.com');
    await page.fill('input[name=password]', 'short');
    await page.click('form button');
    await expect(page.locator('.error')).toContainText('at least 8');

    await page.fill('input[name=password]', 'correct horse');
    await page.click('form button');
    await page.waitForURL('**/demo/todos');
    await expect(page.locator('header')).toContainText('ada@example.com');

    const second = await context.newPage();
    await second.goto(`${site.url}/demo/todos`);
    await expect(second.locator('#todo-count')).toHaveText('0 left of 0');
    await page.waitForTimeout(300); // let the second tab's event stream open

    await page.fill('input[name=title]', 'Ship rc.0');
    await page.click('#new-todo button');
    await expect(page.locator('#todos li')).toHaveCount(1);
    await expect(second.locator('#todos li')).toHaveCount(1);

    await page.click('#todos li button[data-coherent-post]');
    await expect(page.locator('#todo-count')).toHaveText('0 left of 1');
    await page.reload();
    await expect(page.locator('#todo-count')).toHaveText('0 left of 1');

    // A form on another site posting to the demo: the session cookie goes
    // along (the worker's jar ignores SameSite), the Origin check refuses it.
    evil = http
      .createServer((request, response) => {
        response.writeHead(200, { 'content-type': 'text/html' });
        response.end(
          `<form method="post" action="${site.url}/demo/todos"><input name="title" value="pwned"><button>go</button></form>`
        );
      })
      .listen(0, 'localhost');
    await new Promise((resolve) => evil.once('listening', resolve));
    const attacker = await context.newPage();
    await attacker.goto(`http://localhost:${evil.address().port}/`);
    await attacker.click('button');
    await expect(attacker.locator('body')).toContainText(
      'Cross-site form submissions are refused'
    );
    await page.reload();
    await expect(page.locator('#todos li')).toHaveCount(1);
  });
});
