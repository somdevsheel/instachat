// Frontend unit tests (shared Redux slices, used by web and mobile).
// Backend tests use node:test; see backend/package.json.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['frontend/**/src/**/*.test.{js,jsx}'],
    exclude: ['**/node_modules/**'],
    environment: 'node',
    restoreMocks: true,
  },
});
