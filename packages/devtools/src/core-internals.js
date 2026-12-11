/**
 * Helpers the devtools use. @coherent.js/core exported them in 2.x and
 * dropped them in 3.0, so devtools keeps its own copies.
 */

/**
 * core's performance monitor is internal since 3.0, so devtools has none to
 * read: the insights and the monitoring toggle skip it.
 */
export const performanceMonitor = null;

/**
 * Check if an object follows Coherent.js object syntax
 */
export function isCoherentObject(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return false;
  }

  const keys = Object.keys(obj);

  // Empty objects are not coherent objects
  if (keys.length === 0) {
    return false;
  }

  // Check if all keys look like HTML tags or 'text'
  return keys.every((key) => {
    // Allow 'text' as a special key
    if (key === 'text') return true;

    // Basic HTML tag validation
    return /^[a-zA-Z][a-zA-Z0-9-]*$/.test(key);
  });
}

/**
 * Check if a component has children
 */
export function hasChildren(component) {
  if (Array.isArray(component)) {
    return component.length > 0;
  }

  if (isCoherentObject(component)) {
    // First check if the component itself has a children property
    if (component.children !== undefined && component.children !== null) {
      return Array.isArray(component.children)
        ? component.children.length > 0
        : true;
    }

    // Then check if any of its properties have children
    const keys = Object.keys(component);
    return keys.some((key) => {
      const value = component[key];
      return value && typeof value === 'object' && value.children;
    });
  }

  return false;
}

/**
 * Normalize children to a consistent array format
 */
export function normalizeChildren(children) {
  if (children === null || children === undefined) {
    return [];
  }

  if (Array.isArray(children)) {
    // Fast path: most children arrays are already flat and dense.
    let clean = true;
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (child === null || child === undefined || Array.isArray(child)) {
        clean = false;
        break;
      }
    }
    if (clean) return children;
    return children
      .flat()
      .filter((child) => child !== null && child !== undefined);
  }

  return [children];
}
