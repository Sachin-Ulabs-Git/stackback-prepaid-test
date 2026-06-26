import type { Config } from "drizzle-kit";
import * as dotenv from "dotenv";

// Only load .env file in local development (not in CI/CD)
if (!process.env.CI && !process.env.GITHUB_ACTIONS) {
  dotenv.config({ path: "./environments/production.env" });
  console.log("📁 Loaded production.env for development");
} else {
  console.log("☁️ Running in CI/CD - using environment variables from secrets");
}

export default {
  schema: "./drizzle/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
  verbose: true,
  strict: true,
  breakpoints: true,
} satisfies Config;
