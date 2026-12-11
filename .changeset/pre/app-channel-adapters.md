---
'@coherent.js/app': minor
---

`channel({ adapter })` carries messages between instances. `@coherent.js/app/redis` (`redisAdapter`, Redis pub/sub with the `redis` client) and `@coherent.js/app/postgres` (`postgresAdapter`, LISTEN/NOTIFY with a `pg` pool) ship without dependencies; `memoryAdapter()` stays the default, and any `{ publish, subscribe }` object works. The channel subscribes upstream only while it has local subscribers. `publish()` now returns a promise that never rejects (failures go to `channel({ onError })`), and `subscribe()` carries `ready`, which resolves once the adapter subscription is up.
