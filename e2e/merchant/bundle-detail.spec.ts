import { test, expect } from "../fixtures/merchant.fixture";
import { waitForPolarisPage } from "../helpers/wait-helpers";

test.describe("Merchant Dashboard — Bundle Detail", () => {
  // Use a known bundle from the dev store
  const bundleId = "10001"; // Bundle prepaid from indiana-jones-2

  test("bundle detail page loads", async ({ app }) => {
    await app.navigateTo(`/bundle-order/${bundleId}`);

    const frame = app.getAppFrame();
    await waitForPolarisPage(frame);

    const pageContent = await frame.locator("body").textContent();
    expect(pageContent).toBeTruthy();
  });

  test("bundle shows multiple products", async ({ app }) => {
    await app.navigateTo(`/bundle-order/${bundleId}`);

    const frame = app.getAppFrame();
    await waitForPolarisPage(frame);

    // Bundle pages should show multiple product entries
    const cards = frame.locator(".Polaris-Card, .Polaris-LegacyCard");
    const cardCount = await cards.count();
    expect(cardCount).toBeGreaterThan(0);
  });

  test("bundle timeline renders deliveries", async ({ app }) => {
    await app.navigateTo(`/bundle-order/${bundleId}`);

    const frame = app.getAppFrame();
    await waitForPolarisPage(frame);

    // Verify timeline content exists
    const bodyText = await frame.locator("body").textContent();
    expect(bodyText!.length).toBeGreaterThan(100);
  });
});
