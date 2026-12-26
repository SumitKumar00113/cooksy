import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";

if (!process.env.DATABASE_URL && existsSync("../../.env")) {
  process.loadEnvFile("../../.env");
}

export default defineConfig({
  testDir: "./test/browser",
  fullyParallel: false,
  reporter: "list",
  use: {
    browserName: "chromium",
    headless: true,
    viewport: { width: 390, height: 844 },
  },
});
