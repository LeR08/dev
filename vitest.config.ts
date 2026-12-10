import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/test/**/*.test.ts", "apps/*/test/**/*.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**"],
      // WebGL viewport and worker entry run only in the browser: covered by Playwright (apps/web/e2e).
      exclude: ["packages/viewer/src/viewport.ts", "packages/kernel/src/worker.ts", "**/index.ts"],
      reporter: ["text-summary", "html"],
      // TST-01: >= 80 % on document, sketch and kernel wrappers; 80 % overall.
      thresholds: {
        lines: 80,
        "packages/document/src/**": { lines: 80, functions: 80 },
        "packages/kernel/src/**": { lines: 80, functions: 80 },
      },
    },
  },
});
