/**
 * Tests for the guards on the website's POST /__playground/run endpoint,
 * which runs submitted code in a child node process (GHSA-pc5q-fv2r-vp48:
 * the blocklist let `node:child_process` through, and the endpoint answered
 * any client).
 */

import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { playgroundEnabled, isDirectLocalRequest, findBlockedUsage } from '../website/src/playground-guard.js';

const req = (remoteAddress, headers = { host: 'localhost:3000' }) => ({ socket: { remoteAddress }, headers });

describe('playgroundEnabled', () => {
  it('is off in production', () => {
    expect(playgroundEnabled({ NODE_ENV: 'production' })).toBe(false);
  });

  it('is on otherwise', () => {
    expect(playgroundEnabled({})).toBe(true);
    expect(playgroundEnabled({ NODE_ENV: 'development' })).toBe(true);
  });
});

describe('isDirectLocalRequest', () => {
  it('accepts loopback addresses', () => {
    expect(isDirectLocalRequest(req('127.0.0.1'))).toBe(true);
    expect(isDirectLocalRequest(req('::1'))).toBe(true);
    expect(isDirectLocalRequest(req('::ffff:127.0.0.1'))).toBe(true);
  });

  it('rejects other addresses', () => {
    expect(isDirectLocalRequest(req('192.168.1.20'))).toBe(false);
    expect(isDirectLocalRequest(req('203.0.113.7'))).toBe(false);
    expect(isDirectLocalRequest(req(undefined))).toBe(false);
  });

  it('rejects loopback requests that came through a proxy', () => {
    expect(isDirectLocalRequest(req('127.0.0.1', { host: 'localhost:3000', 'x-forwarded-for': '203.0.113.7' }))).toBe(false);
    expect(isDirectLocalRequest(req('127.0.0.1', { host: 'localhost:3000', forwarded: 'for=203.0.113.7' }))).toBe(false);
    expect(isDirectLocalRequest(req('::1', { host: 'localhost:3000', 'x-real-ip': '203.0.113.7' }))).toBe(false);
  });
});

describe('isDirectLocalRequest against DNS rebinding', () => {
  it('accepts local Host and Origin values', () => {
    expect(isDirectLocalRequest(req('127.0.0.1', { host: '127.0.0.1:3000', origin: 'http://127.0.0.1:3000' }))).toBe(true);
    expect(isDirectLocalRequest(req('::1', { host: '[::1]:3000', origin: 'http://[::1]:3000' }))).toBe(true);
    expect(isDirectLocalRequest(req('127.0.0.1', { host: 'localhost' }))).toBe(true);
  });

  it('rejects a rebound domain in Host', () => {
    expect(isDirectLocalRequest(req('127.0.0.1', { host: 'attacker.example:3000' }))).toBe(false);
    expect(isDirectLocalRequest(req('127.0.0.1', { host: 'localhost.attacker.example' }))).toBe(false);
    expect(isDirectLocalRequest(req('127.0.0.1', {}))).toBe(false);
  });

  it('rejects a foreign Origin', () => {
    expect(isDirectLocalRequest(req('127.0.0.1', { host: 'localhost:3000', origin: 'https://attacker.example' }))).toBe(false);
    expect(isDirectLocalRequest(req('127.0.0.1', { host: 'localhost:3000', origin: 'null' }))).toBe(false);
  });
});

describe('findBlockedUsage', () => {
  it('blocks node: prefixed built-ins', () => {
    expect(findBlockedUsage("import { exec } from 'node:child_process';")).toMatch(/node:child_process/);
    expect(findBlockedUsage("const cp = await import('node:child_process');")).toMatch(/not allowed/);
    expect(findBlockedUsage("import fs from 'node:fs/promises';")).toMatch(/not allowed/);
  });

  it('blocks the advisory payload, where a later string literal hid the import', () => {
    expect(findBlockedUsage('import { execSync } from "node:child_process"; console.log(execSync("id").toString())')).toMatch(/not allowed/);
    expect(findBlockedUsage('import { spawn } from "child_process"; spawn("id", ["-u"])')).toMatch(/not allowed/);
  });

  it('blocks require and template-literal specifiers', () => {
    expect(findBlockedUsage("const cp = require('child_process')")).toMatch(/not allowed/);
    expect(findBlockedUsage('const cp = await import(`node:child_process`)')).toMatch(/not allowed/);
  });

  it('blocks bare built-ins and module', () => {
    expect(findBlockedUsage("import { spawn } from 'child_process';")).toMatch(/not allowed/);
    expect(findBlockedUsage("import { createRequire } from 'node:module';")).toMatch(/not allowed/);
  });

  it('blocks listed globals', () => {
    expect(findBlockedUsage('console.log(process.env.HOME)')).toMatch(/process\.env/);
  });

  it('allows harmless node: built-ins the examples use', () => {
    expect(findBlockedUsage("import { fileURLToPath } from 'node:url';")).toBeNull();
  });

  it('passes every example file in examples/', () => {
    // express-integration.js and partial-updates.js start a server and read
    // process.env, which the playground refuses by design.
    const servers = new Set(['express-integration.js', 'partial-updates.js']);
    const dir = fileURLToPath(new URL('../examples/', import.meta.url));
    const files = readdirSync(dir).filter((f) => f.endsWith('.js') && !servers.has(f));
    for (const name of files) {
      expect(findBlockedUsage(readFileSync(join(dir, name), 'utf8')), name).toBeNull();
    }
  });

  it('allows Coherent.js imports and plain code', () => {
    expect(findBlockedUsage("import { render } from '@coherent.js/core';\nconsole.log(render({ p: { text: 'hi' } }));")).toBeNull();
  });
});
