import { Page, FrameLocator } from "@playwright/test";

export class EmbeddedAppHelper {
  constructor(
    private page: Page,
    private storeUrl: string = process.env.TEST_SHOPIFY_STORE ||
      "indiana-jones-2.myshopify.com",
  ) {}

  /** Get the iframe containing the embedded Remix app */
  getAppFrame(): FrameLocator {
    return this.page.frameLocator("iframe").first();
  }

  /** Navigate to an app route inside Shopify admin */
  async navigateTo(appRoute: string) {
    await this.page.goto(
      `https://${this.storeUrl}/admin/apps/stackback-dev${appRoute}`,
    );
    await this.waitForAppLoad();
  }

  /** Wait for the embedded app to finish loading */
  async waitForAppLoad() {
    const frame = this.getAppFrame();

    // Wait for the app frame body to exist
    await frame.locator("body").waitFor({ timeout: 20000 });

    // Wait for Polaris loading states to clear
    await frame
      .locator(".Polaris-Spinner")
      .waitFor({ state: "detached", timeout: 10000 })
      .catch(() => {});
    await frame
      .locator(".Polaris-SkeletonBodyText")
      .waitFor({ state: "detached", timeout: 10000 })
      .catch(() => {});
  }

  /** Take a screenshot of the app frame content */
  async screenshotFrame(name: string) {
    const frame = this.getAppFrame();
    const body = frame.locator("body");
    return body.screenshot({ path: `test-results/${name}.png` });
  }
}
