import { initializeLandingTemplates } from "../app/services/init-landing-templates.server";

async function seed() {
  try {
    console.log("🌱 Starting landing page templates seed...");

    if (!process.env.DATABASE_URL) {
      console.error("❌ DATABASE_URL is not set in environment variables");
      console.log("Make sure you have a .env file with DATABASE_URL configured");
      process.exit(1);
    }

    await initializeLandingTemplates();
    console.log("✅ Landing page templates seeded successfully!");
    process.exit(0);
  } catch (error) {
    console.error("❌ Error seeding landing page templates:", error);
    process.exit(1);
  }
}

seed();
