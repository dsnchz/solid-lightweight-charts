import solidPlugin from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig as defineViteConfig, mergeConfig } from "vite";
import { configDefaults, defineConfig as defineVitestConfig } from "vitest/config";

const TEST_EXCLUDES = [...configDefaults.exclude, "src/index.tsx", "playground"];
const COVERAGE_EXCLUDE = [...TEST_EXCLUDES, "**/*.test.{ts,tsx}", "**/*.test-d.{ts,tsx}"];

const viteConfig = defineViteConfig(({ command, isPreview }) => ({
  // `vite build` builds the playground, which GitHub Pages serves under /solid-lightweight-charts/,
  // and `vite preview` serves that build the same way. (tsdown builds the library, into dist.)
  base: command === "build" || isPreview ? "/solid-lightweight-charts/" : "/",
  plugins: [tailwindcss(), solidPlugin()],
  server: {
    port: 3000,
  },
  build: {
    target: "esnext",
    outDir: "playground/dist",
  },
  resolve: {
    // Solid's development build, with its diagnostics, for development and tests only.
    conditions: command === "build" || isPreview ? ["browser"] : ["development", "browser"],
  },
}));

const vitestConfig = defineVitestConfig({
  test: {
    globals: true,
    projects: [
      {
        extends: true,
        test: {
          name: "dom",
          environment: "jsdom",
          setupFiles: ["./setupTests.ts"],
          exclude: [...TEST_EXCLUDES, "**/*.ssr.test.{ts,tsx}"],
        },
      },
      {
        // Server rendering: Node, the server builds of Solid, and SSR-compiled JSX.
        extends: true,
        resolve: { conditions: ["node"] },
        test: {
          name: "ssr",
          environment: "node",
          include: ["src/**/*.ssr.test.{ts,tsx}"],
        },
      },
    ],
    coverage: {
      provider: "istanbul",
      include: ["src/**/*.{ts,tsx}"],
      exclude: COVERAGE_EXCLUDE,
      // Every line, statement and function is covered. Branches stop short of 100%: Solid's
      // compiler generates branches for JSX attributes (previous-value checks in its update
      // effects) that istanbul maps onto the attributes and no test can tell apart.
      thresholds: {
        lines: 100,
        statements: 100,
        functions: 100,
        branches: 94,
      },
    },
  },
});

export default defineViteConfig((env) => mergeConfig(viteConfig(env), vitestConfig));
