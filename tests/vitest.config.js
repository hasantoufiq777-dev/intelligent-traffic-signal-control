// Unit and integration tests in tests/ (run from the project root: npm run test:unit / test:integration).
// The suites next to the code (server/test, client/src/**/*.test.js) keep their own configs.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    root: new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
    include: ['unit/**/*.test.js', 'integration/**/*.test.js'],
    environment: 'node',
    testTimeout: 60_000,
    hookTimeout: 30_000,
    fileParallelism: false, // integration tests start gateways and simulations
  },
});
