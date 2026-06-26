import { test, expect } from "../fixtures/merchant.fixture";
import { waitForPolarisPage } from "../helpers/wait-helpers";

test.describe("Merchant Dashboard — Home", () => {
  test("app loads inside Shopify admin", async ({ app }) => {
    await app.navigateTo("/");

    const frame = app.getAppFrame();
    await frame.locator("body").waitFor({ timeout: 20000 });

    // Verify the app rendered something meaningful
    const bodyText = await frame.locator("body").textContent();
    expect(bodyText).toBeTruthy();
    expect(bodyText!.length).toBeGreaterThan(0);
  });

  test("home page shows key sections", async ({ app }) => {
    await app.navigateTo("/");

    const frame = app.getAppFrame();
    await waitForPolarisPage(frame);

    // Verify Polaris Page component rendered
    const pageElement = frame.locator(".Polaris-Page");
    await expect(pageElement.first()).toBeVisible();
  });
});
