import { defineConfig, devices } from "@playwright/test";
import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.resolve(__dirname, "environments/test.env") });

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [["html", { open: "never" }], ["list"]],
  use: {
    baseURL:
      process.env.SHOPIFY_APP_URL ||
      "https://constantly-ruling-martin.ngrok-free.app",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "on-first-retry",
    actionTimeout: 15000,
    navigationTimeout: 30000,
  },
  projects: [
    // Auth setup projects — run first
    {
      name: "shopify-auth",
      testDir: "./e2e/setup",
      testMatch: "shopify-auth.setup.ts",
    },
    {
      name: "customer-auth",
      testDir: "./e2e/setup",
      testMatch: "customer-auth.setup.ts",
    },

    // Merchant dashboard tests
    {
      name: "merchant",
      use: {
        ...devices["Desktop Chrome"],
        storageState: "./e2e/.auth/shopify-session.json",
      },
      dependencies: ["shopify-auth"],
      testMatch: "merchant/**/*.spec.ts",
    },

    // Customer portal tests
    {
      name: "customer",
      use: {
        ...devices["Desktop Chrome"],
        storageState: "./e2e/.auth/customer-session.json",
      },
      dependencies: ["customer-auth"],
      testMatch: "customer/**/*.spec.ts",
    },

    // Visual regression tests
    {
      name: "visual",
      use: {
        ...devices["Desktop Chrome"],
        storageState: "./e2e/.auth/shopify-session.json",
      },
      dependencies: ["shopify-auth"],
      testMatch: "visual/**/*.spec.ts",
      snapshotPathTemplate:
        "{testDir}/screenshots/{projectName}/{testFilePath}/{arg}{ext}",
    },
  ],
});
