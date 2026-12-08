import path from "node:path";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  plugins: [tsconfigPaths(), react()],
  resolve: {
    alias: [
      {
        find: /^monaco-editor(\/esm\/vs\/editor\/editor\.api)?$/,
        replacement: path.resolve(
          __dirname,
          "node_modules/monaco-editor/esm/vs/editor/editor.api.js"
        ),
      },
    ],
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    exclude: ["node_modules/**", "e2e/**"],
    globals: false,
    css: false,
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov"],
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/__tests__/**", "src/types/**"],
      thresholds: {
        lines: 78,
        statements: 78,
        functions: 80,
        branches: 72,
      },
    },
  },
});
