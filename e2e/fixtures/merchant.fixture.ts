import { test as base, expect } from "@playwright/test";
import { EmbeddedAppHelper } from "../helpers/embedded-app.helper";

type MerchantFixtures = {
  app: EmbeddedAppHelper;
};

export const test = base.extend<MerchantFixtures>({
  app: async ({ page }, use) => {
    const helper = new EmbeddedAppHelper(
      page,
      process.env.TEST_SHOPIFY_STORE || "indiana-jones-2.myshopify.com",
    );
    await use(helper);
  },
});

export { expect };
