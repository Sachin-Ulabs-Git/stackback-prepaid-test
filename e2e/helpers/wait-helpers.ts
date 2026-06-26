import { FrameLocator, Page } from "@playwright/test";

/** Wait for a Polaris page to finish loading inside a frame */
export async function waitForPolarisPage(frame: FrameLocator) {
  await frame.locator(".Polaris-Page").first().waitFor({ timeout: 15000 });
  await frame
    .locator(".Polaris-Spinner")
    .waitFor({ state: "detached", timeout: 10000 })
    .catch(() => {});
  await frame
    .locator(".Polaris-SkeletonBodyText")
    .waitFor({ state: "detached", timeout: 10000 })
    .catch(() => {});
}

/** Wait for a DataTable to load inside a frame */
export async function waitForDataTable(frame: FrameLocator) {
  await frame
    .locator(".Polaris-DataTable")
    .first()
    .waitFor({ timeout: 15000 });
}

/** Wait for an IndexTable to load inside a frame */
export async function waitForIndexTable(frame: FrameLocator) {
  await frame
    .locator(".Polaris-IndexTable")
    .first()
    .waitFor({ timeout: 15000 });
}

/** Wait for a standalone page to finish loading (no iframe) */
export async function waitForPageLoad(page: Page) {
  await page.waitForLoadState("networkidle", { timeout: 15000 });
}
