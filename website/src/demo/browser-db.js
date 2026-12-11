/* global indexedDB, crypto, structuredClone */
/**
 * The todo demo's database adapter for the browser: the same functions as
 * packages/app/demo/db.js, with Web Crypto instead of node:crypto and the
 * data kept in IndexedDB, so it survives the service worker being stopped.
 * The app itself does not change: only this adapter does.
 */

const DB_NAME = 'coherent-demo';
const STORE = 'state';
const KEY = 'state';

function request(idbRequest) {
  return new Promise((resolve, reject) => {
    idbRequest.onsuccess = () => resolve(idbRequest.result);
    idbRequest.onerror = () => reject(idbRequest.error);
  });
}

async function openIdb() {
  const open = indexedDB.open(DB_NAME, 1);
  open.onupgradeneeded = () => open.result.createObjectStore(STORE);
  return request(open);
}

/**
 * Everything the demo keeps: users, todos, sessions, the cookie jar and the
 * session secret, in one IndexedDB record written after every change.
 */
export async function openState() {
  const idb = await openIdb();
  const tx = (mode) => idb.transaction(STORE, mode).objectStore(STORE);
  const state = (await request(tx('readonly').get(KEY))) ?? {
    users: new Map(),
    todos: new Map(),
    sessions: new Map(),
    cookies: new Map(),
    nextUser: 1,
    nextTodo: 1,
    secret: null,
  };
  if (!state.secret) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    state.secret = [...bytes]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let writing = Promise.resolve();
  const save = () => {
    writing = writing.then(() => request(tx('readwrite').put(state, KEY)));
    return writing;
  };
  await save();
  return { state, save };
}

const encoder = new TextEncoder();

async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 },
    key,
    256
  );
  return new Uint8Array(bits);
}

/** Compares every byte, so the time does not depend on where they differ. */
function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function createBrowserDb({ state, save }) {
  const { users, todos } = state;
  return {
    users: {
      async findById(id) {
        const user = users.get(id);
        return user && { id: user.id, email: user.email };
      },
      async create({ email, password }) {
        const lower = email.toLowerCase();
        if ([...users.values()].some((u) => u.email === lower)) return null;
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const hash = await hashPassword(password, salt);
        const user = { id: state.nextUser++, email: lower, salt, hash };
        users.set(user.id, user);
        await save();
        return { id: user.id, email: user.email };
      },
      async verify({ email, password }) {
        const user = [...users.values()].find(
          (u) => u.email === email.toLowerCase()
        );
        const salt = user?.salt ?? crypto.getRandomValues(new Uint8Array(16));
        const hash = await hashPassword(password, salt);
        if (!user || !sameBytes(hash, user.hash)) return null;
        return { id: user.id, email: user.email };
      },
    },
    todos: {
      async list(userId) {
        return [...todos.values()].filter((t) => t.userId === userId);
      },
      async get(userId, id) {
        const todo = todos.get(id);
        return todo?.userId === userId ? todo : undefined;
      },
      async create(userId, title) {
        const todo = { id: state.nextTodo++, userId, title, done: false };
        todos.set(todo.id, todo);
        await save();
        return todo;
      },
      async update(todo, changes) {
        Object.assign(todo, changes);
        await save();
        return todo;
      },
      async remove(todo) {
        todos.delete(todo.id);
        await save();
      },
    },
  };
}

/** A session store for session({ store }), kept in the same record. */
export function createSessionStore({ state, save }) {
  const { sessions } = state;
  return {
    async get(id) {
      const entry = sessions.get(id);
      if (!entry) return undefined;
      if (entry.expires < Date.now()) {
        sessions.delete(id);
        await save();
        return undefined;
      }
      return structuredClone(entry.data);
    },
    async set(id, data, maxAge) {
      sessions.set(id, {
        data: structuredClone(data),
        expires: Date.now() + maxAge * 1000,
      });
      await save();
    },
    async delete(id) {
      sessions.delete(id);
      await save();
    },
  };
}
