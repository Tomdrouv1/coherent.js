/**
 * The demo's components: plain functions returning plain objects. The same
 * functions render the full page and the partials.
 */

export const Layout = ({ user, title, children, base = '' }) => ({
  html: {
    lang: 'en',
    children: [
      {
        head: {
          children: [
            { meta: { charset: 'utf-8' } },
            { title: { text: title ?? 'Coherent todos' } },
            { style: { text: CSS } },
            {
              script: {
                type: 'module',
                html: `import { enablePartials } from '${base}/coherent-partial.js'; enablePartials();`,
              },
            },
          ],
        },
      },
      {
        body: {
          children: [
            {
              header: {
                children: [
                  { strong: { text: 'Coherent todos' } },
                  user
                    ? {
                        form: {
                          method: 'post',
                          action: `${base}/logout`,
                          'data-coherent-partial': true,
                          children: [
                            { span: { text: user.email } },
                            { button: { text: 'Log out' } },
                          ],
                        },
                      }
                    : {
                        nav: {
                          children: [
                            link(`${base}/login`, 'Log in'),
                            link(`${base}/register`, 'Sign up'),
                          ],
                        },
                      },
                ],
              },
            },
            { main: { children } },
          ],
        },
      },
    ],
  },
});

const link = (href, text) => ({ a: { href, text } });

/** A form field with its error, from ctx.form. */
export const Field = ({ form, name, label, type = 'text', ...attrs }) => ({
  label: {
    children: [
      { span: { text: label } },
      {
        input: {
          name,
          type,
          value: type === 'password' ? undefined : (form.values[name] ?? ''),
          'aria-invalid': form.errors[name] ? 'true' : undefined,
          ...attrs,
        },
      },
      form.errors[name] && {
        small: { className: 'error', text: form.errors[name] },
      },
    ].filter(Boolean),
  },
});

export const FormError = ({ form }) =>
  form.errors._form
    ? { p: { className: 'error', role: 'alert', text: form.errors._form } }
    : null;

export const CredentialsPage = ({ form, title, action, submit, next }) => ({
  section: {
    children: [
      { h1: { text: title } },
      {
        form: {
          method: 'post',
          action: next ? `${action}?next=${encodeURIComponent(next)}` : action,
          'data-coherent-partial': true,
          children: [
            FormError({ form }),
            Field({
              form,
              name: 'email',
              label: 'Email',
              type: 'email',
              required: true,
            }),
            Field({
              form,
              name: 'password',
              label: 'Password',
              type: 'password',
              required: true,
            }),
            { button: { text: submit } },
          ].filter(Boolean),
        },
      },
    ],
  },
});

export const TodoItem = (todo, base = '') => ({
  li: {
    id: `todo-${todo.id}`,
    className: todo.done ? 'done' : undefined,
    children: [
      {
        button: {
          'data-coherent-post': `${base}/todos/${todo.id}/toggle`,
          'aria-label': todo.done ? 'Mark as not done' : 'Mark as done',
          text: todo.done ? '☑' : '☐',
        },
      },
      { span: { text: todo.title } },
      {
        form: {
          method: 'post',
          action: `${base}/todos/${todo.id}/delete`,
          'data-coherent-partial': true,
          children: [
            { button: { 'aria-label': `Delete ${todo.title}`, text: '✕' } },
          ],
        },
      },
    ],
  },
});

export const TodoCount = (todos) => {
  const left = todos.filter((t) => !t.done).length;
  return { p: { id: 'todo-count', text: `${left} left of ${todos.length}` } };
};

export const TodosPage = ({ data, form, base = '' }) => ({
  section: {
    'data-coherent-events': `${base}/todos`,
    children: [
      { h1: { text: 'My todos' } },
      {
        form: {
          id: 'new-todo',
          method: 'post',
          action: `${base}/todos`,
          'data-coherent-partial': true,
          'data-coherent-reset': true,
          children: [
            Field({
              form,
              name: 'title',
              label: 'New todo',
              autocomplete: 'off',
            }),
            { button: { text: 'Add' } },
          ],
        },
      },
      {
        ul: {
          id: 'todos',
          children: data.todos.map((todo) => TodoItem(todo, base)),
        },
      },
      TodoCount(data.todos),
    ],
  },
});

export const ErrorPage = ({ error, base = '' }) => ({
  section: {
    children: [
      { h1: { text: `Error ${error.status}` } },
      { p: { text: error.message } },
      link(`${base}/`, 'Back home'),
    ],
  },
});

const CSS = `
body{font:16px/1.5 system-ui,sans-serif;max-width:36rem;margin:2rem auto;padding:0 1rem}
header{display:flex;justify-content:space-between;align-items:center;gap:1rem}
header form,nav{display:flex;gap:.75rem;align-items:center}
label{display:block;margin:.5rem 0}label span{display:block;font-size:.9rem}
input{font:inherit;padding:.3rem .5rem}
ul{list-style:none;padding:0}li{display:flex;gap:.5rem;align-items:center}
li form{margin-left:auto}li.done span{text-decoration:line-through;opacity:.6}
button{font:inherit;cursor:pointer}.error{color:#b00020;display:block}
[aria-busy=true]{opacity:.6}
`;
