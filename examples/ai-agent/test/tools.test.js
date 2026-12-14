import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTools, htmlToText, isPrivateAddress } from '../tools.js';

let base;
let folder;

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'agent-tools-'));
  folder = join(base, 'notes');
  await mkdir(join(folder, 'trips'), { recursive: true });
  await writeFile(join(folder, 'notes.txt'), 'Buy milk.');
  await writeFile(join(folder, 'trips', 'rome.md'), '# Rome');
  await writeFile(join(folder, '.hidden'), 'x');
  await writeFile(join(folder, 'photo.bin'), Buffer.from([1, 0, 2]));
  await writeFile(join(base, 'secret.txt'), 'outside');
  await symlink(join(base, 'secret.txt'), join(folder, 'link.txt'));
});

afterAll(() => rm(base, { recursive: true, force: true }));

describe('file tools', () => {
  it('are only there when a folder is given', () => {
    expect(Object.keys(createTools())).toEqual([]);
    expect(Object.keys(createTools({ folder: '/tmp' }))).toEqual([
      'list_files',
      'read_file',
    ]);
  });

  it('list a folder and read a file by its relative path', async () => {
    const { list_files, read_file } = createTools({ folder });
    expect(await list_files.run({})).toBe(
      'link.txt\nnotes.txt\nphoto.bin\ntrips/'
    );
    expect(await list_files.run({ path: 'trips' })).toBe('rome.md');
    expect(await read_file.run({ path: 'trips/rome.md' })).toBe('# Rome');
    expect(read_file.label({ path: 'notes.txt' })).toBe('Read notes.txt');
  });

  it.each([
    ['a parent path', '../secret.txt', /outside the folder/],
    ['a symbolic link that leads out', 'link.txt', /outside the folder/],
    ['an absolute path, read inside the folder', '/secret.txt', /No such file/],
    ['a binary file', 'photo.bin', /not a text file/],
  ])('refuse %s', async (_label, path, error) => {
    const { read_file } = createTools({ folder });
    await expect(read_file.run({ path })).rejects.toThrow(error);
  });
});

function page(body, { status = 200, type = 'text/html', location } = {}) {
  return new Response(body, {
    status,
    headers: {
      'content-type': type,
      ...(location && { location }),
    },
  });
}

function webTools(responses, addresses = { 'example.com': '93.184.215.14' }) {
  const fetched = [];
  const tools = createTools({
    web: true,
    lookup: async (host) =>
      host in addresses ? [{ address: addresses[host] }] : [],
    fetch: async (url, init) => {
      fetched.push({ url, redirect: init.redirect });
      return responses[url] ?? page('missing', { status: 404 });
    },
  });
  return { fetchPage: tools.fetch_page, fetched };
}

describe('fetch_page', () => {
  it('reads a page as text, without its markup and scripts', async () => {
    const { fetchPage, fetched } = webTools({
      'https://example.com/': page(
        '<html><head><title>Ex &amp; co</title><script>alert(1)</script></head><body><h1>Hello</h1><p>One<br>two &lt;3</p></body></html>'
      ),
    });
    expect(await fetchPage.run({ url: 'https://example.com/' })).toBe(
      'Ex & co\n\nHello\nOne\ntwo <3'
    );
    expect(fetched).toEqual([
      { url: 'https://example.com/', redirect: 'manual' },
    ]);
    expect(fetchPage.label({ url: 'https://example.com/a' })).toBe(
      'Opened example.com'
    );
  });

  it.each([
    ['a file: URL', 'file:///etc/passwd', /Only http and https/],
    ['localhost', 'http://localhost:11434/api/tags', /local or private/],
    ['a private address', 'http://192.168.1.1/', /local or private/],
    ['an IPv6 loopback', 'http://[::1]:3100/', /local or private/],
    [
      'loopback written as an IPv4-mapped IPv6 address',
      'http://[::ffff:127.0.0.1]:11434/api/tags',
      /local or private/,
    ],
    [
      'a mapped private address in hex',
      'http://[::ffff:a00:1]/',
      /local or private/,
    ],
    [
      'a host that does not resolve',
      'https://nowhere.test/',
      /local or private/,
    ],
    ['not a URL', 'example', /Not a URL/],
  ])('refuses %s', async (_label, url, error) => {
    const { fetchPage, fetched } = webTools(
      {},
      {
        'example.com': '93.184.215.14',
        localhost: '127.0.0.1',
      }
    );
    await expect(fetchPage.run({ url })).rejects.toThrow(error);
    expect(fetched).toEqual([]);
  });

  it('checks each redirect, so a public page cannot send it to a private one', async () => {
    const { fetchPage, fetched } = webTools({
      'https://example.com/go': page('', {
        status: 302,
        location: 'http://127.0.0.1:11434/api/tags',
      }),
    });
    await expect(
      fetchPage.run({ url: 'https://example.com/go' })
    ).rejects.toThrow(/127.0.0.1 is a local or private address/);
    expect(fetched).toHaveLength(1);
  });

  it('checks a redirect to a mapped IPv6 loopback too', async () => {
    const { fetchPage, fetched } = webTools({
      'https://example.com/go': page('', {
        status: 302,
        location: 'http://[::ffff:7f00:1]:11434/api/tags',
      }),
    });
    await expect(
      fetchPage.run({ url: 'https://example.com/go' })
    ).rejects.toThrow(/local or private address/);
    expect(fetched).toHaveLength(1);
  });

  it('follows a redirect to a public page', async () => {
    const { fetchPage } = webTools({
      'https://example.com/old': page('', { status: 301, location: '/new' }),
      'https://example.com/new': page('Moved here', { type: 'text/plain' }),
    });
    expect(await fetchPage.run({ url: 'https://example.com/old' })).toBe(
      'Moved here'
    );
  });

  it('refuses a page that is not text', async () => {
    const { fetchPage } = webTools({
      'https://example.com/a.png': page('x', { type: 'image/png' }),
    });
    await expect(
      fetchPage.run({ url: 'https://example.com/a.png' })
    ).rejects.toThrow(/not a text page \(image\/png\)/);
  });
});

describe('isPrivateAddress', () => {
  it.each([
    ['127.0.0.1', true],
    ['10.2.3.4', true],
    ['172.16.0.1', true],
    ['172.32.0.1', false],
    ['192.168.0.10', true],
    ['169.254.169.254', true],
    ['100.64.0.1', true],
    ['0.0.0.0', true],
    ['224.0.0.1', true],
    ['8.8.8.8', false],
    ['::1', true],
    ['fd00::1', true],
    ['fe80::1', true],
    ['::ffff:127.0.0.1', true],
    ['::ffff:7f00:1', true],
    ['::ffff:a9fe:a9fe', true],
    ['::7f00:1', true],
    ['::ffff:808:808', false],
    ['2606:4700::1111', false],
  ])('%s is private: %s', (address, expected) => {
    expect(isPrivateAddress(address)).toBe(expected);
  });
});

describe('htmlToText', () => {
  it('keeps the text of the body and decodes entities', () => {
    expect(
      htmlToText(
        '<style>p{}</style><ul><li>A &#38; B</li><li>&#x263A;</li></ul><!-- note -->'
      )
    ).toBe('A & B\n☺');
  });
});
