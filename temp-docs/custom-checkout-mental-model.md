# Custom checkout — mental model

|  | **Single product** | **Fixed bundle — buy X get Y** | **Mix-and-match — sum of products** | **Mix-and-match — tiered** |
|---|---|---|---|---|
| **One-time** |  |  |  |  |
| **Pay-as-you-go** |  |  |  |  |
| **Prepaid** |  |  |  |  |

## Bundle discount type per (pricing_type × bundle_type)

Custom checkout bypasses Shopify checkout, so discount **Functions** and **cart transform** don't run there — only native admin discount **codes** are honored. The grid below maps each bundle configuration to the native discount code we create, locked to the bundle's dummy product.

| pricing_type ↓ \ bundle_type → | **fixed** | **mix_and_match** |
|---|---|---|
| **static** | Amount off products — fixed amount (`discountCodeBasicCreate`, `discountAmount` = naturalSubtotal − static_price, scoped to dummy product) | N/A — static price only works on a fixed composition; m&m subtotal isn't deterministic |
| **percentage_off** | Amount off products — % off (`discountCodeBasicCreate`, `percentage`, scoped to dummy product) | Amount off products — % off (same; multiplier is selection-independent) |
| **buy_x_get_y** | BxGy code (`discountCodeBxgyCreate`, buy = dummy variants of paid members, get = dummy variants of `free_products` at 100% off) | Not supported — `free_products` is a fixed list, doesn't compose with a customer-chosen m&m selection |
| **sum_of_products** | No code — priced at the sum of natural variant prices | No code — priced at the sum of natural variant prices |
| **tiered** | N/A — tiered is quantity-driven, redundant on a fixed-quantity bundle | Per-tier **Amount off products** codes (one `discountCodeBasicCreate` per tier; each gated by `minimumRequirement.quantity` = tier's `min_quantity`, % = tier's `discount_value`). Function approach is ruled out for custom checkout |

Notes:
- All codes set `combinesWith: { productDiscounts, orderDiscounts, shippingDiscounts: true }` so the bundle code can stack with the (sibling) subscription/plan-option discount.
- "Locked to dummy product" = `customerGets.items.products.productsToAdd = [bundle.dummy_product_id]` (or `productVariantsToAdd` for the BxGy variants).
- Tiered-amount (fixed-amount tier) is **not bakeable** even as per-tier codes — the per-unit discount depends on the rest of the m&m selection. Tiered-percentage works because the multiplier is constant within a tier.
