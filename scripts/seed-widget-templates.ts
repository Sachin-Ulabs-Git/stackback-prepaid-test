import { initializeWidgetTemplates } from "../app/services/init-widget-templates.server";

async function seed() {
  try {
    console.log("🌱 Starting widget templates seed...");
    if (!process.env.DATABASE_URL) {
      console.error("❌ DATABASE_URL is not set in environment variables");
      process.exit(1);
    }
    await initializeWidgetTemplates();
    console.log("✅ Widget templates seeded successfully!");
    process.exit(0);
  } catch (error) {
    console.error("❌ Error seeding widget templates:", error);
    process.exit(1);
  }
}

seed();
