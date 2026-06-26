/**
 * Apply plan option discount to a price.
 * Shared by widget (client) and webhook (server).
 * Works for both single product subscriptions and bundles.
 *
 * Percentage only — fixed-amount plan discounts are not supported at the plan option level.
 */
export function applyPlanDiscount(price: number, discount: any): {
  price: number; discountAmount: number; discountLabel: string;
} {
  if (!discount || !discount.value || discount.value <= 0) {
    return { price, discountAmount: 0, discountLabel: "" };
  }

  if (discount.type === "percentage") {
    const discountAmount = price * (discount.value / 100);
    return { price: price - discountAmount, discountAmount, discountLabel: discount.value + "% OFF" };
  }

  return { price, discountAmount: 0, discountLabel: "" };
}
