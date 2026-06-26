/**
 * Cart utilities — ported from extensions/stackback-widgets/assets/sb-shared-utils.js
 * Global add-to-cart pattern for the entire portal.
 */

export function gidToNumeric(gid: string): string {
  return String(gid).split("/").pop() || gid;
}

// Direct-checkout permalinks pass line properties as a single base64 blob in
// ?properties=. btoa() is Latin1-only and throws on non-ASCII (product titles in
// Hindi/Tamil/accented, the ₹ symbol, emoji). Encode UTF-8 bytes first — this is
// byte-identical to btoa() for ASCII and matches the UTF-8 base64 used
// server-side in app/utils/order-edit-cart.ts for the same ?properties= scheme.
function encodeCartProperties(properties: Record<string, string>): string {
  const utf8 = new TextEncoder().encode(JSON.stringify(properties));
  let binary = "";
  for (let i = 0; i < utf8.length; i++) binary += String.fromCharCode(utf8[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// ========== CART CONFIG ==========

const CartConfig = {
  sectionIds: [
    "cart-drawer", "cart-icon-bubble", "cart-notification", "cart-notification-button",
    "mini-cart", "cart-icon", "main-cart-items", "cart-live-region-text",
  ],
  countSelectors: [
    "[data-cart-count]", ".cart-count", ".cart-count-bubble", ".cart-item-count",
    ".js-cart-count", "#cart-icon-bubble", ".header__cart-count", ".site-header__cart-count",
    ".cart-link__count", "[data-cart-item-count]", ".CartCount",
  ],
  drawerTriggers: [
    { selector: "cart-drawer", method: "open" },
    { selector: "cart-notification", method: "open" },
    { selector: "#cart-drawer", method: "show" },
    { selector: ".mini-cart", method: "open" },
  ],
  drawerClickSelectors: [
    "[data-cart-toggle]", ".js-drawer-open-cart", '[aria-controls="cart-drawer"]',
    ".cart-icon-bubble", "#cart-icon", ".header__cart-link",
  ],
};

// ========== CORE CART FUNCTIONS ==========

export interface CartItem {
  id: number;
  quantity: number;
  properties?: Record<string, string>;
}

export async function addToCartFetch(items: CartItem[]): Promise<{ ok: boolean; data: any }> {
  const sectionIds = CartConfig.sectionIds.filter(id =>
    document.getElementById("shopify-section-" + id)
  );

  const res = await fetch("/cart/add.js", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Accept": "application/json" },
    body: JSON.stringify({ items, sections: sectionIds.join(",") }),
  });

  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

export async function fetchCart(): Promise<any> {
  const res = await fetch("/cart.js", { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Cart fetch failed: ${res.status}`);
  return res.json();
}

export function updateCartCountElements(count: number): void {
  CartConfig.countSelectors.forEach(selector => {
    document.querySelectorAll(selector).forEach(el => {
      el.textContent = String(count);
      if (count > 0) {
        (el as HTMLElement).style.display = "";
        el.removeAttribute("hidden");
      }
    });
  });
}

export function dispatchCartUpdateEvent(cart: any, sections: any, sourceId = "sb-portal"): void {
  document.dispatchEvent(new CustomEvent("cart:update", {
    bubbles: true,
    detail: {
      resource: cart,
      sourceId,
      data: { sections, itemCount: cart.item_count, source: sourceId },
    },
  }));
}

export function updateSectionHTML(sections: Record<string, string>): void {
  if (!sections || Object.keys(sections).length === 0) return;
  Object.keys(sections).forEach(sectionId => {
    const html = sections[sectionId];
    const sectionEl = document.getElementById("shopify-section-" + sectionId);
    if (sectionEl && html) {
      const temp = document.createElement("div");
      temp.innerHTML = html;
      const newContent = temp.querySelector(".shopify-section") || temp;
      sectionEl.innerHTML = newContent.innerHTML;
    }
  });
}

export function openCartDrawer(): void {
  for (const trigger of CartConfig.drawerTriggers) {
    const el = document.querySelector(trigger.selector) as any;
    if (el && typeof el[trigger.method] === "function") {
      el[trigger.method]();
      return;
    }
  }
  for (const selector of CartConfig.drawerClickSelectors) {
    const el = document.querySelector(selector) as HTMLElement;
    if (el) {
      el.click();
      return;
    }
  }
  document.dispatchEvent(new CustomEvent("cart:open"));
}

// ========== CART ITEM CLASSIFICATION ==========

/**
 * Classify a Shopify cart item by its line item properties.
 * Mirrors old portal: portal-cart-component.ts _getItemType (line 1250)
 */
export function classifyCartItem(item: any): {
  type: "delivery_edit" | "subscription_single" | "subscription_bundle" | "onetime_bundle" | "onetime_single";
  props: Record<string, string>;
} {
  const props = item.properties || {};

  // Order edits
  if (props._sb_edit || props._edit_source === "portal") {
    return { type: "delivery_edit", props };
  }

  // Parse _sb property for subscription/bundle info
  let sb: any = null;
  try { sb = props._sb ? JSON.parse(props._sb) : null; } catch {}

  if (sb?.po === "bundle") {
    // Check if it's a subscription bundle (has plan option code)
    if (sb?.pt === "subscription" || props._sb_plan_option_code) {
      return { type: "subscription_bundle", props };
    }
    return { type: "onetime_bundle", props };
  }

  if (sb?.pt === "subscription") {
    return { type: "subscription_single", props };
  }

  return { type: "onetime_single", props };
}

/**
 * Parse edit item cart properties into display format.
 * Mirrors old portal: portal-cart-component.ts _renderOrderEditsSection (line 1266)
 */
export function parseEditItemProperties(props: Record<string, string>): {
  subscriptionId: string;
  subscriptionType: string;
  deliveryIndex: number;
  updateIndex: number;
  totalCharge: number;
  swaps: Array<{ originalTitle: string; originalPrice: number; newTitle: string; newPrice: number; priceDiff: number }>;
  adds: Array<{ title: string; price: number; quantity: number }>;
  shipping?: { service: string; price: number; tax: number };
} {
  let sbEdit: any = null;
  try { sbEdit = props._sb_edit ? JSON.parse(props._sb_edit) : null; } catch {}

  const result: any = {
    subscriptionId: sbEdit?.sid || "",
    subscriptionType: sbEdit?.st || "subscription",
    deliveryIndex: parseInt(sbEdit?.di) || 0,
    updateIndex: parseInt(sbEdit?.ui) || 0,
    totalCharge: parseFloat(sbEdit?.tc) || 0,
    swaps: [],
    adds: [],
    shipping: undefined,
  };

  // Product swap
  if (props._product_swap) {
    try {
      const swap = JSON.parse(props._product_swap);
      result.swaps.push({
        originalTitle: swap.originalTitle || "",
        originalPrice: swap.originalPrice || 0,
        newTitle: swap.newTitle || "",
        newPrice: swap.newPrice || 0,
        priceDiff: (swap.newPrice || 0) - (swap.originalPrice || 0),
      });
    } catch {}
  }

  // Bundle swaps
  if (props._bundle_swaps) {
    try {
      const swaps = JSON.parse(props._bundle_swaps);
      Object.values(swaps).forEach((swap: any) => {
        result.swaps.push({
          originalTitle: swap.originalTitle || "",
          originalPrice: swap.originalPrice || 0,
          newTitle: swap.newTitle || "",
          newPrice: swap.newPrice || 0,
          priceDiff: (swap.newPrice || 0) - (swap.originalPrice || 0),
        });
      });
    } catch {}
  }

  // Additional products
  if (props._additional_products) {
    try {
      result.adds = JSON.parse(props._additional_products).map((p: any) => ({
        title: p.title || "",
        price: p.price || 0,
        quantity: p.quantity || 1,
      }));
    } catch {}
  }

  // Shipping
  if (props._sb_ship) {
    try {
      const ship = JSON.parse(props._sb_ship);
      result.shipping = {
        service: ship.svc || "",
        price: (ship.ppd || 0) / 100, // ppd is in cents
        tax: (ship.tpd || 0) / 100, // tpd is in cents
      };
    } catch {}
  }

  return result;
}

/**
 * Remove an order edit item from cart.
 * First clears the pending edit from the timeline DB, then removes from Shopify cart.
 * Mirrors old portal: portal-cart-component.ts _clearPendingEdit + removeItem
 */
export async function removeEditItem(item: any): Promise<void> {
  const props = item.properties || {};

  // Clear from DB first
  let sbEdit: any = null;
  try { sbEdit = props._sb_edit ? JSON.parse(props._sb_edit) : null; } catch {}

  if (sbEdit?.sid && sbEdit?.di !== undefined) {
    try {
      await fetch("/apps/stackback-portal/clear-pending-edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subscriptionId: sbEdit.sid,
          subscriptionType: sbEdit.st || "subscription",
          deliveryIndex: sbEdit.di,
          updateIndex: sbEdit.ui,
        }),
      });
    } catch (err) {
      console.error("[cart] Failed to clear pending edit:", err);
    }
  }

  // Then remove from cart
  await removeCartItem(item.key);
}

/**
 * Remove a regular item from Shopify cart.
 * POST /cart/change.js with quantity 0.
 */
export async function removeCartItem(key: string): Promise<any> {
  const res = await fetch("/cart/change.js", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ id: key, quantity: 0 }),
  });
  if (!res.ok) throw new Error(`Cart remove failed: ${res.status}`);
  return res.json();
}

/**
 * Update item quantity in Shopify cart.
 * POST /cart/change.js.
 */
export async function updateCartItemQuantity(key: string, qty: number): Promise<any> {
  const res = await fetch("/cart/change.js", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ id: key, quantity: qty }),
  });
  if (!res.ok) throw new Error(`Cart update failed: ${res.status}`);
  return res.json();
}

/**
 * Remove existing edit item from cart for a given subscription+delivery.
 * Prevents duplicates when re-editing the same delivery.
 * Mirrors old portal: portal-drawer-component.ts _removeExistingEditFromCart
 */
export async function removeExistingEditFromCart(subscriptionId: string, deliveryIndex: number): Promise<void> {
  try {
    const cart = await fetchCart();
    for (const item of (cart?.items || [])) {
      const props = item.properties || {};
      if (!props._sb_edit) continue;
      try {
        const sbEdit = JSON.parse(props._sb_edit);
        if (String(sbEdit.sid) === String(subscriptionId) && String(sbEdit.di) === String(deliveryIndex)) {
          await removeCartItem(item.key);
          return;
        }
      } catch {}
    }
  } catch (err) {
    console.error("[cart] Failed to remove existing edit:", err);
  }
}

/**
 * Build cart properties for an order edit item.
 * Mirrors old portal: portal-drawer-component.ts addAllChangesToCart lines 3075-3125
 */
export function buildEditCartProperties(editState: any, confirmResult: any): Record<string, string> {
  // Customer-visible Info / Swap / Added / Removed / Quantity attributes are
  // built server-side in /confirm-edit (mirroring the cart-permalink flow) and
  // returned as confirmResult.displayProperties. Spread them first so the
  // internal _sb_edit / _use_consolidated_pricing / _edit_source keys win on
  // any (impossible) collision.
  const properties: Record<string, string> = {
    ...(confirmResult?.displayProperties || {}),
    _sb_edit: JSON.stringify({
      sid: String(editState.subscriptionId),
      st: editState.subscriptionType || "subscription",
      di: String(editState.deliveryIndex),
      ui: String(confirmResult.updateIndex || 0),
      tc: (confirmResult.totalCharge || 0).toFixed(2),
      lt: "modified",
    }),
    _use_consolidated_pricing: String(confirmResult.useConsolidatedPricing || false),
    _edit_source: "portal",
  };

  if (editState.productSwap) {
    properties._product_swap = JSON.stringify({
      originalVariantId: editState.productSwap.originalVariantId,
      originalProductId: editState.productSwap.originalProductId,
      originalTitle: editState.productSwap.originalTitle,
      originalPrice: editState.productSwap.originalPrice,
      newVariantId: editState.productSwap.newVariantId,
      newProductId: editState.productSwap.newProductId,
      newTitle: editState.productSwap.newTitle,
      newPrice: editState.productSwap.newPrice,
    });
  }

  if (editState.bundleSwaps && Object.keys(editState.bundleSwaps).length > 0) {
    properties._bundle_swaps = JSON.stringify(editState.bundleSwaps);
  }

  if (editState.additionalProducts && editState.additionalProducts.length > 0) {
    properties._additional_products = JSON.stringify(
      editState.additionalProducts.map((p: any) => ({
        variantId: p.variantId, productId: p.productId,
        title: p.title, price: p.price, quantity: p.quantity,
      }))
    );
  }

  if (editState.shippingChange) {
    const shipDelta = (editState.shippingChange.newCost || 0) - (editState.shippingChange.originalCost || 0);
    const taxDelta = editState.taxChange
      ? (editState.taxChange.newAmount || 0) - (editState.taxChange.originalAmount || 0)
      : 0;

    const shipObj: any = {
      svc: editState.shippingChange.service || "",
      ppd: String(Math.round(shipDelta * 100)),
    };
    if (taxDelta !== 0) {
      shipObj.tpd = String(Math.round(taxDelta * 100));
    }
    properties._sb_ship = JSON.stringify(shipObj);
  }

  return properties;
}

// ========== WIDGET ADD TO CART (shared between block + drawer) ==========

import { buildSubscriptionCartProperties, buildBundleCartProperties, getShippingProperties } from "~/portal/utils/widget-utils";
import { BundlePricingCalculator } from "../../utils/bundle-pricing-calculator";

/**
 * Handle add-to-cart from PurchaseOptionsWidget.
 * Builds cart properties from CartData and adds to Shopify cart with quantity=1.
 * Shared by block-entry.tsx and PortalDrawerManager.tsx.
 *
 * Direct-checkout is opt-in per-call via `cartData.directCheckout: true`. Only the
 * theme-block mount sets this; portal drawers / bundle configurator / landing /
 * edits omit it and go through the normal cart-drawer flow.
 *
 * Mirrors old widget: purchase-options-widget-v2.js buildCartProperties + addToCart
 */
export async function handleWidgetCartAdd(cartData: any): Promise<{ ok: boolean; data: any }> {
  let properties: Record<string, string> = {};

  if (cartData.intent === "subscribe") {
    // Shipping is collected for both prepaid and PAYG now — pipe whatever
    // the estimator resolved into _sb_ship. Cart transform + subscription
    // processor read it uniformly downstream.
    const shippingProps = cartData.shippingResult
      ? getShippingProperties(cartData.shippingResult.rate, cartData.shippingResult.address, cartData.shippingResult.estimatedTax, cartData.taxesIncluded)
      : null;
    properties = buildSubscriptionCartProperties({
      subscribeCode: cartData.subscribeCode,
      optionCode: cartData.optionCode,
      paymentMethod: cartData.paymentMethod || "prepaid",
      variantId: cartData.variantId,
      variantPrice: cartData.variantPrice,
      productTitle: cartData.productTitle,
      variantTitle: cartData.variantTitle,
      quantity: cartData.quantity,
      customDeliveries: cartData.customDeliveries,
      planDuration: cartData.planDuration,
      shippingProps,
    });
  } else if (cartData.intent === "bundle") {
    console.log("[cart] bundle add — selectedProducts:", JSON.stringify(Object.entries(cartData.selectedProducts || {}).slice(0, 2)));
    const finalPrices = new BundlePricingCalculator({
      products: [],
      selectedProducts: {},
      bundleType: (cartData.bundleType || "fixed") as "fixed" | "mix_and_match",
      bundleConfig: cartData.bundleConfig,
      prebuiltMap: cartData.selectedProducts,
    }).calculate().perProductPrices;
    console.log("[cart] bundle add — finalPrices:", JSON.stringify(Object.entries(finalPrices).slice(0, 2)));
    console.log("[cart] bundle add — properties will have _selected_products:", JSON.stringify(Object.entries(finalPrices).length), "items");
    // Shipping attrs apply to subscription bundles in both prepaid + PAYG.
    // One-time bundles skip shipping (Shopify handles real variants natively).
    const isBundleSubscription = cartData.bundleMode === "subscribe";
    const shippingProps = (isBundleSubscription && cartData.shippingResult)
      ? getShippingProperties(cartData.shippingResult.rate, cartData.shippingResult.address, cartData.shippingResult.estimatedTax, cartData.taxesIncluded)
      : null;
    properties = buildBundleCartProperties({
      bundleCode: cartData.bundleCode,
      selectedProducts: cartData.bundleType === "mix_and_match" ? finalPrices : undefined,
      fixedProducts: cartData.bundleType === "fixed" ? finalPrices : undefined,
      optionCode: cartData.bundleMode === "subscribe" ? cartData.optionCode : null,
      paymentMethod: cartData.bundleMode === "subscribe" ? cartData.paymentMethod : undefined,
      customDeliveries: cartData.customDeliveries,
      planDuration: cartData.planDuration,
      isCustomerChoice: cartData.isCustomerChoice === true,
      shippingProps,
    });
  }

  // Custom-checkout adapter — BUNDLE (theme-block PDP only): unlike single-product
  // (one baked-price line), a bundle has FULL-PRICE dummy variants (one per member)
  // + a separate Shopify discount. Add one dummy line per selected member, then push
  // any code-method discount to the cart (automatic discounts self-apply). The
  // primary line carries the full Cart-Transform-equivalent attribute set.
  if (cartData.customCheckoutMode && cartData.intent === "bundle" && cartData.bundleDummyProductId && cartData.customCheckoutActive !== false) {
    // One-time bundles put the REAL product variant on the cart line (real images /
    // links / inventory); subscription bundles keep the full-price dummy variant.
    // The webhook reads the line's variant_id directly for one-time, so this is safe
    // (see webhooks.app.orders-create.tsx saveOneTimeBundleOrder). The re-scoped
    // bundle discount (bundle-discount.server.ts) targets the real variants.
    const isOneTimeBundle = cartData.bundleMode !== "subscribe";
    const members = (cartData.bundleMembers || []).filter((m: any) => (isOneTimeBundle ? m.variantId : m.dummyVariantId));
    if (members.length > 0) {
      // Discounted per-member prices (same calc as the non-custom path above) for the
      // primary line's _selected_products — so the order reconstructs identically.
      const calc = new BundlePricingCalculator({
        products: [],
        selectedProducts: {},
        bundleType: (cartData.bundleType || "fixed") as "fixed" | "mix_and_match",
        bundleConfig: cartData.bundleConfig,
        prebuiltMap: cartData.selectedProducts,
      }).calculate();
      const finalPrices = calc.perProductPrices;

      // Per-delivery shipping for the timeline: the bundle subscribe path already packed
      // the selected static rate into properties._sb_ship (buildBundleCartProperties).
      // There's no Cart Transform in custom checkout, so emit _sb_shipping_per_delivery /
      // _sb_shipping_service on the primary line ourselves (mirrors the single path).
      let sbShip: any = {};
      try { sbShip = JSON.parse((properties as any)._sb_ship || "{}"); } catch {}

      console.log("[CC-BUNDLE][prepaid-qty]", {
        bundleMode: cartData.bundleMode,
        paymentMethod: cartData.paymentMethod,
        customDeliveries: cartData.customDeliveries,
        planDuration: cartData.planDuration,
        resolvedDuration: Number(cartData.customDeliveries || cartData.planDuration || 1),
        members: members.map((m: any) => ({
          dummyVariantId: m.dummyVariantId,
          memberQuantity: m.quantity,
          lineQty: perDeliveryUnits(m, cartData),
        })),
      });

      // Subscription frequency line goes on EVERY cart line (each member + shipping);
      // the primary line gets it inside buildCustomCheckoutBundleLineAttributes.
      const infoLine = buildCustomCheckoutInfoLine(cartData);
      const lines: CartItem[] = members.map((m: any, i: number) => ({
        id: parseInt(gidToNumeric(String(isOneTimeBundle ? m.variantId : m.dummyVariantId))),
        quantity: perDeliveryUnits(m, cartData),
        properties: i === 0
          ? buildCustomCheckoutBundleLineAttributes(cartData, finalPrices, sbShip)
          : { _sb_bundle_member: "true", _bundle_code: String(cartData.bundleCode ?? ""), ...infoLine },
      }));

      // Static shipping (subscription bundles only): one sb-cc-shipping unit per delivery
      // (prepaid) / one (PAYG). Priced per delivery; not discounted.
      if (cartData.shippingVariantId && cartData.bundleMode === "subscribe") {
        const isPrepaidBundle = (cartData.paymentMethod || "prepaid") === "prepaid";
        const bundleDeliveries = isPrepaidBundle ? Number(cartData.customDeliveries || cartData.planDuration || 1) : 1;
        lines.push({
          id: parseInt(gidToNumeric(String(cartData.shippingVariantId))),
          quantity: bundleDeliveries > 0 ? bundleDeliveries : 1,
          properties: { _sb_shipping_line: "true", _bundle_code: String(cartData.bundleCode ?? ""), ...infoLine },
        });
      }

      const result = await addToCartFetch(lines);

      // Push the discount code(s). Generally exactly ONE — Shopify won't stack two
      // product discounts on the same line — so for a subscription the per-option code
      // already BAKES IN the bundle discount and stands alone; one-time pushes the
      // bundle code. EXCEPTION: a Buy X Get Y bundle can't be flattened into one code,
      // so a BxGy subscription pushes BOTH the BxGy bundle code and a separate sub %
      // code and relies on Shopify stacking them (experimental — see plan/test).
      // Tiered records carry one code per quantity tier: resolve the qualifying tier's
      // INDEX from the bundle's pricing tiers (the option record stores the COMBINED
      // value, so it can't be matched by value — only by position, which both records
      // share with bundleConfig.tiers).
      const cfgUsableTiers = ((cartData.bundleConfig?.tiers as any[]) || [])
        .filter((t: any) => Number(t?.discount_value ?? 0) > 0);
      const at = calc.applicableTier;
      const tierIndex = at
        ? cfgUsableTiers.findIndex((t: any) =>
            Number(t.min_quantity) === Number(at.min_quantity) &&
            Number(t.discount_value) === Number(at.discount_value) &&
            String(t.discount_type) === String(at.discount_type),
          )
        : -1;

      const isSub = cartData.bundleMode === "subscribe";
      const isBxgy = cartData.bundleConfig?.pricing_type === "buy_x_get_y";
      const bundleCode = pickDiscountCode(cartData.bundleDiscount, tierIndex);
      const subCode = isSub ? pickDiscountCode(cartData.optionDiscount, tierIndex) : null;

      let codes: string[];
      if (isBxgy) {
        // Subscription discounts can't be adapted for Buy X Get Y (a % doesn't stack
        // with the BxGy discount). Only the bundle's Buy X Get Y discount applies —
        // for one-time AND subscription. Ignore any stale per-option record.
        codes = bundleCode ? [bundleCode] : [];
      } else if (isSub && subCode) {
        codes = [subCode];          // combined per-option code already includes the bundle
      } else {
        codes = bundleCode ? [bundleCode] : [];   // one-time → bundle code
      }
      if (codes.length && result.ok) await applyCartDiscountCodes(codes);

      if (cartData.directCheckout) {
        window.location.href = "/checkout";
        return { ok: true, data: {} };
      }
      if (result.ok) {
        try {
          const cart = await fetchCart();
          updateCartCountElements(cart.item_count);
          dispatchCartUpdateEvent(cart, result.data.sections || {});
          updateSectionHTML(result.data.sections || {});
          openCartDrawer();
        } catch (e) {
          console.error("[cart] bundle custom-checkout post-add update failed:", e);
        }
      }
      return result;
    }
  }

  // Custom-checkout adapter (theme-block PDP only): add the FULL-PRICE dummy variant
  // for the selected source variant, then push the selected plan option's subscription
  // discount CODE (full-price model — the code applies the discount, not a baked price).
  // The line carries the full Cart-Transform attribute set so the order looks identical.
  if (cartData.customCheckoutMode && cartData.intent === "subscribe" && cartData.dummyVariantId && cartData.customCheckoutActive !== false) {
    let sbShip: any = {};
    try { sbShip = JSON.parse(properties._sb_ship || "{}"); } catch {}
    Object.assign(properties, buildCustomCheckoutLineAttributes(cartData, sbShip));

    // Cart line qty = total UNITS of the full-price dummy variant.
    // PAYG → one delivery's units (perDeliveryQty); prepaid → deliveries × perDeliveryQty.
    const perDeliveryQty = Number(cartData.quantity) > 0 ? Number(cartData.quantity) : 1;
    let deliveries = 1;
    try {
      const sb = JSON.parse(properties._sb || "{}");
      if ((cartData.paymentMethod === "prepaid" || sb.pay === "prepaid") && sb.cd) {
        const n = parseInt(String(sb.cd), 10);
        if (Number.isFinite(n) && n > 0) deliveries = n;
      }
    } catch {}
    const lineQty = deliveries * perDeliveryQty;

    const numericId = parseInt(gidToNumeric(String(cartData.dummyVariantId)));
    const code = cartData.optionDiscountCode || null;

    // Lines: the full-price dummy product + (static shipping) the shared sb-cc-shipping
    // variant priced per delivery — one unit per delivery (prepaid) / one (PAYG). The
    // shipping line is NOT discounted (the option code targets the dummy product only).
    const lines: CartItem[] = [{ id: numericId, quantity: lineQty, properties }];
    if (cartData.shippingVariantId) {
      lines.push({
        id: parseInt(gidToNumeric(String(cartData.shippingVariantId))),
        quantity: deliveries,
        properties: { _sb_shipping_line: "true", ...buildCustomCheckoutInfoLine(cartData) },
      });
    }

    const result = await addToCartFetch(lines);
    if (code && result.ok) await applyCartDiscountCodes([code]);

    if (cartData.directCheckout) {
      if (result.ok) window.location.href = "/checkout";
      return result;
    }
    if (result.ok) {
      try {
        const cart = await fetchCart();
        updateCartCountElements(cart.item_count);
        dispatchCartUpdateEvent(cart, result.data.sections || {});
        updateSectionHTML(result.data.sections || {});
        openCartDrawer();
      } catch (e) {
        console.error("[cart] subscription custom-checkout post-add update failed:", e);
      }
    }
    return result;
  }

  // Direct checkout: build cart permalink and redirect (bypasses theme JS entirely).
  // Opt-in per call via cartData.directCheckout — set only by the theme-block widget mount.
  if (cartData.directCheckout) {
    const numericId = typeof cartData.variantId === "string"
      ? parseInt(gidToNumeric(cartData.variantId)) : cartData.variantId;
    const encoded = encodeCartProperties(properties);
    window.location.href = `/cart/${numericId}:1?properties=${encoded}`;
    return { ok: true, data: {} };
  }

  return addToCart(cartData.variantId, 1, properties, { directCheckout: cartData.directCheckout });
}

/**
 * Customer-facing subscription frequency line ("Every N <unit> for D deliveries").
 * In custom checkout every member + the shipping rate is its OWN cart line, so this
 * goes on EVERY line of a subscription add — not just the primary. Returns {} when
 * there's no plan frequency (one-time), making it a safe spread on any line.
 * Mirrors buildSubscriptionInfo in extensions/subscribe-transform/src/run.ts:180.
 */
function buildCustomCheckoutInfoLine(cartData: any): Record<string, string> {
  const pf = cartData.planFreq;
  if (!pf) return {};
  const unit = pf.unit || "month";
  const value = pf.value || 1;
  const duration = Number(cartData.customDeliveries || cartData.planDuration || 1);
  const unitPlural = value > 1 && !String(unit).endsWith("s") ? `${unit}s` : unit;
  return { Info: `Every ${value} ${unitPlural} for ${duration} deliveries` };
}

/**
 * Build the line-item attributes for a SINGLE-product custom-checkout subscription —
 * functional keys + the shipping/tax display lines — on the dummy line.
 *
 * NOTE: unlike the Cart Transform single consolidated line, custom checkout does NOT
 * emit the `Contains` / per-product breakdown here (each product is its own real cart
 * line, so the breakdown would be redundant). The `Info` line is added per-line by the
 * caller via buildCustomCheckoutInfoLine. `sbShip` = parsed _sb_ship ({ svc, ppd, tpd }
 * in cents).
 */
function buildCustomCheckoutLineAttributes(cartData: any, sbShip: any): Record<string, string> {
  const attrs: Record<string, string> = {};
  const currency = cartData.currency || "";
  const qty = Number(cartData.quantity ?? 1);                       // per-delivery product qty
  const duration = Number(cartData.customDeliveries || cartData.planDuration || 1);

  attrs._sb_custom_checkout = "true";                               // our marker (webhook routing)
  attrs._sb_subscription = "true";
  attrs._payment_method = String(cartData.paymentMethod || "prepaid");
  attrs._plan_option_code = String(cartData.optionCode ?? "");
  attrs._original_price = String(cartData.variantPrice ?? "");
  if (qty > 1) attrs._sb_qty = String(qty);
  if (cartData.isCustomerChoice) attrs._custom_deliveries = String(duration);

  // Info line — added here for the primary line; the caller also spreads it onto the
  // shipping line so every custom-checkout line carries the frequency.
  Object.assign(attrs, buildCustomCheckoutInfoLine(cartData));

  // Source variant GID (normalized).
  const rawVid = String(cartData.variantId ?? "");
  attrs._original_variant_id = rawVid.startsWith("gid://") ? rawVid : `gid://shopify/ProductVariant/${rawVid}`;

  if (cartData.planTitle) attrs._sb_plan_title = String(cartData.planTitle);

  // No Contains / product breakdown in custom checkout — the product is its own cart line.

  // Shipping + tax (mirror buildShippingAttrs; ppd/tpd already in cents).
  const ppd = Number(sbShip?.ppd || 0);
  const tpd = Number(sbShip?.tpd || 0);
  if (ppd > 0) {
    attrs._sb_shipping_per_delivery = String(ppd);
    attrs["Includes Shipping per delivery"] = `${currency} ${(ppd / 100).toFixed(2)}`;
  }
  if (sbShip?.svc) attrs._sb_shipping_service = String(sbShip.svc);
  if (tpd > 0) {
    attrs._sb_tax_per_delivery = String(tpd);
    attrs["Includes Tax"] = `${currency} ${(tpd / 100).toFixed(2)}`;
  }

  return attrs;
}

/**
 * Cart line quantity for one bundle member's full-price dummy variant.
 * Per-delivery units = member.quantity; a prepaid subscription bundle multiplies
 * by the delivery count (same prepaid×deliveries rule as single-product). PAYG and
 * one-time stay at one delivery's units.
 */
function perDeliveryUnits(member: any, cartData: any): number {
  const perDelivery = Number(member.quantity) > 0 ? Number(member.quantity) : 1;
  const isSubscription = cartData.bundleMode === "subscribe";
  const isPrepaid = (cartData.paymentMethod || "prepaid") === "prepaid";
  if (isSubscription && isPrepaid) {
    const duration = Number(cartData.customDeliveries || cartData.planDuration || 1);
    if (duration > 0) return perDelivery * duration;
  }
  return perDelivery;
}

/**
 * Resolve the single discount code to push for a custom-checkout bundle discount
 * record (bundle-level OR per-option). Tiered records carry one code per quantity
 * tier — pick by `tierIndex` (the qualifying tier's position in bundleConfig.tiers;
 * both records are created in that same usable-tier order). Flat records carry one
 * top-level code. Returns null when nothing qualifies.
 */
function pickDiscountCode(record: any, tierIndex: number): string | null {
  if (!record) return null;
  if (record.type === "tiered" && Array.isArray(record.tiers)) {
    if (tierIndex < 0) return null;
    const t = record.tiers[tierIndex];
    return t?.code ? String(t.code) : null;
  }
  if (record.method === "code" && record.code) return String(record.code);
  return null;
}

/**
 * Push a discount code onto the Shopify cart via /cart/update.js. Custom-checkout
 * bundles push exactly ONE product-discount code (Shopify won't stack two on the
 * same line). Best-effort — automatic discounts need no call.
 */
async function applyCartDiscountCodes(codes: string[]): Promise<void> {
  if (!codes.length) return;
  try {
    await fetch("/cart/update.js", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ discount: codes.join(",") }),
    });
  } catch (e) {
    console.error("[cart] applyCartDiscountCodes failed:", e);
  }
}

/**
 * Build the PRIMARY bundle line's attributes for custom checkout — the full
 * Cart-Transform-equivalent set the order webhook reads (authority:
 * subscription-processor.ts detectSubscriptionItems). `finalPrices` is the
 * BundlePricingCalculator's perProductPrices ([qty, discountedPrice, title,
 * variantTitle]); it becomes _selected_products so the order reconstructs with the
 * discounted per-member prices, matching the non-custom Cart-Transform output.
 *
 * NOTE: custom checkout does NOT emit the `Contains` / per-member breakdown (each
 * member is its own real cart line, so it would be redundant). The `Info` frequency
 * line is added per-line by the caller via buildCustomCheckoutInfoLine. `sbShip` =
 * parsed _sb_ship ({ svc, ppd } in cents) — the per-delivery shipping the timeline
 * reads (no Cart Transform runs to expand it in custom checkout).
 */
function buildCustomCheckoutBundleLineAttributes(
  cartData: any,
  finalPrices: Record<string, [number, number, string, string]>,
  sbShip: any,
): Record<string, string> {
  const attrs: Record<string, string> = {};
  const isSubscription = cartData.bundleMode === "subscribe";
  const duration = Number(cartData.customDeliveries || cartData.planDuration || 1);

  attrs._sb_custom_checkout = "true";                          // our marker (webhook routing/bypass)
  attrs._sb_bundle = "true";
  attrs._bundle_code = String(cartData.bundleCode ?? "");
  attrs._selected_products = JSON.stringify(finalPrices);

  if (isSubscription) {
    attrs._payment_method = String(cartData.paymentMethod || "prepaid");
    attrs._bundle_plan_option = String(cartData.optionCode ?? "");
    attrs._bundle_duration = String(duration);
    // Info line — primary line; the caller also spreads it onto every member +
    // shipping line so each cart line carries the frequency.
    Object.assign(attrs, buildCustomCheckoutInfoLine(cartData));
    // Per-delivery shipping (mirror buildCustomCheckoutLineAttributes / buildShippingAttrs).
    // ppd already in cents. The order webhook reads these for timeline shippingCost /
    // shippingTitles (subscription-processor.ts:682/637).
    const ppd = Number(sbShip?.ppd || 0);
    if (ppd > 0) attrs._sb_shipping_per_delivery = String(ppd);
    if (sbShip?.svc) attrs._sb_shipping_service = String(sbShip.svc);
  } else {
    attrs._purchase_type = "one_time";
  }

  if (cartData.bundleTitle) attrs._sb_plan_title = String(cartData.bundleTitle);

  // No Contains / per-member breakdown in custom checkout — each member is its own cart line.

  return attrs;
}

// ========== HIGH-LEVEL ADD TO CART ==========

/**
 * Full add-to-cart flow: POST items → fetch cart → update badges → update sections → open drawer
 * This is the global pattern for ALL add-to-cart actions on the portal.
 */
export async function addToCart(
  variantId: string | number,
  quantity = 1,
  properties?: Record<string, string>,
  options?: { directCheckout?: boolean }
): Promise<{ ok: boolean; data: any }> {
  const numericId = typeof variantId === "string" ? parseInt(gidToNumeric(variantId)) : variantId;
  console.log(`[cart] addToCart: raw=${variantId}, numeric=${numericId}, qty=${quantity}, props=`, properties);
  const item: CartItem = { id: numericId, quantity };
  if (properties && Object.keys(properties).length > 0) {
    item.properties = properties;
  }

  // Direct checkout: cart permalink redirect (bypasses theme JS). Opt-in per call.
  if (options?.directCheckout && properties && Object.keys(properties).length > 0) {
    const encoded = encodeCartProperties(properties);
    window.location.href = `/cart/${numericId}:${quantity}?properties=${encoded}`;
    return { ok: true, data: {} };
  }

  const result = await addToCartFetch([item]);

  if (result.ok) {
    try {
      const cart = await fetchCart();
      updateCartCountElements(cart.item_count);
      dispatchCartUpdateEvent(cart, result.data.sections || {});
      updateSectionHTML(result.data.sections || {});
      openCartDrawer();
    } catch (e) {
      console.error("[cart] Post-add update failed:", e);
    }
  } else {
    console.error("[cart] Add to cart failed:", result.data);
  }

  return result;
}
