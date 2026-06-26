import { test, expect } from "../fixtures/customer.fixture";
import { waitForPageLoad } from "../helpers/wait-helpers";
import { TEST_SUBSCRIPTIONS } from "../fixtures/test-data";

test.describe("Visual Regression — Customer Portal", () => {
  test("portal dashboard", async ({ page, portalUrl }) => {
    await page.goto(portalUrl);
    await waitForPageLoad(page);

    await expect(page).toHaveScreenshot("customer-dashboard.png", {
      maxDiffPixelRatio: 0.01,
      animations: "disabled",
      fullPage: true,
    });
  });

  test("subscription detail", async ({ page, portalUrl }) => {
    await page.goto(
      `${portalUrl}/subscription/${TEST_SUBSCRIPTIONS.singlePayg.code}`,
    );
    await waitForPageLoad(page);

    await expect(page).toHaveScreenshot("customer-subscription-detail.png", {
      maxDiffPixelRatio: 0.01,
      animations: "disabled",
      fullPage: true,
    });
  });
});
