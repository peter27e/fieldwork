import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/physics/**/*.test.ts', 'tests/unit/**/*.test.ts'],
    environment: 'node',
    reporters: ['default'],
  },
});
