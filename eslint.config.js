export default [
    // Build output is generated and gitignored, so never lint it. This has to
    // be an ignores-only object to apply globally: an `ignores` next to other
    // keys only narrows that one config. examples/*/dist holds minified bundles
    // once an example is built, and `examples/**/*.js` would otherwise reach it.
    { ignores: ['**/dist/**'] },
    {
        files: [
            'src/**/*.js', 
            'tests/**/*.js', 
            'examples/**/*.js',
            'packages/**/*.js',
            'scripts/**/*.js',
            'website/**/*.js'
        ],
        ignores: [
            'node_modules/**',
            'dist/**',
            'build/**',
            '**/*.min.js'
        ],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'module',
            globals: {
                // Node.js globals
                console: 'readonly',
                process: 'readonly',
                Buffer: 'readonly',
                __dirname: 'readonly',
                __filename: 'readonly',
                global: 'readonly',
                require: 'readonly',
                module: 'readonly',
                exports: 'readonly',
                setTimeout: 'readonly',
                clearTimeout: 'readonly',
                setInterval: 'readonly',
                clearInterval: 'readonly',
                setImmediate: 'readonly',
                clearImmediate: 'readonly',
                performance: 'readonly',
                URL: 'readonly',
                URLSearchParams: 'readonly',
                WebSocket: 'readonly',
                Response: 'readonly',
                // Web platform APIs, global in Node 22 and browsers
                Request: 'readonly',
                Headers: 'readonly',
                FormData: 'readonly',
                ReadableStream: 'readonly',
                TextEncoder: 'readonly',
                TextDecoder: 'readonly',
                // Browser globals (for universal code)
                window: 'readonly',
                document: 'readonly',
                location: 'readonly',
                Node: 'readonly'
            }
        },
        rules: {
            // Variables
            'no-unused-vars': ['warn', { 
                argsIgnorePattern: '^_',
                varsIgnorePattern: '^_' 
            }],
            'no-var': 'error',
            'prefer-const': 'error',
            'no-undef': 'error',
            
            // Code style
            'no-console': 'off', // Allow console for server-side code
            'no-debugger': 'error',
            'no-alert': 'error',
            
            // Best practices
            'eqeqeq': ['error', 'always'],
            'no-eval': 'error',
            'no-implied-eval': 'error',
            'no-new-func': 'error',
            
            // ES6+
            'arrow-spacing': 'error',
            'no-duplicate-imports': 'error',
            'prefer-arrow-callback': 'off',
            'prefer-template': 'warn',
            
            // Async/await
            'require-await': 'off', // Too noisy for examples
            'no-async-promise-executor': 'error',
            
            // Error prevention
            'no-unreachable': 'error',
            'no-constant-condition': 'error',
            'valid-typeof': 'error'
        }
    },
    {
        // Core package - isomorphic code needs both Node and browser globals
        files: ['packages/core/**/*.js'],
        languageOptions: {
            globals: {
                // Browser APIs used in isomorphic code
                window: 'readonly',
                document: 'readonly',
                localStorage: 'readonly',
                sessionStorage: 'readonly',
                indexedDB: 'readonly',
                IntersectionObserver: 'readonly',
                MutationObserver: 'readonly',
                requestIdleCallback: 'readonly',
                CustomEvent: 'readonly',
                FormData: 'readonly',
                btoa: 'readonly',
                atob: 'readonly',
                BroadcastChannel: 'readonly',
                alert: 'readonly',
                event: 'readonly'
            }
        },
        rules: {
            'no-alert': 'off' // Allow alert in tests
        }
    },
    {
        // Browser-specific rules for client and state packages
        files: ['packages/client/**/*.js', 'packages/state/**/*.js', 'src/client/**/*.js'],
        languageOptions: {
            globals: {
                window: 'readonly',
                document: 'readonly',
                navigator: 'readonly',
                localStorage: 'readonly',
                sessionStorage: 'readonly',
                indexedDB: 'readonly',
                btoa: 'readonly',
                atob: 'readonly',
                BroadcastChannel: 'readonly',
                IntersectionObserver: 'readonly',
                MutationObserver: 'readonly',
                requestIdleCallback: 'readonly',
                requestAnimationFrame: 'readonly',
                cancelAnimationFrame: 'readonly',
                location: 'readonly',
                Node: 'readonly',
                // HMR-related browser APIs
                fetch: 'readonly',
                AbortController: 'readonly',
                AbortSignal: 'readonly',
                HTMLElement: 'readonly',
                KeyboardEvent: 'readonly',
                Event: 'readonly',
                CustomEvent: 'readonly'
            }
        },
        rules: {
            'no-restricted-globals': ['error', 'process', 'Buffer', '__dirname', '__filename']
        }
    },
    {
        // i18n, forms, performance packages - isomorphic code
        files: ['packages/i18n/**/*.js', 'packages/forms/**/*.js', 'packages/devtools/src/performance/**/*.js', 'packages/integrations/src/nextjs/**/*.js'],
        languageOptions: {
            globals: {
                // Browser APIs
                window: 'readonly',
                document: 'readonly',
                navigator: 'readonly',
                localStorage: 'readonly',
                sessionStorage: 'readonly',
                IntersectionObserver: 'readonly',
                requestIdleCallback: 'readonly',
                Image: 'readonly',
                AbortController: 'readonly',
                TextEncoder: 'readonly',
                TextDecoder: 'readonly',
                event: 'readonly',
                // Performance APIs
                performance: 'readonly',
                performanceMonitor: 'readonly'
            }
        }
    },
    {
        // Framework Adapters - needs flexible rules for framework integration
        files: ['packages/integrations/**/*.js', 'packages/cli/src/build-tools/**/*.js'],
        languageOptions: {
            globals: {
                // Common framework globals
                React: 'readonly',
                process: 'readonly',
                require: 'readonly',
                module: 'readonly',
                __dirname: 'readonly',
                __filename: 'readonly',
                // Build tool globals
                webpack: 'readonly',
                // Web APIs that adapters might use
                Request: 'readonly',
                Response: 'readonly',
                Headers: 'readonly',
                FormData: 'readonly',
                fetch: 'readonly'
            }
        },
        rules: {
            'no-unused-vars': ['warn', { 
                argsIgnorePattern: '^_',
                varsIgnorePattern: '^_' 
            }],
            'no-undef': 'warn', // More lenient for framework integration code
            'no-new-func': 'off' // May need Function constructor for dynamic integration
        }
    },
    {
        // Components files need browser globals
        files: ['src/components/**/*.js'],
        languageOptions: {
            globals: {
                localStorage: 'readonly'
            }
        }
    },
    {
        // Examples - more lenient rules
        files: ['examples/**/*.js'],
        languageOptions: {
            globals: {
                NextUserPage: 'readonly',
                hashPassword: 'readonly',
                db: 'readonly'
            }
        },
        rules: {
            'no-unused-vars': 'off',
            'prefer-template': 'off',
            'prefer-const': 'warn',
            'no-debugger': 'off',
            'no-undef': 'off'
        }
    },
    {
        // Scripts - more lenient for build scripts
        files: ['scripts/**/*.js'],
        rules: {
            'no-unused-vars': 'off'
        }
    },
    {
        // Test files
        files: ['**/*.test.js', '**/test/**/*.js'],
        languageOptions: {
            globals: {
                test: 'readonly',
                describe: 'readonly',
                it: 'readonly',
                before: 'readonly',
                after: 'readonly',
                beforeEach: 'readonly',
                afterEach: 'readonly',
                fetch: 'readonly',
                AbortSignal: 'readonly'
            }
        },
        rules: {
            'no-unused-expressions': 'off' // Allow assertions in tests
        }
    },
    {
        // A bulk `error` -> `_error` identifier rename once leaked into string
        // literals and object keys: `pool.on('_error')` never fires, and API
        // responses carried `{ _error: ... }`. Identifiers may keep the prefix;
        // strings, template text and keys may not.
        files: ['packages/*/src/**/*.js', 'packages/*/bin/**/*.js'],
        rules: {
            'no-restricted-syntax': ['error',
                {
                    selector: 'Literal[value=/(^|[^A-Za-z0-9])_error([^A-Za-z0-9]|$)/]',
                    message: "'_error' inside a string is almost certainly the old rename leaking; use 'error'."
                },
                {
                    selector: 'TemplateElement[value.raw=/(^|[^A-Za-z0-9$])_error([^A-Za-z0-9]|$)/]',
                    message: "'_error' inside template text is almost certainly the old rename leaking; use 'error'."
                },
                {
                    selector: 'Property > Identifier.key[name="_error"]',
                    message: "Use an 'error' key; '_error' keys come from the old rename."
                }
            ]
        }
    }
];
