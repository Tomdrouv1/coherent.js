/**
 * Create command - Scaffolds new Coherent.js projects
 */

import { Command, Option } from 'commander';
import prompts from 'prompts';
import ora from 'ora';
import picocolors from 'picocolors';
import { existsSync, mkdirSync, rmSync } from 'fs';
import { resolve } from 'path';
import { spawn } from 'child_process';
import {
  scaffoldProject,
  validateScaffoldOptions,
} from '../generators/project-scaffold.js';
import { validateProjectName } from '../utils/validation.js';
import { isInteractive, requireInteractive } from '../utils/interactive.js';

/**
 * Run `command` in `cwd` attached to this process (same process group,
 * inherited stdio), so Ctrl+C stops it together with the CLI, and resolve
 * with its exit code once it exits.
 *
 * @param {string} command - Shell command, e.g. `npm run dev`.
 * @param {string} cwd
 * @returns {Promise<number>}
 */
export function runAttached(command, cwd) {
  return new Promise((resolveExit, rejectExit) => {
    const child = spawn(command, [], { cwd, stdio: 'inherit', shell: true });
    child.once('error', rejectExit);
    child.once('exit', (exitCode, signal) =>
      resolveExit(signal ? 0 : (exitCode ?? 0))
    );
  });
}

export const createCommand = new Command('create')
  .description('Create a new Coherent.js project')
  .argument('[name]', 'project name')
  .option('-t, --template <template>', 'project template', 'basic')
  .option('--runtime <runtime>', 'runtime framework', 'koa')
  .option('--language <language>', 'language', 'javascript')
  .option('--skip-install', 'skip npm install')
  .option('--skip-git', 'skip git initialization')
  .option('--skip-prompts', 'skip interactive prompts')
  // Removed in 3.0 with @coherent.js/database. Still parsed (hidden) so that
  // an old script gets the reason and a pointer instead of "unknown option".
  .addOption(new Option('--database <database>').hideHelp())
  .addOption(new Option('--auth <auth>').hideHelp())
  .addOption(new Option('--use-docker').hideHelp())
  .action(async (name, options) => {
    let projectName = name;

    // Without a terminal there is nobody to answer, so fall back to the
    // defaults --skip-prompts already provides rather than hanging.
    if (!isInteractive()) {
      options.skipPrompts = true;
    }

    // Interactive project name if not provided
    if (!projectName) {
      requireInteractive('the project name', 'coherent create <project-name>');

      const response = await prompts({
        type: 'text',
        name: 'name',
        message: 'What is your project name?',
        initial: 'my-coherent-app',
        validate: validateProjectName,
      });

      if (!response.name) {
        console.log(picocolors.yellow('👋 Project creation cancelled'));
        process.exit(0);
      }

      projectName = response.name;
    }

    // Validate project name
    const nameValidation = validateProjectName(projectName);
    if (nameValidation !== true) {
      console.error(picocolors.red('❌ Invalid project name:'), nameValidation);
      process.exit(1);
    }

    const projectPath = resolve(projectName);

    // Check if directory exists
    if (existsSync(projectPath)) {
      console.error(
        picocolors.red('❌ Directory already exists:'),
        projectName
      );
      process.exit(1);
    }

    console.log();
    console.log(picocolors.cyan('🚀 Creating Coherent.js project...'));
    console.log(picocolors.gray('📁 Project:'), picocolors.bold(projectName));
    console.log(picocolors.gray('📍 Location:'), projectPath);
    console.log();

    // Template selection
    let template = options.template;
    if (!template || (template === 'basic' && !options.skipPrompts)) {
      if (!options.skipPrompts) {
        const response = await prompts({
          type: 'select',
          name: 'template',
          message: 'Which template would you like to use?',
          choices: [
            {
              title: '🏃‍♂️ Basic App',
              value: 'basic',
              description: 'Simple SSR app with routing',
            },
            {
              title: '🌐 Full Stack',
              value: 'fullstack',
              description: 'SSR app with the API package',
            },
          ],
          initial: 0,
        });

        if (!response.template) {
          console.log(picocolors.yellow('👋 Project creation cancelled'));
          process.exit(0);
        }

        template = response.template;
      }
    }

    // Collect additional configuration options
    let runtime = options.runtime || 'built-in';
    let packages = [];
    let language = options.language || 'javascript';

    // Language selection (TypeScript vs JavaScript)
    if (!options.skipPrompts) {
      const languageResponse = await prompts({
        type: 'select',
        name: 'language',
        message: 'Would you like to use TypeScript or JavaScript?',
        choices: [
          {
            title: '📘 JavaScript',
            value: 'javascript',
            description: 'JavaScript with JSDoc type hints (recommended)',
          },
          {
            title: '📕 TypeScript',
            value: 'typescript',
            description: 'Full TypeScript with static type checking',
          },
        ],
        initial: 0,
      });

      if (!languageResponse.language) {
        console.log(picocolors.yellow('👋 Project creation cancelled'));
        process.exit(0);
      }

      language = languageResponse.language;
    }

    // Runtime selection for applicable templates
    if (
      (template === 'basic' || template === 'fullstack') &&
      !options.skipPrompts
    ) {
      const runtimeResponse = await prompts({
        type: 'select',
        name: 'runtime',
        message: 'Which server runtime would you like to use?',
        choices: [
          {
            title: '🔧 Built-in HTTP Server',
            value: 'built-in',
            description: 'Node.js http module (no dependencies)',
          },
          {
            title: '⚡ Express',
            value: 'express',
            description: 'Popular Node.js web framework',
          },
          {
            title: '🚀 Fastify',
            value: 'fastify',
            description: 'Fast and low overhead web framework',
          },
          {
            title: '🎯 Koa',
            value: 'koa',
            description: 'Next generation web framework',
          },
        ],
        initial: 0,
      });

      if (!runtimeResponse.runtime) {
        console.log(picocolors.yellow('👋 Project creation cancelled'));
        process.exit(0);
      }

      runtime = runtimeResponse.runtime;
    }

    // Fullstack template gets additional options
    if (template === 'fullstack') {
      // Optional packages
      if (!options.skipPrompts) {
        const pkgResponse = await prompts({
          type: 'multiselect',
          name: 'packages',
          message:
            'Select optional packages (space to select, enter to confirm):',
          choices: [
            {
              title: '@coherent.js/api',
              value: 'api',
              description: 'API framework with validation & OpenAPI',
              selected: template === 'fullstack',
            },
            {
              title: '@coherent.js/client',
              value: 'client',
              description: 'Client-side hydration & progressive enhancement',
            },
            {
              title: '@coherent.js/i18n',
              value: 'i18n',
              description: 'Internationalization utilities',
            },
            {
              title: '@coherent.js/forms',
              value: 'forms',
              description: 'Form handling utilities',
            },
            {
              title: '@coherent.js/devtools',
              value: 'devtools',
              description: 'Development tools & debugging',
            },
            {
              title: '@coherent.js/seo',
              value: 'seo',
              description: 'SEO optimization utilities',
            },
            {
              title: '@coherent.js/tooling (testing)',
              value: 'testing',
              description: 'Testing utilities & helpers (subpath of tooling)',
            },
          ],
        });

        packages = pkgResponse.packages || [];
      } else {
        // Use sensible defaults when skip-prompts is enabled
        packages = template === 'fullstack' ? ['api'] : [];
      }
    } else if (template === 'basic' && !options.skipPrompts) {
      // Basic template gets simplified package selection
      const pkgResponse = await prompts({
        type: 'multiselect',
        name: 'packages',
        message:
          'Select optional packages (space to select, enter to confirm):',
        choices: [
          {
            title: '@coherent.js/client',
            value: 'client',
            description: 'Client-side hydration',
          },
          {
            title: '@coherent.js/i18n',
            value: 'i18n',
            description: 'Internationalization',
          },
          {
            title: '@coherent.js/forms',
            value: 'forms',
            description: 'Form handling',
          },
          {
            title: '@coherent.js/seo',
            value: 'seo',
            description: 'SEO utilities',
          },
        ],
      });

      packages = pkgResponse.packages || [];
    }

    // Validate every option before anything is created on disk
    const problems = validateScaffoldOptions({
      runtime,
      database: options.database,
      auth: options.auth,
      dockerConfig: options.useDocker,
      packages,
      language,
    });
    if (problems.length > 0) {
      for (const problem of problems) {
        console.error(picocolors.red(`✖ ${problem}`));
      }
      process.exit(1);
    }

    // Package manager selection
    let packageManager = 'npm';
    if (!options.skipInstall && !options.skipPrompts) {
      const pmResponse = await prompts({
        type: 'select',
        name: 'packageManager',
        message: 'Which package manager would you like to use?',
        choices: [
          {
            title: '📦 pnpm (recommended)',
            value: 'pnpm',
            description: 'Fast, disk space efficient package manager',
          },
          {
            title: '📦 npm',
            value: 'npm',
            description: 'Node.js default package manager',
          },
          {
            title: '📦 yarn',
            value: 'yarn',
            description: 'Fast, reliable package manager',
          },
        ],
        initial: 0,
      });

      if (!pmResponse.packageManager) {
        console.log(picocolors.yellow('👋 Project creation cancelled'));
        process.exit(0);
      }

      packageManager = pmResponse.packageManager;
    }

    const spinner = ora('Scaffolding project...').start();
    let createdProjectDir = false;

    try {
      // Create project directory
      mkdirSync(projectPath, { recursive: true });
      createdProjectDir = true;

      // Scaffold project
      await scaffoldProject(projectPath, {
        name: projectName,
        template,
        runtime,
        packages,
        language,
        packageManager,
        skipInstall: options.skipInstall,
        skipGit: options.skipGit,
        onProgress: (msg) => {
          spinner.text = msg;
        },
      });

      createdProjectDir = false; // scaffolded: keep it from here on
      spinner.succeed('Project created successfully!');

      // Success message
      console.log();
      console.log(picocolors.green('Project created successfully!'));
      console.log();

      // Show configuration summary
      console.log(picocolors.cyan('Configuration:'));
      console.log(
        picocolors.gray('  Template:'),
        picocolors.white(template === 'fullstack' ? 'Full Stack' : 'Basic')
      );
      console.log(
        picocolors.gray('  Language:'),
        picocolors.white(
          language === 'typescript' ? 'TypeScript' : 'JavaScript'
        )
      );
      console.log(picocolors.gray('  Runtime:'), picocolors.white(runtime));
      if (packages.length > 0) {
        const formattedPackages = packages
          .map((p) => `@coherent.js/${p}`)
          .join(', ');
        console.log(
          picocolors.gray('  Packages:'),
          picocolors.white(formattedPackages)
        );
      }
      console.log();

      // Show file tree
      const fileExt = language === 'typescript' ? '.ts' : '.js';
      console.log(picocolors.cyan('Project structure:'));
      console.log(picocolors.white(`  ${projectName}/`));
      console.log(picocolors.gray(`    src/`));
      console.log(picocolors.gray(`      index${fileExt}`));
      console.log(picocolors.gray(`      components/`));
      if (packages.includes('api')) {
        console.log(picocolors.gray(`      api/`));
      }
      console.log(picocolors.gray(`    public/`));
      console.log(picocolors.gray(`    package.json`));
      console.log();

      // Numbered next steps
      console.log(picocolors.cyan('Next steps:'));
      let stepNum = 1;
      console.log(
        picocolors.white(`  ${stepNum}.`),
        picocolors.gray(`cd ${projectName}`)
      );
      stepNum++;

      // Show commands for selected package manager
      const pmCommands = {
        npm: { install: 'npm install', dev: 'npm run dev' },
        yarn: { install: 'yarn install', dev: 'yarn dev' },
        pnpm: { install: 'pnpm install', dev: 'pnpm dev' },
      };

      const commands = pmCommands[packageManager] || pmCommands.npm;

      if (options.skipInstall) {
        console.log(
          picocolors.white(`  ${stepNum}.`),
          picocolors.gray(commands.install)
        );
        stepNum++;
      }
      console.log(
        picocolors.white(`  ${stepNum}.`),
        picocolors.gray(commands.dev)
      );

      console.log();

      // Offer to start dev server (only in interactive mode with deps installed)
      if (!options.skipPrompts && !options.skipInstall) {
        const startResponse = await prompts({
          type: 'confirm',
          name: 'startDev',
          message: 'Start development server now?',
          initial: true,
        });

        if (startResponse.startDev) {
          console.log();
          console.log(picocolors.cyan('Starting development server...'));
          console.log(picocolors.gray(`  ${commands.dev}`));
          console.log();

          try {
            process.exit(await runAttached(commands.dev, projectPath));
          } catch {
            console.log(
              picocolors.yellow(
                'Could not start development server automatically.'
              )
            );
            console.log(
              picocolors.gray(
                `  Run manually: cd ${projectName} && ${commands.dev}`
              )
            );
            console.log();
          }
        }
      }

      console.log(picocolors.gray('Happy coding!'));
    } catch (_error) {
      spinner.fail('Failed to create project');
      console.error(picocolors.red('❌ Error:'), _error.message);
      // Don't leave a half-created project behind (the directory did not
      // exist before this command ran).
      if (createdProjectDir) {
        rmSync(projectPath, { recursive: true, force: true });
      }
      process.exit(1);
    }
  });
