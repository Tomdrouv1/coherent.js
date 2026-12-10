import { createApp } from '@coherent.js/app';

export default createApp({
  routes: [{ path: '/', meta: { title: 'Home' }, view: () => 'home' }],
});
