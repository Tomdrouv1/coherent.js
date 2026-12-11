# Coherent.js Documentation

Coherent.js builds server-rendered web apps from plain JavaScript objects and functions. It publishes three packages: `@coherent.js/core` (rendering), `@coherent.js/app` (routes, forms, sessions, streaming) and `@coherent.js/client` (browser updates and hydration).

## Getting started
- [Quick Start](getting-started/quick-start.md): render a tree, then build a small app
- [Installation](getting-started/installation.md): requirements, packages, TypeScript

## Apps
- [App guide](app/guide.md): routes, forms, sessions, `ctx.defer()`, live updates, testing, deployment
- [`@coherent.js/app` reference](../packages/app/README.md): every option and export

## Components
- [Basic components](components/basics.md): building with plain objects
- [Styling](components/styling.md): classes, inline styles and scoped CSS

## Client side
- [Partial updates](client/partial-updates.md): server-rendered updates without shipping components
- [Hydration](client/hydration.md): interactive islands with client-side state
- [Router](client/router.md): client-side routing

## Server side
- [SSR guide](server/ssr.md): rendering and streaming pages
- [Bring your own database](data/bring-your-own-database.md): data access with node:sqlite, Drizzle, Kysely or your driver

## Reference
- [API reference](api/reference.md): core exports and client hydration
- [Error handling](advanced/errors.md)

## Deployment
- [Guide](deployment/index.md): Docker, Kubernetes, serverless
- [Performance](deployment/performance.md)
- [Security](deployment/security.md)

## Editor support
- [VS Code extension](packages/vscode-extension.md)

## Examples
- [Performance patterns](examples/performance.md)
- The [`examples/`](../examples/) folder, and `packages/app/demo/` for a complete app

## Migration
- [Upgrading to 3.0](migration/upgrading-to-3.0.md): from Coherent.js 2.x
- [Upgrading from 1.1](migration/upgrading-from-1.1.md): behaviour changes in 2.x
- [From other frameworks](migration/guide.md): React, Vue and template engines

## Getting help

Open an issue on [GitHub](https://github.com/Tomdrouv1/coherent.js/issues).

## License

Coherent.js is MIT licensed.
