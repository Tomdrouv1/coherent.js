/**
 * Helpers the adapters share. They were exported by @coherent.js/core in
 * 2.x and left it in 3.0, so the adapters carry their own copies.
 */

export {
  renderWithTemplate,
  renderComponentFactory,
  isCoherentComponent,
} from './render-utils.js';
export { importPeerDependency } from './dependency-utils.js';
export { performanceMonitor } from './performance-monitor.js';
