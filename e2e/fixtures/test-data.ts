export const TEST_STORES = {
  us: {
    domain: "indiana-jones-2.myshopify.com",
    hasTax: false,
    currency: "USD",
  },
  india: {
    domain: "india-new-3.myshopify.com",
    hasTax: true,
    taxRate: 0.15,
    taxTitle: "IGST",
    currency: "USD",
  },
} as const;

// Known subscription codes from dev stores for testing
export const TEST_SUBSCRIPTIONS = {
  singlePrepaid: { code: "10002", planOption: "1002-001" },
  singlePayg: { code: "10001", planOption: "1001-001" },
  bundlePrepaid: {
    code: "10001",
    planOption: "1001",
    bundleCode: "1001",
  },
} as const;

export const APP_NAME = "stackback-dev";
export const PORTAL_PATH = "/apps/stackback-portal";
