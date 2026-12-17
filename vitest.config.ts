import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/oracles/**/*oracle*.test.ts'],
    setupFiles: ['./tests/oracles/setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
