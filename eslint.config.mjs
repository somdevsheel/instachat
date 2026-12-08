/**
 * ESLint for the whole repo (backend, web, shared, mobile, admin panel).
 * Run from the root (`npm run lint`) or from any app folder; ESLint
 * finds this file by walking up.
 *
 * Errors are things that are almost always bugs (undefined names, hook
 * misuse, unreachable code) and fail CI. Unused code and the like are
 * warnings. Formatting is Prettier's job (eslint-config-prettier turns
 * off the rules that would clash with it).
 */
import js from '@eslint/js';
import globals from 'globals';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

const softened = {
  'no-unused-vars': ['warn', { args: 'none', ignoreRestSiblings: true, caughtErrors: 'none' }],
  'no-empty': ['warn', { allowEmptyCatch: true }],
  'no-useless-escape': 'warn',
  'no-prototype-builtins': 'warn',
  'no-case-declarations': 'warn',
  'no-async-promise-executor': 'warn',
  'no-control-regex': 'warn',
  'no-irregular-whitespace': 'warn',
};

const reactRules = {
  plugins: { react, 'react-hooks': reactHooks },
  settings: { react: { version: 'detect' } },
  languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
  rules: {
    // Count components used only in JSX as used.
    'react/jsx-uses-vars': 'error',
    'react/jsx-uses-react': 'error',
    'react-hooks/rules-of-hooks': 'error',
    'react-hooks/exhaustive-deps': 'warn',
  },
};

export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/build/**',
      '**/.expo/**',
      '**/coverage/**',
      'frontend/instachat/android/**',
      'frontend/instachat/ios/**',
      'lambdas/**/layer/**',
      '**/*.min.js',
    ],
  },

  js.configs.recommended,
  { rules: softened },

  // Backend, scripts, lambdas: Node (CommonJS).
  {
    files: ['backend/**/*.js', 'lambdas/**/*.js', 'backend/**/lambdas/**/*.js'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
  },
  // Tool configs (vite, tailwind, postcss) are ES modules; metro's isn't.
  {
    files: ['**/*.config.js'],
    languageOptions: { sourceType: 'module', globals: { ...globals.node } },
  },
  {
    files: ['frontend/instachat/metro.config.js'],
    languageOptions: { sourceType: 'commonjs', globals: { ...globals.node } },
  },
  // k6 load-test scripts (ES modules run by k6, not Node).
  {
    files: ['backend/ops/**/*.k6.js'],
    languageOptions: {
      sourceType: 'module',
      globals: { __ENV: 'readonly', __VU: 'readonly', __ITER: 'readonly', open: 'readonly' },
    },
  },
  {
    files: ['backend/tests/**/*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.mocha } },
  },
  {
    files: ['**/*.mjs', 'lambdas/**/*.mjs'],
    languageOptions: { sourceType: 'module', globals: { ...globals.node } },
  },

  // Web app (Vite + React).
  {
    files: ['frontend/web/**/*.{js,jsx}'],
    ignores: ['frontend/web/*.config.js'],
    ...reactRules,
    languageOptions: {
      ...reactRules.languageOptions,
      sourceType: 'module',
      globals: { ...globals.browser },
    },
  },

  // Shared package: used by web (browser) and mobile (React Native).
  {
    files: ['frontend/shared/**/*.js'],
    ...reactRules,
    languageOptions: {
      ...reactRules.languageOptions,
      sourceType: 'module',
      globals: { ...globals.browser, __DEV__: 'readonly', process: 'readonly' },
    },
  },

  // Mobile app (Expo / React Native).
  {
    files: ['frontend/instachat/**/*.js'],
    ignores: ['frontend/instachat/metro.config.js', 'frontend/instachat/*.config.js'],
    ...reactRules,
    languageOptions: {
      ...reactRules.languageOptions,
      sourceType: 'module',
      globals: {
        ...globals.browser,
        __DEV__: 'readonly',
        process: 'readonly',
        require: 'readonly',
        module: 'readonly',
      },
    },
  },

  // Admin panel (Vite + React + TypeScript).
  ...tseslint.configs.recommended.map((c) => ({
    ...c,
    files: ['admin-panel/**/*.{ts,tsx}'],
  })),
  {
    files: ['admin-panel/**/*.{ts,tsx}'],
    ...reactRules,
    languageOptions: {
      ...reactRules.languageOptions,
      globals: { ...globals.browser },
    },
    rules: {
      ...reactRules.rules,
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { args: 'none', ignoreRestSiblings: true }],
      '@typescript-eslint/no-explicit-any': 'warn',
    },
  },

  prettier,
];
