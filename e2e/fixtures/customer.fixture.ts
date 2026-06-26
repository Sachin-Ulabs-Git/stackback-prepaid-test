import { test as base, expect } from "@playwright/test";
import { PORTAL_PATH } from "./test-data";

type CustomerFixtures = {
  portalUrl: string;
};

export const test = base.extend<CustomerFixtures>({
  portalUrl: async ({}, use) => {
    const store =
      process.env.TEST_SHOPIFY_STORE || "indiana-jones-2.myshopify.com";
    await use(`https://${store}${PORTAL_PATH}`);
  },
});

export { expect };
