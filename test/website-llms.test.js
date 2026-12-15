/**
 * llms.txt is what a coding agent reads before writing a Coherent.js app, so
 * a doc left out of it, or a primer naming an export that no longer exists,
 * sends the agent the wrong way without any error.
 */

import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import * as core from '@coherent.js/core';
import * as coreValidate from '@coherent.js/core/validate';
import * as app from '@coherent.js/app';
import * as appNode from '@coherent.js/app/node';
import * as appTesting from '@coherent.js/app/testing';
import * as appMcp from '@coherent.js/app/mcp';
import { absoluteLinks, buildLlmsFiles, listedDocs } from '../website/llms.js';

const docsDir = join(import.meta.dirname, '..', 'docs');
const slugify = (str) =>
  str
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

function userDocs(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === 'superpowers' && dir === docsDir
        ? []
        : userDocs(full);
    }
    return entry.name.endsWith('.md')
      ? [relative(docsDir, full).split('\\').join('/')]
      : [];
  });
}

const docs = userDocs(docsDir).map((rel) => {
  const markdown = readFileSync(join(docsDir, rel), 'utf8');
  return { rel, markdown, title: markdown.match(/^#\s+(.+)$/m)?.[1] ?? rel };
});

describe('llms.txt', () => {
  it('lists every user doc, and only those', () => {
    expect([...listedDocs()].sort()).toEqual(docs.map((doc) => doc.rel).sort());
  });

  it('refuses to build when a doc is not listed', () => {
    expect(() =>
      buildLlmsFiles({
        docs: [
          ...docs,
          { rel: 'new/page.md', markdown: '# New', title: 'New' },
        ],
        slugify,
      })
    ).toThrow(/not listed: new\/page\.md/);
  });

  it('links each doc to its markdown copy', () => {
    const { index, markdown } = buildLlmsFiles({ docs, slugify });
    expect(index).toMatch(/^# Coherent\.js\n\n> /);
    expect(index).toContain(
      '(https://coherentjs.dev/docs/migration/upgrading-to-3-0.md)'
    );
    expect(markdown.map((file) => file.path)).toContain(
      'docs/migration/upgrading-to-3-0.md'
    );
  });

  it('leaves the optional section out of llms-full.txt', () => {
    const { full } = buildLlmsFiles({ docs, slugify });
    expect(full).toContain('Source: https://coherentjs.dev/docs/app/guide.md');
    expect(full).not.toContain(
      'Source: https://coherentjs.dev/docs/packages/vscode-extension.md'
    );
  });

  it('points relative doc links at the published markdown', () => {
    expect(
      absoluteLinks(
        '[guide](../app/guide.md#routes) [x](https://a.dev/b.md) [up](../../README.md)',
        'getting-started/quick-start.md',
        slugify
      )
    ).toBe(
      '[guide](https://coherentjs.dev/docs/app/guide.md#routes) [x](https://a.dev/b.md) [up](../../README.md)'
    );
  });

  it('names only exports that exist', () => {
    const { index } = buildLlmsFiles({ docs, slugify });
    const exportsOf = {
      '@coherent.js/core': core,
      '@coherent.js/core/validate': coreValidate,
      '@coherent.js/app': app,
      '@coherent.js/app/node': appNode,
      '@coherent.js/app/testing': appTesting,
      '@coherent.js/app/mcp': appMcp,
    };
    const named = {
      '@coherent.js/core': [
        'render',
        'renderToStream',
        'untrusted',
        'dangerouslySetInnerContent',
      ],
      '@coherent.js/core/validate': ['validate', 'validateTree'],
      '@coherent.js/app': ['createApp', 'redirect', 'fail'],
      '@coherent.js/app/node': ['serve'],
      '@coherent.js/app/testing': ['createAppClient'],
      '@coherent.js/app/mcp': [],
    };
    for (const [module, names] of Object.entries(named)) {
      expect(index).toContain(module);
      for (const name of names) {
        expect(index).toContain(name);
        expect(exportsOf[module], `${module} exports ${name}`).toHaveProperty(
          name
        );
      }
    }
    for (const removed of ['withState', 'createComponent', 'createEventBus']) {
      expect(core).not.toHaveProperty(removed);
    }
  });
});
