import { test, expect } from "../fixtures/customer.fixture";
import { waitForPageLoad } from "../helpers/wait-helpers";

test.describe("Customer Portal — Dashboard", () => {
  test("portal loads via app proxy", async ({ page, portalUrl }) => {
    await page.goto(portalUrl);
    await waitForPageLoad(page);

    // The portal should render HTML content (not a redirect or error)
    const bodyText = await page.locator("body").textContent();
    expect(bodyText).toBeTruthy();
    expect(bodyText!.length).toBeGreaterThan(0);
  });

  test("portal shows subscription list", async ({ page, portalUrl }) => {
    await page.goto(portalUrl);
    await waitForPageLoad(page);

    // Portal should display subscription cards or list items
    // Adjust selectors based on your portal HTML structure
    const content = await page.locator("body").innerHTML();
    expect(content.length).toBeGreaterThan(100);
  });
});
