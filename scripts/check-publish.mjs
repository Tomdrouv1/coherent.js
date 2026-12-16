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
 * - A file named by `exports`, `main` or `bin` is missing: the package was
 *   not built, and installs but can't be imported.
 *
 * @coherent.js/ai@0.0.0 went out with the first two problems on 2026-12-16,
 * and 0.1.0-rc.0 the same day without its dist/.
 */
import { existsSync, readFileSync } from 'node:fs';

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

const entryFiles = (value) => {
  if (typeof value === 'string') return [value];
  if (value === null || typeof value !== 'object') return [];
  return Object.values(value).flatMap(entryFiles);
};
const missing = [
  ...new Set(entryFiles([manifest.exports, manifest.main, manifest.bin])),
].filter((file) => !file.includes('*') && !existsSync(file));
if (missing.length > 0) {
  problems.push(
    `Missing ${missing.join(', ')}: build the package first (\`pnpm run build\`).`
  );
}

if (problems.length > 0) {
  console.error(
    `Refusing to publish ${manifest.name}@${manifest.version}:\n- ${problems.join('\n- ')}`
  );
  process.exit(1);
}
