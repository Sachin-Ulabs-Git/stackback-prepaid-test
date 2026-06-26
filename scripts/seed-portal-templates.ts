import { initializePortalTemplates } from "../app/services/init-portal-templates.server";

async function seed() {
  try {
    console.log("🌱 Starting portal templates seed...");

    // Check if DATABASE_URL is configured
    if (!process.env.DATABASE_URL) {
      console.error("❌ DATABASE_URL is not set in environment variables");
      console.log("Make sure you have a .env file with DATABASE_URL configured");
      process.exit(1);
    }

    await initializePortalTemplates();
    console.log("✅ Portal templates seeded successfully!");
    process.exit(0);
  } catch (error) {
    console.error("❌ Error seeding portal templates:", error);
    process.exit(1);
  }
}

seed();
