#!/usr/bin/env node
/**
 * Runs as `prepublishOnly` in every published package and refuses a publish
 * that would ship a broken version:
 *
 * - `npm publish` copies package.json as is, so `workspace:^` ranges reach
 *   the registry and the package can't be installed. `pnpm publish` rewrites
 *   them to real versions.
 * - Version 0.0.0 means `changeset version` didn't run (or failed: the
 *   changesets 2.x CLI stops on `.changeset/pre/`, which only 3.x reads).
 *
 * @coherent.js/ai@0.0.0 went out with both problems on 2026-12-16.
 */
import { readFileSync } from 'node:fs';

const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
const agent = process.env.npm_config_user_agent ?? '';
const problems = [];

if (!agent.startsWith('pnpm/')) {
  problems.push(
    `Publish with \`pnpm publish\`, not ${agent.split(' ')[0] || 'this client'}: ` +
      'only pnpm turns `workspace:` ranges into versions npm can install.'
  );
}
if (manifest.version === '0.0.0') {
  problems.push(
    'Version is 0.0.0: run `pnpm changeset version` (the repo pins changesets 3; a global 2.x fails on .changeset/pre/).'
  );
}

if (problems.length > 0) {
  console.error(
    `Refusing to publish ${manifest.name}@${manifest.version}:\n- ${problems.join('\n- ')}`
  );
  process.exit(1);
}
