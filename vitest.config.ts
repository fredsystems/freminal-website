import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Scoped to the unit tests. Without an explicit `include`, Vitest also
    // collects `e2e/*.spec.ts`, which are Playwright tests and fail under
    // Vitest because `@playwright/test` has no Vitest-compatible runner.
    include: ["src/**/__tests__/**/*.test.ts"],
    exclude: [
      "node_modules",
      "dist",
      "dist-*",
      ".astro",
      "e2e",
      "playwright-report",
      "test-results",
    ],

    coverage: {
      provider: "v8",
      reporter: ["text", "html"],

      // Only the pure logic is measured. `.astro` components are covered by
      // the Playwright suite instead.
      include: ["src/utils/**/*.ts"],

      thresholds: {
        lines: 90,
        functions: 90,
        branches: 85,
        statements: 90,
      },
    },
  },
});
