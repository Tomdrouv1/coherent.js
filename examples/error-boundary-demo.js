/**
 * @name Error Boundaries
 * @category Components
 * @description Graceful error handling with fallback components.
 */

import { render, createErrorBoundary } from '@coherent.js/core';

// A fallback is a plain function of the error and the boundary's context
// (reset, errorCount...). This one is reused by several examples below.
const errorCard =
  ({ title, className = 'error-boundary-fallback' }) =>
  (error, errorInfo, context = {}) => ({
    div: {
      className,
      children: [
        { h2: { className: 'error-title', text: title } },
        { p: { className: 'error-message', text: error.message } },
        context.reset
          ? {
              button: {
                className: 'error-reset-button',
                text: 'Try Again',
                onclick: context.reset,
              },
            }
          : null,
      ].filter(Boolean),
    },
  });

console.log('\n=== Coherent.js Error Boundary Demo ===\n');

// Example 1: Basic Error Boundary
console.log('--- Example 1: Basic Error Boundary ---\n');

const BuggyComponent = () => {
  throw new Error('Oops! Something went wrong');
};

const basicBoundary = createErrorBoundary({
  fallback: {
    div: {
      className: 'error',
      text: 'An error occurred. Please try again.',
    },
  },
  onError: (error, errorInfo) => {
    console.log('Error caught:', error.message);
    console.log('Error info:', errorInfo);
  },
});

const SafeBuggyComponent = basicBoundary(BuggyComponent);

try {
  const result = SafeBuggyComponent();
  console.log('Rendered fallback:', render(result));
} catch (error) {
  console.log('Error was not caught!');
}

// Example 2: Custom Error Fallback
console.log('\n--- Example 2: Custom Error Fallback ---\n');

const customFallback = errorCard({
  title: 'Oops! Something went wrong',
  className: 'custom-error',
});

const customBoundary = createErrorBoundary({
  fallback: customFallback,
  onError: (error) => console.log('Custom boundary caught:', error.message),
});

const AnotherBuggyComponent = () => {
  throw new Error('Custom error message');
};

const SafeCustomComponent = customBoundary(AnotherBuggyComponent);
const customResult = SafeCustomComponent();
console.log('Custom fallback rendered');

// Example 3: Error Boundary with Reset
console.log('\n--- Example 3: Error Boundary with Reset ---\n');

let shouldFail = true;

const SometimesBuggyComponent = () => {
  if (shouldFail) {
    throw new Error('Component failed!');
  }
  return { div: { text: 'Component rendered successfully!' } };
};

const resetBoundary = createErrorBoundary({
  fallback: (error, errorInfo, context) => ({
    div: {
      children: [
        { p: { text: `Error: ${error.message}` } },
        {
          button: {
            text: 'Reset and Try Again',
            onclick: () => {
              console.log('Resetting error boundary...');
              shouldFail = false;
              context.reset();
            },
          },
        },
      ],
    },
  }),
  onReset: () => console.log('Error boundary reset!'),
});

const SafeSometimesBuggyComponent = resetBoundary(SometimesBuggyComponent);

console.log('First render (will fail):');
const result1 = SafeSometimesBuggyComponent();
console.log(render(result1));

console.log('\nAfter reset (should succeed):');
shouldFail = false;
const result2 = SafeSometimesBuggyComponent();
console.log(render(result2));

// Example 4: Error Boundary with Reset Keys
console.log('\n--- Example 4: Error Boundary with Reset Keys ---\n');

const UserComponent = ({ userId }) => {
  if (userId === 'bad-user') {
    throw new Error('Invalid user!');
  }
  return { div: { text: `User: ${userId}` } };
};

const userBoundary = createErrorBoundary({
  fallback: { div: { text: 'Failed to load user' } },
  resetKeys: ['userId'],
  resetOnPropsChange: true,
  onReset: () => console.log('User changed, resetting error boundary'),
});

const SafeUserComponent = userBoundary(UserComponent);

console.log('Rendering with bad user:');
const badUserResult = SafeUserComponent({ userId: 'bad-user' });
console.log(render(badUserResult));

console.log('\nRendering with good user (auto-reset):');
const goodUserResult = SafeUserComponent({ userId: 'good-user' });
console.log(render(goodUserResult));

// Example 5: Max Errors
console.log('\n--- Example 5: Max Errors ---\n');

let attemptCount = 0;

const AlwaysBuggyComponent = () => {
  attemptCount++;
  throw new Error(`Attempt ${attemptCount} failed`);
};

const maxErrorsBoundary = createErrorBoundary({
  fallback: (error, errorInfo, context) => {
    if (context.permanent) {
      return {
        div: {
          className: 'permanent-error',
          text: 'Too many errors. Component disabled.',
        },
      };
    }
    return {
      div: {
        text: `Error ${context.errorCount}/3: ${error.message}`,
      },
    };
  },
  maxErrors: 3,
  onError: (error) => console.log('Error caught:', error.message),
});

const SafeAlwaysBuggyComponent = maxErrorsBoundary(AlwaysBuggyComponent);

console.log('Attempt 1:');
console.log(render(SafeAlwaysBuggyComponent()));

console.log('\nAttempt 2:');
console.log(render(SafeAlwaysBuggyComponent()));

console.log('\nAttempt 3:');
console.log(render(SafeAlwaysBuggyComponent()));

console.log('\nAttempt 4 (permanent fallback):');
console.log(render(SafeAlwaysBuggyComponent()));

// Example 6: Auto-Reset Timeout
console.log('\n--- Example 6: Auto-Reset Timeout ---\n');

const timeoutBoundary = createErrorBoundary({
  fallback: { div: { text: 'Error! Will auto-reset in 2 seconds...' } },
  resetTimeout: 2000,
  onReset: () => console.log('Auto-reset triggered!'),
  onError: (error) => console.log('Error caught, timer started'),
});

// Example 7: Wrapping Multiple Components
console.log('\n--- Example 7: Wrapping Multiple Components ---\n');

const Header = () => ({ header: { text: 'Header' } });
const Content = () => {
  throw new Error('Content failed');
};
const Footer = () => ({ footer: { text: 'Footer' } });

const componentBoundary = createErrorBoundary({
  fallback: (error) => ({
    div: {
      className: 'component-error',
      text: `Component error: ${error.message}`,
    },
  }),
});

const safeComponents = Object.fromEntries(
  Object.entries({ Header, Content, Footer }).map(([name, Component]) => [
    name,
    componentBoundary(Component),
  ])
);

console.log('Safe Header:', render(safeComponents.Header()));
console.log('Safe Content:', render(safeComponents.Content()));
console.log('Safe Footer:', render(safeComponents.Footer()));

// Example 8: Async data
// render() is synchronous: await the data first, then render. A failed load
// is an ordinary rejected promise, handled before rendering.
console.log('\n--- Example 8: Async data ---\n');

const loadContent = async () => {
  await new Promise((resolve) => setTimeout(resolve, 100));
  return { text: 'Async content loaded!' };
};

const failToLoad = async () => {
  await new Promise((resolve) => setTimeout(resolve, 100));
  throw new Error('Async load failed!');
};

const AsyncContent = ({ data }) => ({ div: { text: data.text } });
const LoadFailed = () => ({ div: { text: 'Failed to load async content' } });

const renderAfterLoad = async (load) => {
  try {
    return render(AsyncContent({ data: await load() }));
  } catch (error) {
    console.log('Async error:', error.message);
    return render(LoadFailed());
  }
};

console.log('Loading async component...');
renderAfterLoad(loadContent).then((html) => console.log('Success:', html));

console.log('Loading failing async component...');
renderAfterLoad(failToLoad).then((html) => console.log('Fallback:', html));

// Example 9: Collecting errors from several boundaries
console.log('\n--- Example 9: Collecting errors ---\n');

const capturedErrors = [];
const reportingBoundary = (component) =>
  createErrorBoundary({
    fallback: { p: { text: 'Unavailable' } },
    onError: (error) => {
      console.log(`Captured: ${error.message}`);
      capturedErrors.push({ component, message: error.message });
    },
  });

for (const name of ['Header', 'Content', 'Footer']) {
  const Failing = () => {
    throw new Error(`${name} failed`);
  };
  render(reportingBoundary(name)(Failing)());
}

console.log('Captured errors:', capturedErrors.length);

// Example 10: Nested Error Boundaries
console.log('\n--- Example 10: Nested Error Boundaries ---\n');

const InnerBuggyComponent = () => {
  throw new Error('Inner component failed');
};

const OuterComponent = () => {
  const innerBoundary = createErrorBoundary({
    fallback: { div: { className: 'inner-error', text: 'Inner error caught' } },
  });

  const SafeInner = innerBoundary(InnerBuggyComponent);

  return {
    div: {
      className: 'outer',
      children: [{ h2: { text: 'Outer Component' } }, SafeInner()],
    },
  };
};

const outerBoundary = createErrorBoundary({
  fallback: { div: { text: 'Outer error caught' } },
});

const SafeOuterComponent = outerBoundary(OuterComponent);

console.log('Nested boundaries result:');
console.log(render(SafeOuterComponent()));

// Example 11: Error Boundary with Component Tree
console.log('\n--- Example 11: Error Boundary with Component Tree ---\n');

const Page = () => ({
  html: {
    children: [
      {
        head: {
          children: [{ title: { text: 'Error Boundary Demo' } }],
        },
      },
      {
        body: {
          children: [
            { h1: { text: 'My Application' } },
            (() => {
              throw new Error('Body content failed');
            })(),
          ],
        },
      },
    ],
  },
});

const pageBoundary = createErrorBoundary({
  fallback: errorCard({ title: 'Page Error' }),
});

const SafePage = pageBoundary(Page);

console.log('Page with error boundary:');
const pageResult = SafePage();
console.log(render(pageResult).substring(0, 200) + '...');

console.log('\n=== Demo Complete ===\n');
console.log(
  'Error boundaries provide robust error handling for your components!'
);
console.log(
  'Use them to prevent entire application crashes from single component failures.'
);
