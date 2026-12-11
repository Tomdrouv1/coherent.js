/**
 * The demo's database adapter: the app only ever calls these functions, so
 * swapping this file for SQLite, Postgres or an HTTP API changes nothing
 * else. Coherent does not define this interface; the app does.
 */

import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb);

export function createMemoryDb() {
  const users = new Map();
  const todos = new Map();
  let nextUser = 1;
  let nextTodo = 1;

  return {
    users: {
      async findById(id) {
        const user = users.get(id);
        return user && { id: user.id, email: user.email };
      },
      async create({ email, password }) {
        const lower = email.toLowerCase();
        if ([...users.values()].some((u) => u.email === lower)) return null;
        const salt = randomBytes(16);
        const hash = await scrypt(password, salt, 32);
        const user = { id: nextUser++, email: lower, salt, hash };
        users.set(user.id, user);
        return { id: user.id, email: user.email };
      },
      /** The user, if the password matches; null otherwise. */
      async verify({ email, password }) {
        const user = [...users.values()].find(
          (u) => u.email === email.toLowerCase()
        );
        // Hash even for an unknown email, so timing does not reveal accounts.
        const hash = await scrypt(password, user?.salt ?? randomBytes(16), 32);
        if (!user || !timingSafeEqual(hash, user.hash)) return null;
        return { id: user.id, email: user.email };
      },
    },
    todos: {
      async list(userId) {
        return [...todos.values()].filter((t) => t.userId === userId);
      },
      /** A todo of this user, or undefined: never another user's. */
      async get(userId, id) {
        const todo = todos.get(id);
        return todo?.userId === userId ? todo : undefined;
      },
      async create(userId, title) {
        const todo = { id: nextTodo++, userId, title, done: false };
        todos.set(todo.id, todo);
        return todo;
      },
      async update(todo, changes) {
        Object.assign(todo, changes);
        return todo;
      },
      async remove(todo) {
        todos.delete(todo.id);
      },
    },
  };
}
