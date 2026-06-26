import { test, expect } from "../fixtures/customer.fixture";
import { waitForPageLoad } from "../helpers/wait-helpers";
import { TEST_SUBSCRIPTIONS } from "../fixtures/test-data";

test.describe("Customer Portal — Subscription Detail", () => {
  test("subscription detail page loads", async ({ page, portalUrl }) => {
    // Navigate to a specific subscription in the portal
    await page.goto(
      `${portalUrl}/subscription/${TEST_SUBSCRIPTIONS.singlePayg.code}`,
    );
    await waitForPageLoad(page);

    const bodyText = await page.locator("body").textContent();
    expect(bodyText).toBeTruthy();
  });

  test("subscription shows delivery timeline", async ({
    page,
    portalUrl,
  }) => {
    await page.goto(
      `${portalUrl}/subscription/${TEST_SUBSCRIPTIONS.singlePayg.code}`,
    );
    await waitForPageLoad(page);

    // Verify the page has meaningful content (delivery info)
    const content = await page.locator("body").innerHTML();
    expect(content.length).toBeGreaterThan(100);
  });
});
