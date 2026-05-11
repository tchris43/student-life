// ESLint flat config (ESLint 9+).
// Focus: catch the AI-written-code bugs Taylor's Summit-study candidate flagged
// as gap area (JS async + promises + streaming). Promise-correctness rules are
// the load-bearing piece here.

const promise = require('eslint-plugin-promise');

module.exports = [
  {
    files: ['**/*.js'],
    ignores: [
      'node_modules/**',
      'public/lib/**',
      'playwright-report/**',
      'test-results/**',
      'tests/browser/**',
    ],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: {
        process: 'readonly',
        console: 'readonly',
        Buffer: 'readonly',
        __dirname: 'readonly',
        __filename: 'readonly',
        require: 'readonly',
        module: 'readonly',
        exports: 'readonly',
        global: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        setInterval: 'readonly',
        clearInterval: 'readonly',
        setImmediate: 'readonly',
        URL: 'readonly',
        URLSearchParams: 'readonly',
        fetch: 'readonly',
      },
    },
    plugins: { promise },
    rules: {
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-undef': 'error',
      'no-console': 'off',
      // Promise hygiene — the AI-written-async gap from summit_candidates.md
      'promise/catch-or-return': 'warn',
      'promise/no-callback-in-promise': 'warn',
      'promise/no-promise-in-callback': 'warn',
      'promise/no-nesting': 'warn',
      'promise/no-new-statics': 'error',
      'promise/no-return-in-finally': 'warn',
      'promise/valid-params': 'warn',
      'require-await': 'warn',
      'no-return-await': 'warn',
    },
  },
];
