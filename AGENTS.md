# AGENTS.md

Guidance for any AI code assistant (ChatGPT, Claude, Copilot, Code Llama, etc.) working in this repository. Keep edits minimal, deterministic, and consistent with the project's tooling and conventions.

## Project Overview

Coherent.js is a high-performance server-side rendering framework centered on pure JavaScript objects. The repo is a pnpm monorepo with multiple packages under `packages/*` and strict ESM across the codebase.

Key properties:
- Node.js: >= 22.12 (enforced via engines)
- Package manager: pnpm (workspace/monorepo)
- Module system: ESM (no CommonJS unless in `dist/*` artifacts)
- Tests: Vitest 5 with process isolation (`pool: 'forks'`, `isolate: true`)

Useful root files:
- `vitest.config.js` – Root testing config and coverage settings
- `eslint.config.js` – Lint rules and globals
- `package.json` – Scripts used throughout the repo

Published packages (3.0): these three, plus `@coherent.js/ai` below; every other package under `packages/` is `private: true` (its 2.2.0 stays on npm) and stays in the repo until it is removed or moved.
- `@coherent.js/core` – Renders plain-object trees to HTML (`render`, `renderToStream`, partials, `memo`, `Island`, `untrusted`). Its API is pinned in `packages/core/test/public-api.test.js`; `@coherent.js/core/validate` (JSON Schema `validate`, `validateTree`) and `@coherent.js/core/schema.json` are separate entry points.
- `@coherent.js/app` – The application layer: `createApp({ routes })`, routes as `{ path, load, view, input, action, events }`, Web-standard `app.fetch`, sessions, Origin CSRF check, `/node`, `/testing`, `/mcp` (MCP server for coding agents).
- `@coherent.js/client` – Partial page updates and hydration in the browser.
- Experimental, versioned on its own (0.x, outside the `fixed` group): `@coherent.js/ai` (a model answers with UI from a component catalog, rendered with core's untrusted rules; grown in `examples/ai-agent`).

## Writing code that uses Coherent.js

Code in docs, examples and READMEs is what agents copy, so it must be 3.0 code:
- An element is `{ tag: { ...attributes, text, children } }`, one tag per object; siblings go in arrays, children under `children` (an array as an element's value throws).
- Components are plain functions. Don't use the 2.x APIs removed in 3.0 (`withState`, `createComponent`, `h`, the event bus, `@coherent.js/integrations`...): `docs/migration/upgrading-to-3.0.md` lists their replacements.
- A tree that is data (a model's answer, parsed JSON) is checked with `validateTree()` and rendered with `untrusted(tree)` or `render(tree, { untrusted: true })`, never through `html:`.
- `website/llms.js` builds `/llms.txt` and `/llms-full.txt` on coherentjs.dev from `docs/`: a new doc must be added to its `LLMS_SECTIONS` (the website build and `test/website-llms.test.js` fail otherwise), and its primer must stay true when an API changes.

## Environment & Tooling Requirements

- Use Node 22.12+ only (the `engines` floor of every package).
- Use pnpm for all installs and scripts; do not use npm/yarn.
- ESM only: prefer `import`/`export`; avoid `require()` outside of `dist/*` or scripts that explicitly support CJS.
- Package `exports` point only at the built `./dist/*` (there is no `development` condition: `src/` is not published). Tests run against sources without a build because Vitest aliases `@coherent.js/*` to `packages/<pkg>/src` (`coherentSources()` in `vitest.shared.js`).

Install at the repo root:
```bash
pnpm install
```

## Commands Cheat Sheet

Build:
```bash
pnpm build            # build all packages
pnpm build:packages   # build all packages (stream output)
pnpm build:types      # build TS types (where applicable)
```

Website/dev:
```bash
pnpm website:dev      # dev website (build + serve in dev flow)
pnpm website:start    # production build + serve
```

Lint/format/typecheck:
```bash
pnpm lint             # strict ESLint rules
pnpm lint:fix         # apply fixes
pnpm format           # Prettier write
pnpm typecheck        # TypeScript noEmit checks
```

Examples (a subset):
```bash
pnpm example:basic
pnpm example:components
pnpm example:streaming
pnpm example:hydration
pnpm examples:check   # run them all (after pnpm build)
```

## Testing Workflow (Vitest 5)

Global configuration lives in `vitest.config.js`:
- Environment: `node`
- Isolation: `pool: 'forks'`, `isolate: true`
- Clear and restore mocks between tests
- Coverage: V8 provider with `text`, `json`, `html`, `lcov` outputs
- Discovery includes:
  - `packages/*/test/**/*.{test,spec}.{js,ts}`
  - `packages/*/src/**/*.{test,spec}.{js,ts}`

Common commands:
```bash
pnpm test             # run full suite at root
pnpm test:watch       # watch mode
pnpm test:coverage    # run with coverage
```

Focused runs:
```bash
# Run one test file from the repo root. The root config aliases
# @coherent.js/* to package sources, so no build is needed.
pnpm vitest run packages/core/test/example-render.test.js
```

Notes:
- A path argument limits the run to the matching files.
- For browser-like tests, create shims (see `packages/client/test/vdom-diffing.test.js`). Example pattern:
  ```js
  global.window = { __coherentEventRegistry: {}, addEventListener: vi.fn() };
  global.document = { querySelector: vi.fn(), querySelectorAll: vi.fn(() => []) };
  ```
- Keep tests hermetic; do not rely on cross-suite globals.

Coverage output:
- Written to `coverage/` at root (`coverage/lcov-report/index.html` for HTML)

## Editing Guidelines for AI Agents

- Keep changes minimal and surgical. Avoid broad refactors unless explicitly requested.
- Match existing code style: ESM imports, prefer `const`, `eqeqeq`, no `eval` or implied eval, no `new Function`.
- Do not edit `dist/` artifact files or generated coverage/output directories.
- Don't reintroduce a `development` (or `source`) export condition pointing at `src/`: it broke Vite/Vitest consumers because `src/` is not in the npm tarballs. Tests reach sources through the Vitest alias instead.
- When adding tests, prefer placing them under `packages/<pkg>/test/` unless there's a compelling reason to colocate.
- Reset mocks/state between tests; avoid `global.*` leaks.
- If touching client-side utilities, add browser shims in tests as needed; default environment is Node.
- For performance-sensitive areas (streaming SSR, memoization), prefer stateless helpers; if stateful, ensure compatibility with streaming and memoization.
- Run the affected test files from the repo root to validate changes locally.

Safety/operational constraints:
- Use pnpm only; avoid yarn/npm.
- Avoid destructive shell operations (e.g., `rm -rf` outside allowed paths). Never delete `packages/` or critical configs.
- Do not run long-lived or networked services unless explicitly required.

## @coherent.js/core Specifics

- Conditional exports (ESM-only since 1.0.0-rc.6 — no `development` condition,
  it pointed at unshipped `src/` and broke Vite/Vitest consumers; no CJS
  bundles, node >=22.12 serves `require()` via native require(esm)):
  ```json
  {
    "exports": {
      ".": {
        "types": "./types/index.d.ts",
        "default": "./dist/index.js"
      },
      "./validate": {
        "types": "./types/validate.d.ts",
        "default": "./dist/validate.js"
      },
      "./schema.json": "./schema/coherent-node.schema.json"
    }
  }
  ```
- Some dev flows (e.g., website dev server) import `src` via file URLs. If changes rely on bundling behavior, validate both `src` (dev) and `dist` (built).
- CSS scoping and SSR streaming are core concerns; preserve behavior and avoid global side effects.

## Quick Tasks Examples

Add a new core test:
```bash
# Create: packages/core/test/example-render.test.js
# Content:
import { describe, it, expect } from 'vitest';
import { render } from '../src/index.js';

describe('render smoke', () => {
  it('renders a simple element', () => {
    expect(render({ div: { text: 'Hello World' } })).toBe('<div>Hello World</div>');
  });
});

# Run it from the repo root:
pnpm vitest run packages/core/test/example-render.test.js
```

Run all tests:
```bash
pnpm test
```

Format, lint, and typecheck:
```bash
pnpm format && pnpm lint && pnpm typecheck
```

Start website in dev:
```bash
pnpm website:dev
```

## Do / Don't Checklist

Do:
- Use Node 22.12+, pnpm, and ESM imports.
- Prefer focused runs (`pnpm vitest run <path>`) while iterating.
- Keep tests hermetic; use shims for browser APIs.
- Maintain consistent code style and follow `eslint.config.js` rules.

Don't:
- Don't introduce CommonJS in `src/`.
- Don't modify `dist/`, `coverage/`, or generated outputs.
- Don't rely on cross-suite globals or shared state.
- Don't switch package manager or Node version requirements.
- Don't bump versions by hand. Add a changeset (`pnpm changeset`): the public `@coherent.js/*` packages (core, app, client) share one version (`fixed` in `.changeset/config.json`), and publishing runs from a GitHub release. The root `package.json` is private and has no version; `packages/core/package.json` holds the current one.

## References

- `vitest.config.js` – Root test config and isolation settings
- `packages/core/vitest.config.js` – Package-level test config
- `packages/client/test/vdom-diffing.test.js` – Example of browser shims in tests
- `package.json` (root) – Authoritative scripts for build/test/dev flows
