---
'@coherent.js/core': patch
---

Untrusted renders now also refuse forms: the `form` tag and the `form`, `formaction`, `formmethod`, `formenctype`, `formtarget` and `formnovalidate` attributes. A form in a tree built from data posts from the page's own origin, so an Origin-based CSRF check (such as `@coherent.js/app`'s) let it run the app's actions with the visitor's session; a control with `form="..."` could add fields to a form already on the page. Form controls that belong to no form still render.
