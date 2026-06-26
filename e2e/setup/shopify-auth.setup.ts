import { test as setup, expect } from "@playwright/test";

const STORE = process.env.TEST_SHOPIFY_STORE!;
const EMAIL = process.env.TEST_SHOPIFY_EMAIL!;
const PASSWORD = process.env.TEST_SHOPIFY_PASSWORD!;

setup("authenticate with Shopify admin", async ({ page }) => {
  // Navigate to the app inside Shopify admin
  await page.goto(`https://${STORE}/admin/apps/stackback-dev`);

  // Handle Shopify login if redirected to login page
  if (page.url().includes("login")) {
    // Enter email
    await page.fill('[name="account[email]"]', EMAIL);
    await page.click('button[type="submit"]');

    // Wait for password field (Shopify uses a two-step login)
    await page.waitForSelector('[name="account[password]"]', {
      timeout: 10000,
    });
    await page.fill('[name="account[password]"]', PASSWORD);
    await page.click('button[type="submit"]');
  }

  // Wait for the admin page to fully load with the embedded app
  await page.waitForURL(`**/admin/**`, { timeout: 30000 });

  // Wait for the embedded app iframe to appear
  await page
    .frameLocator("iframe")
    .first()
    .locator("body")
    .waitFor({ timeout: 20000 });

  // Save authenticated session state
  await page
    .context()
    .storageState({ path: "./e2e/.auth/shopify-session.json" });
});
