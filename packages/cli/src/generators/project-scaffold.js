/**
 * Project scaffolding generator
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { execSync } from 'node:child_process';
import { getCLIVersion, getDependencyRange } from '../utils/version.js';
import {
  generateServerFile,
  getRuntimeDependencies,
  getRuntimeTypeDependencies,
} from './runtime-scaffold.js';
import { generatePackageScaffolding } from './package-scaffold.js';
import {
  generateTsConfig,
  generateJsConfig,
  getTypeScriptDependencies,
} from './typescript-config.js';

// Get current CLI version automatically
const cliVersion = getCLIVersion();
const cliRange = getDependencyRange(cliVersion);

/**
 * Values scaffoldProject() accepts; everything else is rejected up front.
 * (Unknown templates are not listed: they fall back to the basic layout.)
 */
export const SCAFFOLD_CHOICES = {
  runtime: ['built-in', 'express', 'fastify', 'koa'],
  language: ['javascript', 'typescript'],
  packageManager: ['npm', 'yarn', 'pnpm'],
  packages: ['api', 'client', 'i18n', 'forms', 'devtools', 'seo', 'testing'],
};

/**
 * Options that 2.x accepted and 3.0 removed, with where to go instead.
 * They are rejected by name so an old script fails with a pointer rather
 * than silently producing a project without a database or login.
 */
export const REMOVED_SCAFFOLD_OPTIONS = {
  database:
    'The database option was removed in 3.0 along with @coherent.js/database. Bring your own data layer: see docs/data/bring-your-own-database.md.',
  auth: 'The auth option was removed in 3.0: the generated login depended on @coherent.js/database. See docs/data/bring-your-own-database.md.',
  dockerConfig:
    'The Docker database option was removed in 3.0 along with @coherent.js/database.',
};

/**
 * Check scaffold options before anything is written, so a bad option
 * cannot leave a half-created project behind.
 *
 * @param {Object} options - runtime, packages, language, packageManager.
 * @returns {string[]} Human-readable problems; empty when the options are valid.
 */
export function validateScaffoldOptions(options = {}) {
  const problems = [];
  for (const [key, message] of Object.entries(REMOVED_SCAFFOLD_OPTIONS)) {
    if (options[key] !== undefined && options[key] !== null) {
      problems.push(message);
    }
  }
  const check = (key, value) => {
    if (
      value !== undefined &&
      value !== null &&
      !SCAFFOLD_CHOICES[key].includes(value)
    ) {
      problems.push(
        `Unknown ${key} "${value}". Choose one of: ${SCAFFOLD_CHOICES[key].join(', ')}`
      );
    }
  };
  check('runtime', options.runtime);
  check('language', options.language);
  check('packageManager', options.packageManager);
  for (const pkg of options.packages ?? []) {
    check('packages', pkg);
  }
  return problems;
}

/**
 * Scaffold a new Coherent.js project
 */
export async function scaffoldProject(projectPath, options) {
  const {
    name,
    template,
    skipInstall,
    skipGit,
    runtime = 'built-in',
    packages = [],
    language = 'javascript',
    packageManager = 'npm',
    onProgress = () => {},
  } = options;

  const problems = validateScaffoldOptions(options);
  if (problems.length > 0) {
    throw new Error(problems.join('\n'));
  }

  const isTypeScript = language === 'typescript';
  const fileExtension = isTypeScript ? '.ts' : '.js';

  // Create directory structure
  const dirs = [
    'src',
    'src/components',
    'src/pages',
    'src/utils',
    'public',
    'tests',
  ];

  // Add directories based on selections
  if (packages.includes('api')) {
    dirs.push('src/api');
  }
  if (packages.includes('i18n')) {
    dirs.push('src/i18n', 'src/i18n/locales');
  }

  dirs.forEach((dir) => {
    mkdirSync(join(projectPath, dir), { recursive: true });
  });

  onProgress('Created project structure');

  // Generate package.json
  const packageJson = generatePackageJson(name, {
    template,
    runtime,
    packages,
    language,
    packageManager,
  });
  writeFileSync(
    join(projectPath, 'package.json'),
    JSON.stringify(packageJson, null, 2)
  );

  onProgress('Generated package.json');

  // Generate TypeScript or JavaScript config
  if (isTypeScript) {
    const tsConfig = generateTsConfig();
    writeFileSync(
      join(projectPath, 'tsconfig.json'),
      JSON.stringify(tsConfig, null, 2)
    );
  } else {
    const jsConfig = generateJsConfig();
    writeFileSync(
      join(projectPath, 'jsconfig.json'),
      JSON.stringify(jsConfig, null, 2)
    );
  }

  onProgress('Created configuration files');

  // Generate main server file
  const serverContent = generateServerFile(runtime, {
    port: 3000,
    // hasApi gates the './api/routes.js' import, which only exists when the
    // api package was selected.
    hasApi: packages.includes('api'),
    isTypeScript,
  });
  writeFileSync(join(projectPath, `src/index${fileExtension}`), serverContent);

  onProgress('Set up server');

  // Generate HomePage component
  await generateHomePageComponent(
    projectPath,
    name,
    isTypeScript,
    fileExtension
  );

  onProgress('Created components');

  // Generate optional package scaffolding
  if (packages.length > 0) {
    const { files } = generatePackageScaffolding(packages, {
      projectName: name,
    });

    Object.entries(files).forEach(([filePath, content]) => {
      const fullPath = join(projectPath, filePath);
      mkdirSync(dirname(fullPath), { recursive: true });
      writeFileSync(fullPath, content);
    });
  }

  // Generate common files
  generateCommonFiles(projectPath, name, {
    fileExtension,
    packageManager,
    hasApi: packages.includes('api'),
  });

  // Install dependencies
  if (!skipInstall) {
    console.log(`📦 Installing dependencies with ${packageManager}...`);
    try {
      const installCommands = {
        npm: 'npm install',
        yarn: 'yarn install',
        pnpm: 'pnpm install',
      };

      const installCmd = installCommands[packageManager] || 'npm install';

      execSync(installCmd, {
        cwd: projectPath,
        stdio: 'inherit',
      });
    } catch {
      console.warn(`⚠️  Failed to install dependencies with ${packageManager}`);
    }
  }

  // Initialize git
  if (!skipGit) {
    try {
      execSync('git init', { cwd: projectPath, stdio: 'pipe' });
      execSync('git add .', { cwd: projectPath, stdio: 'pipe' });
      execSync('git commit -m "Initial commit"', {
        cwd: projectPath,
        stdio: 'pipe',
      });
    } catch {
      console.warn('⚠️  Failed to initialize git repository');
    }
  }
}

/**
 * Generate package.json based on options
 */
function generatePackageJson(name, options) {
  const {
    runtime = 'built-in',
    packages = [],
    language = 'javascript',
    packageManager = 'npm',
  } = options;

  const isTypeScript = language === 'typescript';
  const fileExt = isTypeScript ? '.ts' : '.js';

  const base = {
    name,
    version: '1.0.0',
    description: 'A Coherent.js application',
    type: 'module',
    main: isTypeScript ? 'dist/index.js' : `src/index${fileExt}`,
    // --env-file-if-exists loads .env (secrets, credentials) without a
    // dotenv dependency; `dev` restarts the server when a source file changes.
    scripts: isTypeScript
      ? {
          dev: 'tsx watch --env-file-if-exists=.env src/index.ts',
          build: 'tsc',
          start: 'node --env-file-if-exists=.env dist/index.js',
          typecheck: 'tsc --noEmit',
          test: 'vitest run',
        }
      : {
          dev: 'node --watch --env-file-if-exists=.env src/index.js',
          build: 'coherent build',
          start: 'node --env-file-if-exists=.env src/index.js',
          test: 'vitest run',
        },
    // --env-file-if-exists needs Node >= 22.9; match the CLI's own floor.
    engines: {
      node: '>=22.12.0',
    },
    dependencies: {
      '@coherent.js/core': cliRange,
    },
    devDependencies: {
      '@coherent.js/cli': cliRange,
      // Same major as the monorepo's own vitest.
      vitest: '^5.0.0',
    },
  };

  // Add TypeScript dependencies
  if (isTypeScript) {
    const tsDeps = getTypeScriptDependencies();
    Object.assign(base.devDependencies, tsDeps);
    base.devDependencies.tsx = '^4.19.2'; // For running TypeScript files directly
    Object.assign(base.devDependencies, getRuntimeTypeDependencies(runtime));
  }

  // Add packageManager field (Corepack standard)
  if (packageManager === 'pnpm') {
    base.packageManager = 'pnpm@9.0.0';
  } else if (packageManager === 'yarn') {
    base.packageManager = 'yarn@4.0.0';
  }

  // Runtime dependencies
  const runtimeDeps = getRuntimeDependencies(runtime);
  Object.assign(base.dependencies, runtimeDeps);

  // Optional package dependencies
  if (packages.length > 0) {
    const { dependencies: pkgDeps } = generatePackageScaffolding(packages);
    Object.assign(base.dependencies, pkgDeps);
  }

  return base;
}

/**
 * Generate HomePage component
 */
async function generateHomePageComponent(
  projectPath,
  name,
  isTypeScript,
  fileExtension
) {
  const homePage = isTypeScript
    ? `/**
 * HomePage Component
 */
interface HomePageProps {
  title?: string;
}

export function HomePage(props: HomePageProps = {}): object {
  const { title = 'Welcome to ${name}!' } = props;

  return {
    div: {
      className: 'container',
      children: [
        { h1: { text: title } },
        {
          p: {
            text: 'This is a Coherent.js application built with pure JavaScript objects.'
          }
        },
        {
          div: {
            className: 'features',
            children: [
              { h2: { text: 'Features:' } },
              {
                ul: {
                  children: [
                    { li: { text: '⚡ Lightning fast SSR' } },
                    { li: { text: '🎯 Pure JavaScript objects' } },
                    { li: { text: '🔒 Built-in XSS protection' } },
                    { li: { text: '📦 Minimal bundle size' } },
                    { li: { text: '📘 TypeScript support' } }
                  ]
                }
              }
            ]
          }
        }
      ]
    }
  };
}
`
    : `/**
 * HomePage Component
 */
export function HomePage(props = {}) {
  const { title = 'Welcome to ${name}!' } = props;

  return {
    div: {
      className: 'container',
      children: [
        { h1: { text: title } },
        {
          p: {
            text: 'This is a Coherent.js application built with pure JavaScript objects.'
          }
        },
        {
          div: {
            className: 'features',
            children: [
              { h2: { text: 'Features:' } },
              {
                ul: {
                  children: [
                    { li: { text: '⚡ Lightning fast SSR' } },
                    { li: { text: '🎯 Pure JavaScript objects' } },
                    { li: { text: '🔒 Built-in XSS protection' } },
                    { li: { text: '📦 Minimal bundle size' } }
                  ]
                }
              }
            ]
          }
        }
      ]
    }
  };
}
`;

  writeFileSync(
    join(projectPath, `src/components/HomePage${fileExtension}`),
    homePage
  );

  // Simple Button component example
  const buttonComponent = isTypeScript
    ? `/**
 * Button Component
 */
interface ButtonProps {
  text?: string;
  onClick?: () => void;
  className?: string;
}

export function Button(props: ButtonProps = {}): object {
  const { text = 'Click me', onClick, className = '' } = props;

  return {
    button: {
      className: \`btn \${className}\`,
      onclick: onClick,
      text
    }
  };
}
`
    : `/**
 * Button Component
 */
export function Button(props = {}) {
  const { text = 'Click me', onClick, className = '' } = props;

  return {
    button: {
      className: \`btn \${className}\`,
      onclick: onClick,
      text
    }
  };
}
`;

  writeFileSync(
    join(projectPath, `src/components/Button${fileExtension}`),
    buttonComponent
  );
}

/**
 * Generate common files (README, gitignore, etc.)
 */
function generateCommonFiles(projectPath, name, options = {}) {
  const {
    fileExtension = '.js',
    packageManager = 'npm',
    hasApi = false,
  } = options;
  const runCmd = packageManager === 'npm' ? 'npm run' : packageManager;

  // README.md
  const readme = `# ${name}

A Coherent.js application built with pure JavaScript objects.

## Getting Started

\`\`\`bash
# Install dependencies
${packageManager} install

# Start development server
${runCmd} dev

# Build for production
${runCmd} build

# Run tests
${packageManager} test
\`\`\`

## Project Structure

\`\`\`
src/
  components/     # Reusable components
  pages/         # Page components
${
  hasApi
    ? `  api/           # API routes
`
    : ''
}  utils/         # Utility functions
  index${fileExtension}       # Main entry point
public/          # Static assets
tests/           # Test files
\`\`\`

## Learn More

- [Coherent.js Documentation](https://github.com/Tomdrouv1/coherent.js)
- [API Reference](https://github.com/Tomdrouv1/coherent.js/blob/main/docs/api/reference.md)

## License

MIT
`;

  writeFileSync(join(projectPath, 'README.md'), readme);

  // .gitignore
  const gitignore = `# Dependencies
node_modules/
npm-debug.log*
yarn-debug.log*
yarn-error.log*

# Production builds
dist/
build/

# Environment files
.env
.env.local
.env.development.local
.env.test.local
.env.production.local

# Runtime data
pids
*.pid
*.seed
*.pid.lock

# Coverage directory used by tools like istanbul
coverage/
*.lcov

# nyc test coverage
.nyc_output

# IDE files
.vscode/
.idea/
*.swp
*.swo
*~

# OS generated files
.DS_Store
.DS_Store?
._*
.Spotlight-V100
.Trashes
ehthumbs.db
Thumbs.db

# Logs
logs
*.log

# Optional npm cache directory
.npm

# Optional REPL history
.node_repl_history
`;

  writeFileSync(join(projectPath, '.gitignore'), gitignore);

  // Basic test file
  const testFile = `import { describe, it, expect } from 'vitest';
import { render } from '@coherent.js/core';

describe('Basic Component Rendering', () => {
  it('renders basic component', () => {
    const component = {
      div: {
        text: 'Hello, World!'
      }
    };

    const html = render(component);
    expect(html).toContain('Hello, World!');
  });
});`;

  writeFileSync(
    join(projectPath, `tests/basic.test${fileExtension}`),
    testFile
  );
}
