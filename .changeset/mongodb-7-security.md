---
'@coherent.js/database': minor
'@coherent.js/cli': patch
---

Require the MongoDB driver 7.8.0 or later. Every driver from 3.3.3 to below 7.8.0 is affected by GHSA-qmhq-mh7j-xr7c (critical: a forged DNS SRV answer can redirect `mongodb+srv://` traffic, credentials included, outside the expected domain), and 6.11 to below 6.22 also by GHSA-77w5-j825-v4qm (high: a timeout can hand one user another user's replies). No 6.x release fixes the first one, so the optional `mongodb` peer range moves from `>=5.0.0 <7.0.0` to `>=7.8.0 <8.0.0`, and `coherent create` scaffolds MongoDB projects with `mongodb@^7.8.0`. The adapter uses none of the APIs removed in driver 7; driver 7 needs Node 20.19+, below this package's Node 22.12 floor.
