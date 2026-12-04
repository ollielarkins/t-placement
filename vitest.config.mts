import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

// Unit tests: the small pure parts (checking form answers, wording errors, dates).
// Anything that needs the database or a browser is tested in tests/db and tests/e2e.
export default defineConfig({
  resolve: {
    alias: {
      "@": path("./src"),
      // "server-only" stops server code being bundled for the browser. Outside Next.js it
      // has nothing to do, so tests swap in an empty file.
      "server-only": path("./tests/unit/support/server-only.ts"),
    },
  },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
  },
});
