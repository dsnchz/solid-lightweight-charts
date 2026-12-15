import { transformAsync } from "@solidjs/compiler";
import { defineConfig, type UserConfig } from "tsdown";

/**
 * Compiles `.tsx` with Solid 2's native compiler. It rewrites JSX only (to `@solidjs/web` calls)
 * and passes TypeScript through for oxc to strip afterwards. The options are the ones
 * @solidjs/vite-plugin passes for a client build, so the published code compiles exactly as the
 * test suite's does; everything else is the compiler's defaults.
 */
const solidCompiler = () => ({
  name: "solid-compiler",
  transform: {
    filter: { id: /\.tsx$/ },
    async handler(code: string, id: string) {
      const result = await transformAsync(code, {
        generate: "dom" as const,
        hydratable: false,
        dev: false,
        filename: id,
        sourceMap: true,
      });
      return { code: result.code ?? "", map: result.map };
    },
  },
});

// Not minified: the library has no `console` or `debugger` calls to strip, and the output stays
// readable. (Minifying the JSX build is also unsafe: merged declarations can put JSX after code
// that reads it, which the consumer's Solid compiler then evaluates out of order.)
const shared = {
  entry: { index: "src/index.ts" },
  outDir: "dist",
  platform: "neutral",
  format: "esm",
} satisfies UserConfig;

export default defineConfig([
  // Solid-compiled ESM + bundled type declarations (the `default` and `types` conditions).
  {
    ...shared,
    dts: true,
    plugins: [solidCompiler()],
    onSuccess: async () => {
      const { mkdir, readFile, writeFile } = await import("node:fs/promises");

      // JSR does not compile Solid's JSX, so it gets the compiled build, typed through
      // @ts-self-types. The declarations are one bundled file with no relative imports, so
      // they are copied as they are.
      const declarations = await readFile("dist/index.d.ts", "utf8");
      if (/from\s+["']\.\.?\//.test(declarations)) {
        throw new Error("dist/index.d.ts has relative imports, which JSR cannot resolve");
      }

      await mkdir("dist/jsr", { recursive: true });
      const js = await readFile("dist/index.js", "utf8");
      await writeFile("dist/jsr/index.js", `// @ts-self-types="./index.d.ts"\n${js}`);
      await writeFile("dist/jsr/index.d.ts", declarations);
    },
  },
  // Type-stripped, JSX-preserved build for the `solid` export condition, so SolidStart and
  // other Solid-aware bundlers compile the JSX for their own target (dom, ssr, hydratable).
  {
    ...shared,
    dts: false,
    // Explicit even though tsconfig also says preserve: this build must stay JSX-preserved
    // whatever tsconfig says.
    inputOptions: { transform: { jsx: "preserve" } },
    outExtensions: () => ({ js: ".jsx" }),
  },
]);
