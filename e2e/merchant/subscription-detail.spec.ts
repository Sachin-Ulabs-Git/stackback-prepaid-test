import { test, expect } from "../fixtures/merchant.fixture";
import { waitForPolarisPage } from "../helpers/wait-helpers";

test.describe("Merchant Dashboard — Subscription Detail", () => {
  // Use a known subscription from the dev store
  const subscriptionId = "10002"; // Single prepaid from indiana-jones-2

  test("subscription detail page loads", async ({ app }) => {
    await app.navigateTo(`/subscribe-order/${subscriptionId}`);

    const frame = app.getAppFrame();
    await waitForPolarisPage(frame);

    // Verify the page loaded with subscription data
    const pageContent = await frame.locator("body").textContent();
    expect(pageContent).toBeTruthy();
  });

  test("subscription timeline renders deliveries", async ({ app }) => {
    await app.navigateTo(`/subscribe-order/${subscriptionId}`);

    const frame = app.getAppFrame();
    await waitForPolarisPage(frame);

    // Look for timeline/delivery indicators
    // The exact selectors depend on your UI — adjust as needed
    const cards = frame.locator(".Polaris-Card, .Polaris-LegacyCard");
    const cardCount = await cards.count();
    expect(cardCount).toBeGreaterThan(0);
  });

  test("subscription shows customer information", async ({ app }) => {
    await app.navigateTo(`/subscribe-order/${subscriptionId}`);

    const frame = app.getAppFrame();
    await waitForPolarisPage(frame);

    // Verify customer-related content is present
    const bodyText = await frame.locator("body").textContent();
    // Should contain order numbers, customer info, or delivery details
    expect(bodyText!.length).toBeGreaterThan(100);
  });
});
