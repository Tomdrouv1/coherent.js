# Quick Start

Coherent.js builds server-rendered web apps from plain JavaScript objects and functions. A page is an object, a route is an object, and there is no template language, JSX or build step.

It has three packages:

| Package | What it does |
| --- | --- |
| `@coherent.js/core` | Renders a tree of plain objects to HTML, as a string or a stream |
| `@coherent.js/app` | Routes, forms, validation, sessions, streaming and live updates, on Web-standard `fetch` |
| `@coherent.js/client` | Optional browser code: partial page updates and hydration |

## 1. Install

```bash
npm install @coherent.js/core @coherent.js/app
```

Coherent.js is ESM-only and needs Node.js 22.12 or later. Your `package.json` needs `"type": "module"`, or use `.mjs` files.

## 2. Render an object

```javascript
import { render } from '@coherent.js/core';

const html = render({
  div: {
    className: 'welcome',
    children: [
      { h1: { text: 'Welcome to Coherent.js' } },
      { p: { text: 'Built with plain JavaScript objects' } },
    ],
  },
});
// <div class="welcome"><h1>Welcome to Coherent.js</h1><p>Built with plain JavaScript objects</p></div>
```

- A **key** is a tag name. Its **value** holds the attributes, `text` (escaped) and `children`.
- A **component** is a function that returns an object. Call it, or put it in the tree and `render()` calls it.
- `false`, `null` and `undefined` render nothing, so `loggedIn && { a: { href: '/logout', text: 'Log out' } }` works.

```javascript
const Greeting = ({ name }) => ({ h2: { text: `Hello, ${name}!` } });

render({ main: { children: [Greeting({ name: 'Ada' }), { p: { text: 'Nice to see you.' } }] } });
```

## 3. Build an app

A guestbook: one page that lists messages and a form that adds one. Save it as `app.js`:

```javascript
import { createApp, redirect } from '@coherent.js/app';
import { serve } from '@coherent.js/app/node';

const messages = []; // your database goes here

const app = createApp({
  layout: ({ title, children }) => ({
    html: {
      lang: 'en',
      children: [
        { head: { children: [{ title: { text: title ?? 'Guestbook' } }] } },
        { body: { children } },
      ],
    },
  }),
  routes: [
    {
      path: '/',
      meta: { title: 'Guestbook' },
      load: () => ({ messages }),
      view: ({ data, form }) => ({
        main: {
          children: [
            { h1: { text: 'Guestbook' } },
            { ul: { children: data.messages.map((text, i) => ({ li: { key: i, text } })) } },
            {
              form: {
                method: 'post',
                children: [
                  { input: { name: 'message', value: form?.values?.message ?? '' } },
                  form?.errors?.message && { p: { className: 'error', text: form.errors.message } },
                  { button: { type: 'submit', text: 'Sign' } },
                ],
              },
            },
          ],
        },
      }),
      input: {
        type: 'object',
        required: ['message'],
        properties: { message: { type: 'string', trim: true, minLength: 1, maxLength: 280 } },
      },
      action: ({ input }) => {
        messages.push(input.message);
        return redirect('/');
      },
    },
  ],
});

serve(app, { port: 3000 });
```

Run `node app.js` and open http://localhost:3000.

What happens:

- **GET /** runs `load`, then renders `view` inside `layout`.
- **POST /** checks the request's `Origin` (cross-site posts get a 403), then validates the form against `input`. An empty message renders the view again with `ctx.form.errors` and status 422. A valid one runs `action`, which redirects back to the list.
- It all works without any JavaScript in the browser. To update the page without full reloads, add [`@coherent.js/client`](../client/partial-updates.md).

## 4. Test it

`app.fetch()` takes a `Request` and returns a `Response`, so a test needs no server:

```javascript
import { createAppClient } from '@coherent.js/app/testing';

const browser = createAppClient(app); // keeps cookies, sends Origin on posts
const { status } = await browser.post('/', { message: 'Hello' });
// status === 303
```

## Next steps

- [App guide](../app/guide.md): sessions and login, slow parts of a page with `ctx.defer()`, live updates, deployment.
- [Components](../components/basics.md): writing and composing trees.
- [Partial updates](../client/partial-updates.md): page updates without reloads.
- [Bring your own database](../data/bring-your-own-database.md): data access in plain functions.
- [Upgrading to 3.0](../migration/upgrading-to-3.0.md), if you used Coherent.js 2.x.
