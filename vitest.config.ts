import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname) } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    env: { DATABASE_URL: "memory://", AUTH_SECRET: "test-secret-test-secret-test-secret" },
    testTimeout: 30000,
    fileParallelism: false,
  },
});
