#!/usr/bin/env node
/**
 * Prints the version the next GitHub release should carry, so Release Drafter
 * drafts the version changesets will actually publish instead of guessing one
 * from PR labels.
 *
 * Usage: node scripts/release-drafter-version.mjs [changeset-status.json]
 *
 * - With pending changesets (the status file from `changeset status --output`
 *   lists bumped @coherent.js/* packages): the highest new version among them.
 *   The packages are fixed (one shared version), so they all carry it.
 * - Without (the version PR has merged, or nothing is pending): the highest
 *   version among the published @coherent.js/* package.json files.
 *
 * Writes `version=` and `prerelease=` lines, the format of $GITHUB_OUTPUT.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const SCOPE = '@coherent.js/';

function parse(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(version);
  if (!match) throw new Error(`Not a semver version: ${version}`);
  return {
    core: match.slice(1, 4).map(Number),
    pre: match[4] ? match[4].split('.') : [],
  };
}

export function compareVersions(a, b) {
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < 3; i++) {
    if (x.core[i] !== y.core[i]) return x.core[i] - y.core[i];
  }
  // A release outranks its own prereleases.
  if (!x.pre.length || !y.pre.length) return y.pre.length - x.pre.length;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    if (x.pre[i] === undefined) return -1;
    if (y.pre[i] === undefined) return 1;
    if (x.pre[i] === y.pre[i]) continue;
    const xn = /^\d+$/.test(x.pre[i]);
    const yn = /^\d+$/.test(y.pre[i]);
    if (xn && yn) return Number(x.pre[i]) - Number(y.pre[i]);
    if (xn !== yn) return xn ? -1 : 1;
    return x.pre[i] < y.pre[i] ? -1 : 1;
  }
  return 0;
}

function highest(versions) {
  return versions.reduce(
    (max, v) => (max && compareVersions(max, v) >= 0 ? max : v),
    null
  );
}

export function pendingVersion(status) {
  const bumped = (status?.releases ?? []).filter(
    (r) => r.name.startsWith(SCOPE) && r.type !== 'none'
  );
  return highest(bumped.map((r) => r.newVersion));
}

export function workspaceVersion(root = process.cwd()) {
  const dir = join(root, 'packages');
  const versions = readdirSync(dir)
    .map((name) => join(dir, name, 'package.json'))
    .filter(existsSync)
    .map((file) => JSON.parse(readFileSync(file, 'utf8')))
    .filter((pkg) => pkg.name?.startsWith(SCOPE) && !pkg.private)
    .map((pkg) => pkg.version);
  return highest(versions);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const statusFile = process.argv[2];
  const status =
    statusFile && existsSync(statusFile)
      ? JSON.parse(readFileSync(statusFile, 'utf8'))
      : null;
  const version = pendingVersion(status) ?? workspaceVersion();
  if (!version) throw new Error('No @coherent.js/* version found');
  process.stdout.write(
    `version=${version}\nprerelease=${version.includes('-')}\n`
  );
}
