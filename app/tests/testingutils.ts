import { getUpcomingSchedules } from "../utils/scheduler";

// ✅ Function to test and print upcoming schedules
async function testGetUpcomingSchedules() {
  console.log("🔎 Fetching upcoming schedules...");

  const schedules = await getUpcomingSchedules();

  console.log("✅ Found upcoming schedules:");
  console.log(JSON.stringify(schedules, null, 2)); // Pretty-print results
}

// Run the test
testGetUpcomingSchedules().catch(console.error);