// Custom-checkout adapter — dummy product creation (single-product subscription).
//
// Builds one dummy Shopify product per plan whose variants are the
// (source product × plan option) grid. Each variant is created taxable:false +
// requiresShipping:false; its price is the discounted per-delivery product price
// (option discount baked in). Prices are computed upstream and passed in verbatim.
// Shipping is handled separately, outside the variant.
//
// Idempotent: upserts by handle via productSet identifier, so re-running updates
// the existing product instead of duplicating. Mirrors the "Payment For" product
// pattern in app/models/Subscribe.server.ts:1203.
//
// This module does NOT: compute prices, publish to channels, or sync
// metaobjects — those are separate steps.

import type {
  CreateDummyProductParams,
  CreateDummyProductResult,
  CreatedDummyVariant,
  DummyVariantSpec,
  CreateBundleDummyProductParams,
  CreateBundleDummyProductResult,
  CreatedBundleDummyVariant,
  BundleDummyVariantSpec,
} from "./types";

const PRODUCT_OPTION_NAME = "Product";

const CREATE_DUMMY_PRODUCT_MUTATION = `#graphql
  mutation CreateDummyProduct($input: ProductSetInput!, $identifier: ProductSetIdentifiers, $synchronous: Boolean!) {
    productSet(input: $input, identifier: $identifier, synchronous: $synchronous) {
      product {
        id
        handle
        variants(first: 250) {
          nodes {
            id
            price
            selectedOptions { name value }
          }
        }
      }
      userErrors { field message }
    }
  }`;

/** Distinct values for one option axis, preserving first-seen order. */
function distinctInOrder(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    if (!seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

/**
 * Create (or idempotently update) the dummy product for a single-product
 * subscription plan from an already-priced (product × plan-option) grid.
 */
export async function createDummyProduct(
  admin: { graphql: (query: string, opts?: { variables?: any }) => Promise<Response> },
  params: CreateDummyProductParams,
): Promise<CreateDummyProductResult> {
  const { title, handle, variants } = params;

  if (!variants || variants.length === 0) {
    return { ok: false, variants: [], userErrors: [{ message: "No variants supplied." }] };
  }

  // Single "Product" option axis: one full-price variant per source variant.
  const productValues = distinctInOrder(variants.map(v => v.productLabel));

  const productOptions = [
    { name: PRODUCT_OPTION_NAME, values: productValues.map(name => ({ name })) },
  ];

  const variantInputs = variants.map((spec: DummyVariantSpec) => ({
    optionValues: [
      { optionName: PRODUCT_OPTION_NAME, name: spec.productLabel },
    ],
    price: spec.price,
    taxable: false,
    inventoryPolicy: "CONTINUE",
    inventoryItem: { requiresShipping: false, tracked: false },
  }));

  const variables = {
    synchronous: true,
    identifier: { handle },
    input: {
      title,
      handle,
      status: "UNLISTED",
      productType: "Subscription Dummy",
      vendor: "Subscription App",
      productOptions,
      variants: variantInputs,
    },
  };

  let response: any;
  try {
    const res = await admin.graphql(CREATE_DUMMY_PRODUCT_MUTATION, { variables });
    response = await res.json();
  } catch (err) {
    return {
      ok: false,
      variants: [],
      userErrors: [{ message: err instanceof Error ? err.message : String(err) }],
    };
  }

  const userErrors = response?.data?.productSet?.userErrors ?? [];
  if (userErrors.length > 0) {
    return { ok: false, variants: [], userErrors };
  }

  const product = response?.data?.productSet?.product;
  if (!product?.id) {
    return { ok: false, variants: [], userErrors: [{ message: "productSet returned no product." }] };
  }

  // Map each created Shopify variant back to its input spec via the "Product"
  // option value.
  const createdNodes: any[] = product?.variants?.nodes ?? [];
  const byProductValue = new Map<string, any>();
  for (const node of createdNodes) {
    const opts: { name: string; value: string }[] = node?.selectedOptions ?? [];
    const productVal = opts.find(o => o.name === PRODUCT_OPTION_NAME)?.value ?? "";
    byProductValue.set(productVal, node);
  }

  const mappedVariants: CreatedDummyVariant[] = [];
  const unmatched: string[] = [];
  for (const spec of variants) {
    const node = byProductValue.get(spec.productLabel);
    if (!node?.id) {
      unmatched.push(spec.productLabel);
      continue;
    }
    mappedVariants.push({
      shopifyVariantId: node.id,
      sourceVariantId: spec.sourceVariantId,
      productLabel: spec.productLabel,
      price: node.price ?? spec.price,
    });
  }

  if (unmatched.length > 0) {
    return {
      ok: false,
      productId: product.id,
      variants: mappedVariants,
      userErrors: [{ message: `Could not map created variants for: ${unmatched.join("; ")}` }],
    };
  }

  return { ok: true, productId: product.id, variants: mappedVariants, userErrors: [] };
}

/**
 * Create (or idempotently update) the dummy product for a BUNDLE. One variant
 * per bundle member at its NATURAL price (no discount baked) — a single "Product"
 * option axis, not the (product × option) grid used for single-product plans.
 * Caller must supply unique productLabels (one per member).
 */
export async function createBundleDummyProduct(
  admin: { graphql: (query: string, opts?: { variables?: any }) => Promise<Response> },
  params: CreateBundleDummyProductParams,
): Promise<CreateBundleDummyProductResult> {
  const { title, handle, variants } = params;

  if (!variants || variants.length === 0) {
    return { ok: false, variants: [], userErrors: [{ message: "No bundle members supplied." }] };
  }

  // Single option axis ("Product"), one value per member.
  const productValues = distinctInOrder(variants.map(v => v.productLabel));
  const productOptions = [
    { name: PRODUCT_OPTION_NAME, values: productValues.map(name => ({ name })) },
  ];

  const variantInputs = variants.map((spec: BundleDummyVariantSpec) => ({
    optionValues: [{ optionName: PRODUCT_OPTION_NAME, name: spec.productLabel }],
    price: spec.price,
    taxable: false,
    inventoryPolicy: "CONTINUE",
    inventoryItem: { requiresShipping: false, tracked: false },
  }));

  const variables = {
    synchronous: true,
    identifier: { handle },
    input: {
      title,
      handle,
      status: "UNLISTED",
      productType: "Subscription Dummy",
      vendor: "Subscription App",
      productOptions,
      variants: variantInputs,
    },
  };

  let response: any;
  try {
    const res = await admin.graphql(CREATE_DUMMY_PRODUCT_MUTATION, { variables });
    response = await res.json();
  } catch (err) {
    return {
      ok: false,
      variants: [],
      userErrors: [{ message: err instanceof Error ? err.message : String(err) }],
    };
  }

  const userErrors = response?.data?.productSet?.userErrors ?? [];
  if (userErrors.length > 0) {
    return { ok: false, variants: [], userErrors };
  }

  const product = response?.data?.productSet?.product;
  if (!product?.id) {
    return { ok: false, variants: [], userErrors: [{ message: "productSet returned no product." }] };
  }

  // Map each created variant back to its member via the "Product" option value.
  const createdNodes: any[] = product?.variants?.nodes ?? [];
  const byProductVal = new Map<string, any>();
  for (const node of createdNodes) {
    const opts: { name: string; value: string }[] = node?.selectedOptions ?? [];
    const productVal = opts.find(o => o.name === PRODUCT_OPTION_NAME)?.value ?? "";
    byProductVal.set(productVal, node);
  }

  const mappedVariants: CreatedBundleDummyVariant[] = [];
  const unmatched: string[] = [];
  for (const spec of variants) {
    const node = byProductVal.get(spec.productLabel);
    if (!node?.id) {
      unmatched.push(spec.productLabel);
      continue;
    }
    mappedVariants.push({
      shopifyVariantId: node.id,
      memberId: spec.memberId,
      sourceVariantId: spec.sourceVariantId,
      productLabel: spec.productLabel,
      price: node.price ?? spec.price,
    });
  }

  if (unmatched.length > 0) {
    return {
      ok: false,
      productId: product.id,
      variants: mappedVariants,
      userErrors: [{ message: `Could not map created variants for: ${unmatched.join("; ")}` }],
    };
  }

  return { ok: true, productId: product.id, variants: mappedVariants, userErrors: [] };
}
