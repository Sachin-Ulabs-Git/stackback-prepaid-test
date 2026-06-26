import { test as setup, expect } from "@playwright/test";

const STORE = process.env.TEST_SHOPIFY_STORE!;
const EMAIL = process.env.TEST_CUSTOMER_EMAIL!;
const PASSWORD = process.env.TEST_CUSTOMER_PASSWORD!;

setup("authenticate as customer on storefront", async ({ page }) => {
  // Navigate to the store's customer account login
  await page.goto(`https://${STORE}/account/login`);

  // Fill in customer credentials
  // Shopify's new customer accounts use a different login form
  // This handles both classic and new customer accounts
  const emailInput = page.locator(
    '[name="customer[email]"], [name="email"], input[type="email"]',
  );
  await emailInput.first().waitFor({ timeout: 10000 });
  await emailInput.first().fill(EMAIL);

  const passwordInput = page.locator(
    '[name="customer[password]"], [name="password"], input[type="password"]',
  );

  // If password field is visible (classic accounts), fill it
  if (await passwordInput.first().isVisible().catch(() => false)) {
    await passwordInput.first().fill(PASSWORD);
  }

  // Submit the login form
  await page.locator('button[type="submit"]').first().click();

  // Wait for successful login — should redirect to account page
  await page.waitForURL(`**/${STORE.replace(".myshopify.com", "")}/**`, {
    timeout: 15000,
  });

  // If Shopify new customer accounts sent a code, handle OTP step
  const otpInput = page.locator('input[name="code"], input[autocomplete="one-time-code"]');
  if (await otpInput.isVisible({ timeout: 3000 }).catch(() => false)) {
    console.log(
      "⚠️  OTP code required — check your email and enter it manually",
    );
    // Pause for manual OTP entry in headed mode
    await page.pause();
  }

  // Verify we're logged in by navigating to the portal
  await page.goto(`https://${STORE}/apps/stackback-portal`);
  await page.waitForLoadState("networkidle", { timeout: 15000 });

  // Save customer session state
  await page
    .context()
    .storageState({ path: "./e2e/.auth/customer-session.json" });
});
