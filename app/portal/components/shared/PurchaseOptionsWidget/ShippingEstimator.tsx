import { useState, useEffect, useMemo, useRef } from "react";
import { fetchTaxEstimate, getCookie, setCookie, widgetFormatPrice } from "~/portal/utils/widget-utils";
import { matchStaticRate, deriveAddressRequirements } from "~/portal/utils/shipping-matcher";
import type { StaticRate } from "~/components/settings/shipping-types";
import styles from "./ShippingEstimator.module.css";

// Default countries (same as old widget sb-shipping-estimator.js:412-415)
const DEFAULT_COUNTRIES: CountryEntry[] = [
  { code: "US", name: "United States" }, { code: "CA", name: "Canada" }, { code: "GB", name: "United Kingdom" },
  { code: "AU", name: "Australia" }, { code: "IN", name: "India" }, { code: "DE", name: "Germany" },
  { code: "FR", name: "France" }, { code: "JP", name: "Japan" }, { code: "BR", name: "Brazil" }, { code: "MX", name: "Mexico" },
];

interface CountryEntry {
  code: string;
  name: string;
  provinces?: Array<{ code: string; name: string }>;
}

interface ShippingConfigType {
  type?: string;                   // "static" | "free"
  static_rates?: StaticRate[];     // populated only for static mode
  countries?: Array<CountryEntry | string>;
}

export interface ShippingResult {
  rate: any;
  address: { country: string; province: string; postalCode: string };
  estimatedTax: any;
}

interface Props {
  visible: boolean;
  result: ShippingResult | null;
  onResolved: (result: ShippingResult) => void;
  // Fires when the estimator can no longer vouch for the current result:
  //   • user edited country/province/pin away from what was resolved
  //   • static match returned a reason (location/min/max)
  // Parent should clear shippingResult + estimatedTax and stash the error
  // string so the CTA can block and the summary can show the reason.
  // Called with null for silent invalidation (user is still editing).
  onInvalidated?: (error: string | null) => void;
  forceOpen?: boolean;
  onForceConsumed?: () => void;
  requestParams?: {
    type: string;
    subscribeCode?: any;
    variantId?: any;
    bundleCode?: any;
    bundleConfig?: any;
    selectedProducts?: any;
    planDiscount?: any;
    quantity?: number;
    optionCode?: number;
    duration?: number;
    paymentMethod?: string;
    presentmentCurrency?: string;
    shopCurrency?: string;
  };
  shippingConfig?: ShippingConfigType;
  moneyFormat?: string;
  shopCurrency?: string;
  // Per-delivery subscription value — required for Static mode's min/max_value
  // condition matching. Defaults to 0 until the parent wires it through
  // (Step 4 of the widget refactor). Ignored by Free mode.
  perDeliveryValue?: number;
  // Shop-level tax-inclusive flag (Shopify's `cart.taxes_included`). When
  // false, Static + Free branches fire a server-side tax estimate so the
  // customer sees a Tax line. When true, skip the estimate — tax is
  // already baked into product prices.
  taxesIncluded?: boolean;
  // Pushes the internal loading flag up so the parent can disable the CTA
  // while shipping rates / tax estimate are in flight. Fires on every
  // transition, including the initial false → true on auto-fetch.
  onLoadingChange?: (loading: boolean) => void;
}

export default function ShippingEstimator({ visible, result, onResolved, onInvalidated, forceOpen, onForceConsumed, requestParams, shippingConfig, moneyFormat = "${{amount}}", shopCurrency = "USD", perDeliveryValue = 0, taxesIncluded = false, onLoadingChange }: Props) {
  const [open, setOpen] = useState(false);
  const [country, setCountry] = useState(getCookie("sb_ship_country") || "");
  const [province, setProvince] = useState(getCookie("sb_ship_province") || "");
  // Seed ZIP from the widget's own cookie first; fall back to the theme popup's
  // `zip_code` cookie so a shopper who entered their ZIP there is pre-filled here.
  const [pin, setPin] = useState(getCookie("sb_ship_pin") || getCookie("zip_code") || "");
  const [pulsing, setPulsing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rates, setRates] = useState<any[]>([]);
  const [selectedRateIdx, setSelectedRateIdx] = useState(0);
  const [fetchedTax, setFetchedTax] = useState<any>(null);

  // Refs used by the forceOpen auto-focus flow: scroll the estimator into
  // view and focus the first unfilled input when the parent CTA is blocked
  // by a missing/invalid address.
  const containerRef = useRef<HTMLDivElement>(null);
  const countrySelectRef = useRef<HTMLSelectElement>(null);
  const pinInputRef = useRef<HTMLInputElement>(null);

  // Build normalized country list from shippingConfig (mirrors _buildCountryOptions lines 401-420)
  const countries: CountryEntry[] = useMemo(() => {
    const raw = shippingConfig?.countries;
    if (!raw || raw.length === 0) return DEFAULT_COUNTRIES;
    return raw.map(c => {
      if (typeof c === "string") return { code: c, name: c };
      return { code: c.code, name: c.name || c.code, provinces: c.provinces };
    });
  }, [shippingConfig?.countries]);

  // Provinces for the selected country
  const provinces = useMemo(() => {
    const found = countries.find(c => c.code === country);
    return found?.provinces || [];
  }, [countries, country]);

  // Which address inputs the active static rates actually key on. Drives both
  // what we render and what we require — an absent condition matches anything,
  // so forcing the customer to fill the matching field is pointless friction.
  // Empty for Free mode (no static_rates); harmless since Free never reaches the
  // static readiness/render branches below.
  const reqs = useMemo(
    () => deriveAddressRequirements(shippingConfig?.static_rates ?? []),
    [shippingConfig?.static_rates],
  );
  const addressFieldsNeeded = reqs.needsCountry || reqs.needsState || reqs.needsZip;

  // Static-mode readiness: only the fields the rates actually key on are
  // required. When no field is needed (flat / value-only rates) the form is
  // immediately ready and auto-resolves like Free mode. Shared by the auto-fetch
  // effect and the Get Rates button so they never disagree.
  const formReady = (() => {
    if (!addressFieldsNeeded) return true;
    if ((reqs.needsCountry || reqs.needsState) && !country) return false;
    if (reqs.needsState && provinces.length > 0 && !province) return false;
    if (reqs.needsZip && pin.length < 4) return false;
    return true;
  })();

  // Auto-select first country if none set
  useEffect(() => {
    if (!country && countries.length > 0) {
      setCountry(countries[0].code);
    }
  }, [countries]);

  // Push internal loading state up to the parent so it can disable the
  // CTA while shipping/tax fetch is in flight. Fires on each transition.
  useEffect(() => {
    onLoadingChange?.(loading);
  }, [loading, onLoadingChange]);

  // Default province for address-less resolution. Free shipping skips manual
  // address entry, and so does Static when the rates need no address fields
  // (flat / value-only) — in both cases a first-visit customer with no cookies
  // would otherwise leave /tax-estimate without a jurisdiction (draftOrderCalculate
  // needs a province for accurate tax, and the cart line never gets
  // _sb_tax_per_delivery on first checkout). Prefer "KA" (Karnataka — uniform
  // IGST 18% in India); fall back to the country's first listed province for
  // non-India shops. Persist as a cookie so the same default sticks across
  // sessions until the customer (or the Static resolve flow) overwrites it.
  const seedDefaultAddress =
    shippingConfig?.type === "free" ||
    (shippingConfig?.type === "static" && !addressFieldsNeeded);
  useEffect(() => {
    if (!seedDefaultAddress) {
      return;
    }
    if (!country || province) {
      return;
    }
    const countryProvinces = countries.find(c => c.code === country)?.provinces || [];
    if (countryProvinces.length === 0) {
      return;
    }
    const ka = countryProvinces.find(p => p.code === "KA");
    const defaultProvince = ka ? ka.code : countryProvinces[0].code;
    setProvince(defaultProvince);
    setCookie("sb_ship_province", defaultProvince);
    if (!getCookie("sb_ship_country")) setCookie("sb_ship_country", country);
  }, [seedDefaultAddress, country, province, countries]);

  // User-driven input changes call onInvalidated(null) directly (instead of
  // via an effect on local state) so only the visibly-interacted estimator
  // fires invalidation. When two ShippingEstimator instances render together
  // (e.g., bundle-builder's mobile + desktop), an effect-based approach
  // triggered the hidden instance's invalidation right after the visible
  // one resolved a new address, wiping shippingResult immediately.

  // Clear province when country changes and new country has no provinces.
  // Invalidate any existing resolved result so stale rate can't win the CTA.
  const handleCountryChange = (code: string) => {
    setCountry(code);
    const found = countries.find(c => c.code === code);
    if (!found?.provinces || found.provinces.length === 0) {
      setProvince("");
    }
    if (result && code !== result.address.country) onInvalidated?.(null);
  };

  const handleProvinceChange = (code: string) => {
    setProvince(code);
    if (result && code !== result.address.province) onInvalidated?.(null);
  };

  const handlePinChange = (val: string) => {
    setPin(val);
    if (result && val !== result.address.postalCode) onInvalidated?.(null);
  };

  // Lookup display name from code
  const countryName = (code: string) => countries.find(c => c.code === code)?.name || code;
  const provinceName = (code: string) => provinces.find(p => p.code === code)?.name || code;

  useEffect(() => {
    if (forceOpen && visible) {
      setOpen(true);
      setPulsing(true);
      onForceConsumed?.();

      // Auto-focus sequence: scroll the estimator into view, then focus the
      // first empty field so the user's cursor lands exactly where they need
      // to act. `preventScroll` on focus avoids a second jump layered on top
      // of our smooth scroll. Deferred one frame so `setOpen(true)` has a
      // chance to render the form (the inputs only exist once open === true).
      requestAnimationFrame(() => {
        containerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        // A short delay lets the smooth scroll begin before focus fires;
        // on mobile this prevents the soft-keyboard popping before the
        // estimator is visible.
        setTimeout(() => {
          if (!country && countrySelectRef.current) {
            countrySelectRef.current.focus({ preventScroll: true });
          } else if (pinInputRef.current) {
            pinInputRef.current.focus({ preventScroll: true });
          }
        }, 250);
      });

      const t = setTimeout(() => setPulsing(false), 2000);
      return () => clearTimeout(t);
    }
  }, [forceOpen]);

  // Sync local address fields to the resolved `result` whenever it arrives
  // from outside (e.g., another ShippingEstimator instance mounted on the
  // same page resolved a rate). Without this, the inactive instance's stale
  // cookie-backed local state diverges from `result.address` and the
  // invalidation effect below incorrectly fires `onInvalidated(null)`,
  // wiping the resolved shippingResult immediately after it was set.
  // Safe because it only fires when the resolved address differs from the
  // estimator's current local state, and never modifies state during the
  // user's active typing session (user edits clear `result` first via the
  // invalidation effect, after which `if (!result) return` short-circuits).
  useEffect(() => {
    if (!result) return;
    const addr = result.address;
    if (country !== addr.country) setCountry(addr.country);
    if (province !== addr.province) setProvince(addr.province);
    if (pin !== addr.postalCode) setPin(addr.postalCode);
  }, [result?.address?.country, result?.address?.province, result?.address?.postalCode]);

  // Invalidation is now driven by the input change handlers (handlePin/
  // handleCountry/handleProvinceChange) so only the actively-edited estimator
  // fires it. An effect-based approach would also fire on the inactive
  // estimator whose local state hasn't caught up to a newly-resolved result.

  // Auto-fetch whenever the address is usable AND the request signature has
  // changed since the last fetch. Covers two cases:
  //   1. Mount with cookies already populated (sig is null, address ready)
  //   2. Upstream form state changed (payment method, schedule, duration,
  //      variant, quantity, bundle composition…) — refetch so the resolved
  //      rate + tax reflect the new payload.
  //
  // Sig is rebuilt on each render from the requestParams fields that actually
  // affect the server response. Address fields are excluded — address changes
  // are user-initiated via Get Rates.
  const lastFetchSigRef = useRef<string | null>(null);

  // Extract requestParams keys that matter server-side. Stable JSON ensures
  // deep comparison works for selectedProducts / bundleConfig / planDiscount.
  // Address fields (country / province / pin) are deliberately excluded —
  // address changes are user-initiated via Get Rates, not auto-triggered.
  const requestSignature = useMemo(() => {
    if (!shippingConfig) return null;
    return JSON.stringify({
      type: shippingConfig.type,
      paymentMethod: requestParams?.paymentMethod ?? null,
      optionCode: requestParams?.optionCode ?? null,
      duration: requestParams?.duration ?? null,
      quantity: requestParams?.quantity ?? null,
      variantId: requestParams?.variantId ?? null,
      subscribeCode: requestParams?.subscribeCode ?? null,
      bundleCode: requestParams?.bundleCode ?? null,
      selectedProducts: requestParams?.selectedProducts ?? null,
      bundleConfig: requestParams?.bundleConfig ?? null,
      planDiscount: requestParams?.planDiscount ?? null,
    });
  }, [shippingConfig, requestParams]);

  useEffect(() => {
    if (!visible) { return; }
    if (!shippingConfig) { return; }
    if (requestSignature === null) { return; }
    if (requestSignature === lastFetchSigRef.current) { return; }

    const type = shippingConfig.type;
    const hasCountry = !!country;

    // Mode-specific readiness:
    //   free   — country + province-when-available (tax estimate needs both
    //            so draftOrderCalculate can compute a jurisdiction; default-
    //            province effect seeds province for first-visit customers so
    //            this gate only blocks momentarily)
    //   static — only the address fields the rates actually key on (formReady).
    //            Flat / value-only rates need none and resolve immediately.
    let ready = false;
    if (type === "free") {
      const countryProvinces = countries.find(c => c.code === country)?.provinces || [];
      ready = hasCountry && (countryProvinces.length === 0 || !!province);
    } else if (type === "static") {
      ready = formReady;
    }

    if (!ready) { return; }

    // Mark sig as attempted BEFORE fetch to avoid retry loops if the fetch
    // errors — user can still open the form and click Get Rates manually.
    lastFetchSigRef.current = requestSignature;
    handleGetRates();
  }, [visible, shippingConfig, requestSignature, country, province, pin, requestParams, countries, formReady]);

  if (!visible) return null;
  const resolved = !!result;

  const formatRate = (cents: number) => {
    return widgetFormatPrice(cents, moneyFormat, shopCurrency);
  };

  // Persist the chosen address + rate and stop pulsing. The form never
  // auto-collapses; the user opens/closes it via the header chevron.
  const resolveWithRate = (rate: any, tax: any) => {
    setCookie("sb_ship_country", country);
    setCookie("sb_ship_province", province);
    setCookie("sb_ship_pin", pin);

    onResolved({
      rate,
      address: { country, province, postalCode: pin },
      estimatedTax: tax || null,
    });

    setPulsing(false);
  };

  // Tax fetch used by the Free + Static branches. Skipped entirely on
  // tax-inclusive shops: the
  // variant price already contains tax, so the cart transform never adds it to
  // the dummy line (run.ts gates the dummy price on _sb_ship.tincl), and the
  // webhook processor derives per-delivery tax from the order's real tax_lines
  // when _sb_tax_per_delivery is absent (subscription-processor.ts). Fetching it
  // there would only add on-load latency for a number that's never used.
  const fetchTaxIfNeeded = async (): Promise<any> => {
    if (taxesIncluded) return null;
    if (!requestParams) {
      return null;
    }
    const payload = { ...requestParams, country, province, postalCode: pin };
    try {
      const resp = await fetchTaxEstimate(payload);
      return resp.success ? resp.estimatedTax : null;
    } catch (e) {
      return null;
    }
  };

  const handleGetRates = async () => {
    const config = shippingConfig || {};

    // Free mode bypasses the "must select country" gate — the rate is $0
    // regardless of address, and tax fetch silently no-ops without cookies.
    if (config.type !== "free" && !country) {
      setError("Please select a country");
      return;
    }

    // Unified loading lifecycle so the header spinner shows for every async
    // calculation — static rate + tax estimate, free + tax.
    setLoading(true);
    setError(null);

    try {
      // Free shipping — rate itself is $0, but products may still be taxable.
      // On tax-excluded shops we run a server tax estimate so a Tax line
      // can show in the summary.
      if (config.type === "free") {
        const freeRate = { service_name: "Free Shipping", total_price: "0", rate_type: "free" };
        setRates([freeRate]);
        setSelectedRateIdx(0);
        const freeTax = await fetchTaxIfNeeded();
        resolveWithRate(freeRate, freeTax);
        return;
      }

      // Static — resolve locally via matchStaticRate, no shipping API call.
      // Tax still comes from the server on tax-excluded shops.
      if (config.type === "static") {
        const match = matchStaticRate(
          config.static_rates ?? [],
          { country, province, postalCode: pin },
          perDeliveryValue,
        );

        if ("rate" in match) {
          const priceCents = Math.round(match.rate.price * 100);
          // Prepaid rate cards show the accumulated total across all deliveries;
          // PAYG cards show per-delivery — multiply by duration for prepaid.
          const duration = requestParams?.duration || 1;
          const isPrepaid = requestParams?.paymentMethod === "prepaid";
          const totalCents = isPrepaid ? priceCents * duration : priceCents;
          const staticRate = {
            service_name: match.rate.name,
            total_price: String(totalCents),
            per_delivery_price: String(priceCents),
            rate_type: "static",
          };
          setRates([staticRate]);
          setSelectedRateIdx(0);
          const staticTax = await fetchTaxIfNeeded();
          resolveWithRate(staticRate, staticTax);
        } else {
          setRates([]);
          let msg: string;
          if (match.reason === "location") {
            msg = "We don't ship to this location.";
          } else if (match.reason === "min") {
            msg = `Shipping requires a subscription value of at least ${match.threshold} ${shopCurrency} per delivery.`;
          } else {
            msg = `Your per-delivery value exceeds our shipping cap of ${match.threshold} ${shopCurrency}.`;
          }
          setError(msg);
          onInvalidated?.(msg);
        }
        return;
      }

    } finally {
      setLoading(false);
    }
  };

  const handleRateClick = (idx: number) => {
    setSelectedRateIdx(idx);
    // Re-resolve with the newly picked rate. No auto-collapse — the user
    // closes the form manually via the header.
    resolveWithRate(rates[idx], fetchedTax);
  };

  // Header display text — "<Province|Country>-<ZIP> · <Rate price>".
  // Location uses province when available, country as fallback; price uses
  // FREE for $0 rates, formatted money otherwise.
  const resolvedDisplay = (() => {
    if (!resolved) return "";
    const addr = result.address;
    const locationName = addr?.province
      ? provinceName(addr.province)
      : countryName(addr?.country || country);
    const locationPart = addr?.postalCode
      ? `${locationName}-${addr.postalCode}`
      : locationName;
    // Use per_delivery_price so static + free render apples-to-apples;
    // static's total_price equals its per-delivery price. Fall back to
    // total_price for free mode where per_delivery_price isn't set.
    const rate = result.rate;
    const perDeliveryCents = rate
      ? parseInt(rate.per_delivery_price ?? rate.total_price) || 0
      : 0;
    const pricePart = !rate
      ? "Shipping estimated"
      : rate.rate_type === "free" || perDeliveryCents === 0
        ? "Free shipping"
        : `${formatRate(perDeliveryCents)}/delivery`;
    // Free mode: when we don't have a meaningful location (address never
    // collected), drop the location part entirely so the header reads a
    // clean "Free shipping" instead of a stray "Country · Free shipping".
    if (rate?.rate_type === "free" && !addr?.postalCode) {
      return pricePart;
    }
    return `${locationPart} · ${pricePart}`;
  })();

  // Free mode renders as a static banner — no toggle, no form, no rate
  // picker. Tax fetch (for tax-excluded shops) still runs via the auto-fetch
  // effect using cookied address when available.
  if (shippingConfig?.type === "free") {
    return (
      <div ref={containerRef} className={styles.container}>
        <div className={styles.header} style={{ cursor: "default" }}>
          <span>📍</span>
          <span className={`${styles.headerText} ${styles.headerResolved}`}>
            {resolved ? resolvedDisplay : "Free shipping"}
          </span>
          {loading && <span className={styles.headerSpinner} aria-label="Calculating" />}
        </div>
      </div>
    );
  }

  // No-field Static mode: the rates are flat or value-only, so no address is
  // needed and the form auto-resolves. Render a read-only banner like Free
  // mode — the resolved price when the matcher returned a rate, or the value-
  // bound reason (min/max) when it couldn't (the path Free mode never hits).
  if (shippingConfig?.type === "static" && !addressFieldsNeeded) {
    const rate = result?.rate;
    const perDeliveryCents = rate ? parseInt(rate.per_delivery_price ?? rate.total_price) || 0 : 0;
    const bannerText = resolved
      ? perDeliveryCents === 0
        ? "Free shipping"
        : `Shipping: ${formatRate(perDeliveryCents)}/delivery`
      : error
        ? "Shipping unavailable"
        : "Calculating shipping…";
    return (
      <div ref={containerRef} className={styles.container}>
        <div className={styles.header} style={{ cursor: "default" }}>
          <span>📍</span>
          <span className={`${styles.headerText} ${resolved ? styles.headerResolved : styles.headerPending}`}>
            {bannerText}
          </span>
          {loading && <span className={styles.headerSpinner} aria-label="Calculating" />}
        </div>
        {error && <div className={styles.error}>{error}</div>}
      </div>
    );
  }

  return (
    <div ref={containerRef} className={`${styles.container} ${pulsing && !resolved ? styles.containerPulse : ""}`}>
      <button className={styles.header} onClick={() => setOpen(v => !v)}>
        <span>📍</span>
        <span className={`${styles.headerText} ${resolved ? styles.headerResolved : pulsing ? styles.headerPulsing : styles.headerPending}`}>
          {resolved ? resolvedDisplay : "Add location for shipping & tax estimate"}
        </span>
        {!resolved && !loading && (
          <span className={`${styles.required} ${pulsing ? styles.requiredPulsing : styles.requiredNormal}`}>Required</span>
        )}
        {loading && <span className={styles.headerSpinner} aria-label="Calculating" />}
        <span className={styles.chevron}>{open ? "▲" : "▼"}</span>
      </button>

      {pulsing && !resolved && (
        <div className={styles.pulseHint}>↑ Add location to see final price and proceed</div>
      )}

      {open && (
        <div className={`${styles.form} ${pulsing ? styles.formPulsing : ""}`}>
          {/* Country dropdown — only when a rate scopes by states (country is
              read solely through the states map; ZIP matching ignores it). */}
          {(reqs.needsCountry || reqs.needsState) && (
            <select ref={countrySelectRef} className={styles.select} value={country} onChange={e => handleCountryChange(e.target.value)}>
              <option value="">Select Country</option>
              {countries.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
          )}

          {/* Province dropdown — only when a rate narrows to specific states and
              the selected country actually has provinces. */}
          {reqs.needsState && provinces.length > 0 && (
            <select
              className={`${styles.select} ${!province ? styles.selectPlaceholder : ""}`}
              value={province}
              onChange={e => handleProvinceChange(e.target.value)}
            >
              <option value="">Select State/Province</option>
              {provinces.map(p => <option key={p.code} value={p.code}>{p.name}</option>)}
            </select>
          )}

          <div className={styles.pinRow}>
            {/* ZIP input — only when a rate keys on zip_patterns. */}
            {reqs.needsZip && (
              <input
                ref={pinInputRef}
                className={styles.pinInput}
                placeholder="ZIP / Postal Code"
                value={pin}
                onChange={e => handlePinChange(e.target.value)}
              />
            )}
            {/* Get Rates lives outside the ZIP input so it still renders when ZIP
                is hidden; gated on only the fields the rates require. */}
            <button
              className={`${styles.ratesBtn} ${loading || !formReady ? styles.ratesBtnDisabled : ""}`}
              disabled={loading || !formReady}
              onClick={handleGetRates}
            >
              {loading ? "Calculating..." : "Get Rates"}
            </button>
          </div>

          {error && <div className={styles.error}>{error}</div>}

          {/* Rates list — shown after fetch */}
          {rates.length > 0 && (
            <div className={styles.ratesList}>
              {rates.map((rate, i) => {
                const price = rate.rate_type === "free" ? "FREE" : formatRate(parseInt(rate.total_price) || 0);
                const isSelected = i === selectedRateIdx;
                const isFree = rate.rate_type === "free";
                return (
                  <label
                    key={i}
                    onClick={() => handleRateClick(i)}
                    className={`${styles.rateRow} ${isSelected ? styles.rateRowSelected : ""}`}
                  >
                    <span className={`${styles.rateRadio} ${isSelected ? styles.rateRadioSelected : ""}`} />
                    <span className={`${styles.rateName} ${isSelected ? styles.rateNameSelected : ""}`}>
                      {rate.service_name || rate.name || "Shipping"}
                    </span>
                    <span className={`${styles.ratePrice} ${isFree ? styles.ratePriceFree : ""}`}>
                      {price}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
