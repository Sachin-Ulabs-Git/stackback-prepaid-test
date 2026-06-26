/**
 * Phone normalization to E.164 WITHOUT the leading '+', as the Cloud API expects.
 * Returns null when the input can't be normalized confidently (caller then skips
 * the send and logs `skipped_no_phone`).
 */

const COUNTRY_DIAL: Record<string, string> = {
  IN: "91",
  US: "1",
  GB: "44",
  AE: "971",
  SG: "65",
  AU: "61",
  CA: "1",
};

export function normalizePhone(
  input: string | null | undefined,
  defaultCountry = "IN",
): string | null {
  if (!input) return null;
  const stripped = input.replace(/[\s\-()]/g, "");
  if (!stripped) return null;

  // Already E.164 with '+': strip it, validate digit count.
  if (stripped.startsWith("+")) {
    const digits = stripped.slice(1);
    return /^\d{8,15}$/.test(digits) ? digits : null;
  }

  // Must be all digits at this point.
  if (!/^\d+$/.test(stripped)) return null;

  const dial = COUNTRY_DIAL[defaultCountry];

  // Leading trunk '0' (e.g. IN "098765..."): definitely a local number — strip
  // the 0 and prepend the default dial code. Handled BEFORE the country-code
  // check so an 11-digit "0XXXXXXXXXX" isn't mistaken for an already-coded number.
  if (stripped.startsWith("0")) {
    const local = stripped.replace(/^0+/, "");
    return dial && /^\d{6,12}$/.test(local) ? `${dial}${local}` : null;
  }

  // No '+', no trunk 0, long enough → assume it already carries a country code.
  if (/^\d{11,15}$/.test(stripped)) return stripped;

  // Bare local number → prepend the default country's dial code.
  if (/^\d{8,10}$/.test(stripped)) {
    return dial ? `${dial}${stripped}` : null;
  }

  return null;
}
