# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Coherent.js is a high-performance server-side rendering framework built around pure JavaScript objects.
The project is structured as a pnpm monorepo with multiple packages providing different framework
integrations and utilities.

## Development Commands

### Building
- `pnpm build` - Build all packages
- `pnpm build:packages` - Build all packages with streaming output
- `pnpm build:types` - Build TypeScript definitions

### Testing
- `pnpm test` - Run all tests using Vitest
- `pnpm test:watch` - Run tests in watch mode
- `pnpm test:coverage` - Run tests with coverage report
- `pnpm test:packages` - Run tests in all packages
- `pnpm test:ui` - Run tests with Vitest UI

### Linting and Formatting
- `pnpm lint` - Run ESLint with max 0 warnings
- `pnpm lint:fix` - Run ESLint with auto-fix
- `pnpm format` - Format code with Prettier
- `pnpm format:check` - Check code formatting
- `pnpm typecheck` - TypeScript type checking
- `pnpm typecheck:packages` - Type check all packages

### Development
- `pnpm dev` - Build and start website development server
- `pnpm website:dev` - Start website development server only

### Examples
- `pnpm example:basic` - Run basic usage example
- `pnpm example:components` - Run component composition example
- `pnpm example:streaming` - Run streaming renderer demo
- `pnpm example:hydration` - Run client-side hydration demo
- `pnpm example:state` - Run state management demo
- `pnpm example:express` - Start the Express integration example
- `pnpm examples:check` - Run every example (CI does; needs `pnpm build` first)
- `pnpm perf:render` - Rendering benchmark against a template-string baseline

## Architecture

### Monorepo Structure
The project uses pnpm workspaces with packages in `/packages/`. Since 3.0 only `core`, `app` and `client` are published; the other packages are `private: true` (no 3.x release, their 2.2.0 stays on npm) and stay in the repo until they are removed or moved.

- **`@coherent.js/core`** - Renders plain-object trees to HTML (`render`, `renderToStream`, partials, `memo`, `Island`); its 3.0 API is pinned in `packages/core/test/public-api.test.js`
- **`@coherent.js/api`** - API framework with validation, routing, and OpenAPI generation  
- **`@coherent.js/app`** - The 3.0 application layer: `createApp({ routes })` with routes as objects `{ path, load, view, input, action }`, Web-standard `app.fetch`, sessions/auth, Origin CSRF check, JSON Schema input, `app.manifest()` + `validateManifest()`, `ctx.defer()` streaming and `events` (SSE) routes, `channel()` with Redis/Postgres adapters (`/redis`, `/postgres`); `/node` has `serve` and `toNodeHandler`; `/mcp` + `coherent-mcp` bin is an MCP server for AI agents; `/testing` has `createAppClient`. Demo in `packages/app/demo/`
- **`@coherent.js/client`** - Client-side hydration and progressive enhancement utilities
- **`@coherent.js/state`** - Reactive state containers, observables, persistence, validation, and the SSR context API (`provideContext` / `useContext` / `createContextProvider`)
- **`@coherent.js/integrations`** - Framework integration adapters bundled as subpath exports (`/express`, `/fastify`, `/koa`, `/nextjs`, `/astro`, `/remix`, `/sveltekit`)
- **`@coherent.js/tooling`** - Dev-time tooling: testing utilities (Vitest matchers, render harness) via `@coherent.js/tooling/testing`, and Language Server Protocol server (`coherent-language-server` binary)
- **`@coherent.js/devtools`** - Developer tools (inspector, profiler, logger) and performance utilities (cache, code-splitting, lazy-loading via `/performance` subpath)
- **`@coherent.js/cli`** - CLI tools for development and scaffolding
- **`@coherent.js/i18n`** - Internationalization support
- **`@coherent.js/forms`** - Form utilities and validation
- **`@coherent.js/seo`** - SEO optimization tools
- **`coherent-language-support`** - VS Code extension (bundles tooling LSP)

### Core Concepts

1. **Pure Object Components**: Components are defined as pure JavaScript objects representing HTML structures
2. **Server-Side Rendering**: Primary focus is on fast server-side rendering with optional client-side hydration
3. **Framework Agnostic**: Can integrate with Express, Fastify, Koa, Next.js, and other frameworks
4. **Performance-First**: Built-in performance monitoring, memoization, and streaming support

### Key Files and Directories

- `/packages/core/src/` - Core rendering engine and component system
- `/packages/core/schema/coherent-node.schema.json` - JSON Schema of the tree; the node types in `packages/core/types/node.generated.d.ts` are generated from it (`pnpm types:generate`, checked in CI by `pnpm types:check`). JavaScript-only additions go in `packages/core/types/runtime.d.ts`
- `/examples/` - Comprehensive examples demonstrating framework features
- `/scripts/` - Development and build scripts
- `/website/` - Documentation website
- `vitest.config.js` - Root Vitest configuration for testing
- `eslint.config.js` - ESLint configuration with specific rules for different file types

### Object Structure Pattern

Components use this object structure:
```javascript
{
  tagName: {
    attribute: 'value',
    className: 'css-class', 
    text: 'Escaped text content',
    html: '<raw>HTML content</raw>',
    children: [/* Array of child elements */]
  }
}
```

### Integration Patterns

Each framework integration adapter (subpaths under `/packages/integrations/src/<framework>/`) provides:
- Setup functions to configure the framework
- Handler utilities to render Coherent.js components
- Middleware for automatic component rendering

### Testing Strategy

- Uses Vitest for all testing with coverage reporting
- Tests are located in `packages/*/test/` directories  
- Global test configuration allows 10s timeout for complex rendering tests
- Coverage excludes config files, build outputs, and test files themselves
- Tests run with process isolation (`pool: 'forks'`, `isolate: true`)

### Performance Focus

The framework includes built-in performance monitoring and optimization:
- Memoization utilities for expensive components
- Streaming rendering for large documents  
- Bundle size optimization and tree-shaking support
- Performance benchmarking examples in `/examples/performance-test.js`

## Development Guidelines

### Dependency Check at Session Start
At the start of every new session, before other work, check the dependencies so they can be kept up to date:

1. Run `pnpm audit --audit-level high` (the same gate as the Security Checks workflow) and `pnpm outdated -r`.
2. Check the open Dependabot PRs (`gh api repos/Tomdrouv1/coherent.js/pulls`) so you don't duplicate one: Dependabot already opens weekly minor/patch PRs, but ignores majors and `@types/vscode`.
3. Report the findings to the user in a few lines: advisories first (package, severity, fixed version), then outdated packages split into patch/minor and major.
4. Propose the updates; don't apply them silently or mix them into the task at hand:
   - Security fixes first, in their own `fix(deps): …` PR. A red audit on `main` fails every PR's checks.
   - Patch/minor bumps grouped in one `chore(deps): …` PR, unless Dependabot already covers them.
   - Each major bump in its own PR, after reading its changelog and running `pnpm build`, `pnpm test` and `pnpm lint`.
   - Don't run `pnpm security:update` (`pnpm update --latest`) blindly: it bumps every major at once.

Keep these in place, they exist for audit reasons:
- The `overrides` in `pnpm-workspace.yaml`. Drop one only once nothing in the lockfile reaches the package it pins, or upstream ships the fix in the range its dependents ask for.
- There is no database layer (`@coherent.js/database` was removed in 3.0, see `docs/data/bring-your-own-database.md`); don't add database drivers or native build dependencies back to the workspace.
- `@types/vscode` is bumped by hand together with `engines.vscode` in `packages/vscode-extension`.

### Code Style
- Use ESM imports/exports exclusively
- Target Node.js 22.12+ features (the `engines` floor)
- Prefer `const` over `let`
- Use strict equality (`===` and `!==`)
- Avoid `eval()` and `new Function()`

### Testing Practices
- Place tests in `packages/*/test/` directories
- Run focused tests from the repo root, which aliases `@coherent.js/*` to package sources:
  ```bash
  pnpm vitest run packages/core/test/example-render.test.js
  ```
- For browser-like tests, create shims:
  ```js
  global.window = { __coherentEventRegistry: {}, addEventListener: vi.fn() };
  global.document = { querySelector: vi.fn(), querySelectorAll: vi.fn(() => []) };
  ```

### Package Development
- Each package uses the shared build system in `scripts/shared-build.mjs`
- `exports` point at `dist/` only; there is no `development` condition (tests reach `src/` through the Vitest alias in `vitest.shared.js`)
- Respect the ESM-only policy in `src/` files
- Add TypeScript definitions where applicable

### Contributing
- Follow the guidelines in `CONTRIBUTING.md`
- Ensure all tests pass before submitting PRs
- Run `pnpm lint` and `pnpm format` on changes
- Update documentation when changing APIs

### Commits
- Do **not** add `Co-Authored-By` trailers or any AI/assistant attribution to commit messages or PR descriptions.
- Use Conventional Commits (`type(scope): subject`) — enforced by commitlint via the `commit-msg` hook.
