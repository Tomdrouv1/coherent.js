/**
 * Tests for the guards on the website's POST /__playground/run endpoint,
 * which runs submitted code in a child node process (GHSA-pc5q-fv2r-vp48:
 * the blocklist let `node:child_process` through, and the endpoint answered
 * any client).
 */

import { describe, it, expect } from 'vitest';
import { playgroundEnabled, isDirectLocalRequest, findBlockedUsage } from '../website/src/playground-guard.js';

const req = (remoteAddress, headers = {}) => ({ socket: { remoteAddress }, headers });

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
    expect(isDirectLocalRequest(req('127.0.0.1', { 'x-forwarded-for': '203.0.113.7' }))).toBe(false);
    expect(isDirectLocalRequest(req('127.0.0.1', { forwarded: 'for=203.0.113.7' }))).toBe(false);
    expect(isDirectLocalRequest(req('::1', { 'x-real-ip': '203.0.113.7' }))).toBe(false);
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

  it('allows Coherent.js imports and plain code', () => {
    expect(findBlockedUsage("import { render } from '@coherent.js/core';\nconsole.log(render({ p: { text: 'hi' } }));")).toBeNull();
  });
});
