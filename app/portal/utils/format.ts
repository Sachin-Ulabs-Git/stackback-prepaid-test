export function getFrequencyText(planFreq: any): string {
  if (!planFreq) return "";
  const freq = typeof planFreq === "string" ? JSON.parse(planFreq) : planFreq;
  if (!freq?.unit) return "";
  const unit = String(freq.unit);
  const val = parseInt(freq.value) || 1;
  const unitLabel = val === 1 ? unit : (unit.endsWith("s") ? unit : `${unit}s`);
  return val === 1 ? `Delivers every ${unitLabel}` : `Delivers every ${val} ${unitLabel}`;
}

export function formatDateShort(datetime: string): string {
  try {
    const d = new Date(datetime);
    return d.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return datetime;
  }
}

export function calcDiscount(original: any, current: any): number | null {
  const o = parseFloat(original);
  const c = parseFloat(current);
  if (!o || o <= c) return null;
  return Math.round(((o - c) / o) * 100);
}

export function formatPrice(amount: number | string, currency: string): string {
  const num = typeof amount === "string" ? parseFloat(amount) : (amount || 0);
  const sym = currency === "INR" ? "₹" : currency === "EUR" ? "€" : "$";
  return `${sym}${(isNaN(num) ? 0 : num).toFixed(2)}`;
}
