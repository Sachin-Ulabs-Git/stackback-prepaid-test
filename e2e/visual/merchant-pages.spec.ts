import { test, expect } from "../fixtures/merchant.fixture";
import { waitForPolarisPage } from "../helpers/wait-helpers";

test.describe("Visual Regression — Merchant Pages", () => {
  test("home page", async ({ app, page }) => {
    await app.navigateTo("/");
    const frame = app.getAppFrame();
    await waitForPolarisPage(frame);

    await expect(page).toHaveScreenshot("merchant-home.png", {
      maxDiffPixelRatio: 0.01,
      animations: "disabled",
      fullPage: true,
    });
  });

  test("subscription orders page", async ({ app, page }) => {
    await app.navigateTo("/subscribe-orders");
    const frame = app.getAppFrame();
    await waitForPolarisPage(frame);

    await expect(page).toHaveScreenshot("merchant-subscription-orders.png", {
      maxDiffPixelRatio: 0.01,
      animations: "disabled",
      fullPage: true,
    });
  });

  test("subscription detail page", async ({ app, page }) => {
    await app.navigateTo("/subscribe-order/10002");
    const frame = app.getAppFrame();
    await waitForPolarisPage(frame);

    await expect(page).toHaveScreenshot("merchant-subscription-detail.png", {
      maxDiffPixelRatio: 0.01,
      animations: "disabled",
      fullPage: true,
    });
  });

  test("bundle detail page", async ({ app, page }) => {
    await app.navigateTo("/bundle-order/10001");
    const frame = app.getAppFrame();
    await waitForPolarisPage(frame);

    await expect(page).toHaveScreenshot("merchant-bundle-detail.png", {
      maxDiffPixelRatio: 0.01,
      animations: "disabled",
      fullPage: true,
    });
  });

  test("purchase options page", async ({ app, page }) => {
    await app.navigateTo("/purchase-options");
    const frame = app.getAppFrame();
    await waitForPolarisPage(frame);

    await expect(page).toHaveScreenshot("merchant-purchase-options.png", {
      maxDiffPixelRatio: 0.01,
      animations: "disabled",
      fullPage: true,
    });
  });

  test("settings page", async ({ app, page }) => {
    await app.navigateTo("/settings");
    const frame = app.getAppFrame();
    await waitForPolarisPage(frame);

    await expect(page).toHaveScreenshot("merchant-settings.png", {
      maxDiffPixelRatio: 0.01,
      animations: "disabled",
      fullPage: true,
    });
  });
});
