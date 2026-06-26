import { initializeWhatsappTemplates } from "../app/services/init-whatsapp-templates.server";

async function seed() {
  try {
    console.log("🌱 Starting WhatsApp templates seed...");

    if (!process.env.DATABASE_URL) {
      console.error("❌ DATABASE_URL is not set in environment variables");
      console.log("Make sure you have a .env file with DATABASE_URL configured");
      process.exit(1);
    }

    await initializeWhatsappTemplates();
    console.log("✅ WhatsApp templates seeded successfully!");
    process.exit(0);
  } catch (error) {
    console.error("❌ Error seeding WhatsApp templates:", error);
    process.exit(1);
  }
}

seed();
