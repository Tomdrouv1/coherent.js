/**
 * memo(): per-function result cache behind @coherent.js/core's memo().
 */

/**
 * Enhanced memoization with multiple caching strategies
 */
const functionIds = new WeakMap();
let nextFunctionId = 0;

function functionId(fn) {
  let id = functionIds.get(fn);
  if (id === undefined) {
    id = ++nextFunctionId;
    functionIds.set(fn, id);
  }
  return id;
}

/**
 * Default memo key: JSON with functions identified by reference.
 * Plain JSON.stringify drops functions, so calls differing only in a
 * callback prop (onSelect) shared a key and got the first call's result.
 */
function serializeMemoKey(value) {
  return JSON.stringify(value, (_key, v) =>
    typeof v === 'function' ? `\u0000fn:${functionId(v)}` : v
  );
}

export function memo(fn, options = {}) {
  const {
    // Caching strategy
    strategy = 'lru', // 'lru', 'ttl', 'weak', 'simple'
    maxSize = 100, // Maximum cache entries ('lru' and 'ttl')
    ttl = null, // Time to live in milliseconds

    // Key generation
    keyFn = null, // Custom key function
    keySerializer = serializeMemoKey,

    // Lifecycle hooks
    onHit = null, // Called on cache hit
    onMiss = null, // Called on cache miss
    onEvict = null, // Called when item evicted

    // Performance
    stats = false, // Track hit/miss statistics

    // Development
    debug = false, // Debug logging
  } = options;

  const statsData = { hits: 0, misses: 0, evictions: 0 };
  const expiresIn = strategy === 'ttl' && ttl === null ? 5000 : ttl;

  // Every memoized function owns its cache. Entries are {value, expires}
  // so falsy results are cached too and expiry is checked on read (no
  // timers keeping the process alive).
  const store =
    strategy === 'simple'
      ? new Map()
      : new LRUCache(maxSize, {
          onEvict: (key, entry) => {
            statsData.evictions++;
            if (onEvict) onEvict(key, entry.value);
          },
        });
  // 'weak' keys on the identity of the first argument, so entries go away
  // with it. Primitive first arguments aren't cached.
  const weakStore = strategy === 'weak' ? new WeakMap() : null;

  const generateKey =
    keyFn ||
    ((...args) => {
      if (args.length === 0) return '__empty__';
      if (args.length === 1) return keySerializer(args[0]);
      return keySerializer(args);
    });

  const isFresh = (entry) =>
    entry.expires === null || Date.now() < entry.expires;

  const lookup = (args) => {
    if (weakStore) {
      const [first] = args;
      const cacheable =
        first !== null &&
        (typeof first === 'object' || typeof first === 'function');
      return { cacheable, key: first, entries: weakStore };
    }
    try {
      return { cacheable: true, key: generateKey(...args), entries: store };
    } catch {
      // Circular or BigInt arguments can't be serialized: don't cache.
      return { cacheable: false };
    }
  };

  const memoizedFn = (...args) => {
    const { cacheable, key, entries } = lookup(args);
    if (!cacheable) return fn(...args);

    const cached = entries.get(key);
    if (cached !== undefined) {
      if (isFresh(cached)) {
        if (debug) console.log(`Memo cache hit for key: ${String(key)}`);
        if (onHit) onHit(key, cached.value, args);
        statsData.hits++;
        return cached.value;
      }
      entries.delete(key);
    }

    if (debug) console.log(`Memo cache miss for key: ${String(key)}`);
    if (onMiss) onMiss(key, args);
    statsData.misses++;

    const value = fn(...args);
    entries.set(key, {
      value,
      expires: expiresIn ? Date.now() + expiresIn : null,
    });
    return value;
  };

  // Attach utility methods
  memoizedFn.cache =
    weakStore || (store instanceof LRUCache ? store.cache : store);
  memoizedFn.clear = () => {
    if (!weakStore) store.clear();
  };
  memoizedFn.delete = (key) => (weakStore || store).delete(key);
  memoizedFn.has = (key) => {
    const entry = (weakStore || store).get(key);
    return entry !== undefined && isFresh(entry);
  };
  memoizedFn.size = () => (weakStore ? undefined : store.size);

  if (stats) {
    memoizedFn.stats = () => ({ ...statsData });
    memoizedFn.resetStats = () => {
      statsData.hits = 0;
      statsData.misses = 0;
      statsData.evictions = 0;
    };
  }

  // Force recomputation for specific args
  memoizedFn.refresh = (...args) => {
    const { cacheable, key, entries } = lookup(args);
    if (cacheable) entries.delete(key);
    return memoizedFn(...args);
  };

  return memoizedFn;
}

/**
 * Component-specific memoization
 */

/**
 * LRU cache keyed by the memo key; evicts the least recently read entry.
 */
class LRUCache {
  constructor(maxSize = 100, options = {}) {
    this.maxSize = maxSize;
    this.cache = new Map();
    this.onEvict = options.onEvict;
  }

  get(key) {
    if (this.cache.has(key)) {
      // Move to end (most recently used)
      const value = this.cache.get(key);
      this.cache.delete(key);
      this.cache.set(key, value);
      return value;
    }
    return undefined;
  }

  set(key, value) {
    if (this.cache.has(key)) {
      // Update existing
      this.cache.delete(key);
    } else if (this.cache.size >= this.maxSize) {
      // Evict least recently used (first entry)
      const firstKey = this.cache.keys().next().value;
      const evicted = this.cache.get(firstKey);
      this.cache.delete(firstKey);

      if (this.onEvict) {
        this.onEvict(firstKey, evicted);
      }
    }

    this.cache.set(key, value);
  }

  has(key) {
    return this.cache.has(key);
  }

  delete(key) {
    return this.cache.delete(key);
  }

  clear() {
    this.cache.clear();
  }

  get size() {
    return this.cache.size;
  }
}
