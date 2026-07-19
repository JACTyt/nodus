import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/engine/**/*.spec.ts', 'src/render/**/*.spec.ts'],
    environment: 'node',
  },
});
