import { test, expect } from "../fixtures/merchant.fixture";
import {
  waitForPolarisPage,
  waitForIndexTable,
} from "../helpers/wait-helpers";

test.describe("Merchant Dashboard — Subscription Orders", () => {
  test("subscription orders page loads", async ({ app }) => {
    await app.navigateTo("/subscribe-orders");

    const frame = app.getAppFrame();
    await waitForPolarisPage(frame);

    // Page should have a title/heading
    const heading = frame.locator(
      ".Polaris-Page-Header__TitleWrapper, .Polaris-Text--headingLg, .Polaris-Text--headingXl",
    );
    await expect(heading.first()).toBeVisible();
  });

  test("subscription orders table has data", async ({ app }) => {
    await app.navigateTo("/subscribe-orders");

    const frame = app.getAppFrame();
    await waitForPolarisPage(frame);

    // Wait for table to render
    await waitForIndexTable(frame).catch(() => {
      // Some pages use DataTable instead of IndexTable
    });

    // Verify table rows exist (there should be test subscription data)
    const rows = frame.locator(
      ".Polaris-IndexTable__TableRow, .Polaris-DataTable__TableRow, tr",
    );
    const rowCount = await rows.count();
    expect(rowCount).toBeGreaterThan(0);
  });
});
