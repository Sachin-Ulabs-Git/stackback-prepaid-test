export function effectiveDiscountPct(
  planPct: number,
  price: number | null | undefined,
  compareAt: number | null | undefined,
  useFlag: boolean | undefined,
): number {
  if (!useFlag || !compareAt || !price || compareAt <= price) return planPct;
  const discountedPrice = price * (1 - planPct / 100);
  return Math.round(((compareAt - discountedPrice) / compareAt) * 100);
}
