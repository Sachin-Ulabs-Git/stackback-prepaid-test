import { describe, it, expect } from 'vitest';
import { run } from './run';
import { FunctionRunResult } from '../generated/api';

const DUMMY_VARIANT = "gid://shopify/ProductVariant/99999999999999";
const REAL_VARIANT  = "gid://shopify/ProductVariant/44444444444444";
const BUNDLE_WRAPPER = "gid://shopify/ProductVariant/77777777777777";
const V1 = "gid://shopify/ProductVariant/11111111111111";
const V2 = "gid://shopify/ProductVariant/22222222222222";
const V3 = "gid://shopify/ProductVariant/33333333333333";

// ============ FIXTURE BUILDERS ============

function singleLine(overrides: {
  pay: 'prepaid' | 'pay_as_you_go';
  qty: number;
  price: number;
  selected?: Record<string, any> | null;
  cd?: number;
  plan_type?: boolean;
  planDuration?: number;
}) {
  const selected = overrides.selected === null
    ? null
    : overrides.selected ?? { [REAL_VARIANT]: [overrides.qty, overrides.price, "Protein", "Vanilla"] };

  return {
    id: "gid://shopify/CartLine/0",
    sb: {
      value: JSON.stringify({
        po: "single",
        pt: "subscription",
        pay: overrides.pay,
        oc: "sub001-1",
        ...(overrides.cd != null ? { cd: overrides.cd } : {}),
      })
    },
    sbShip: {
      value: JSON.stringify({ svc: "standard", ppd: 500, tpd: 250 })
    },
    sbEdit: null,
    selectedProducts: selected ? { value: JSON.stringify(selected) } : null,
    cost: { amountPerQuantity: { currencyCode: "USD" } },
    merchandise: {
      id: REAL_VARIANT,
      plansConfig: {
        value: JSON.stringify({
          purchase_options: {
            Subscriptions: {
              "sub001": {
                title: "Monthly Protein Plan",
                options: [
                  {
                    optionCode: "sub001",
                    planFreq: { unit: "month", value: 1 },
                    planDuration: overrides.planDuration ?? 6,
                    plan_type: overrides.plan_type ?? false,
                    discount: { type: "percentage", value: 10 }
                  }
                ]
              }
            }
          }
        })
      }
    }
  };
}

function bundleLine(overrides: {
  pt: 'subscription' | 'one_time';
  pay?: 'prepaid' | 'pay_as_you_go';
  bundle_type: 'fixed' | 'mix_and_match';
  products: Array<{ variantId: string; qty: number; price: number; title: string; variant: string }>;
  cd?: number;
}) {
  const selectedProducts: Record<string, any[]> = {};
  for (const p of overrides.products) {
    selectedProducts[p.variantId] = [p.qty, p.price, p.title, p.variant];
  }

  const sb: any = {
    po: "bundle",
    pt: overrides.pt,
    mc: "bundle001",
  };
  if (overrides.pt === 'subscription') {
    sb.pay = overrides.pay ?? "prepaid";
    sb.oc = "1";
    if (overrides.cd != null) sb.cd = overrides.cd;
  }

  return {
    id: "gid://shopify/CartLine/B",
    sb: { value: JSON.stringify(sb) },
    sbShip: overrides.pt === 'subscription'
      ? { value: JSON.stringify({ svc: "standard", ppd: 800, tpd: 300 }) }
      : null,
    sbEdit: null,
    selectedProducts: { value: JSON.stringify(selectedProducts) },
    cost: { amountPerQuantity: { currencyCode: "USD" } },
    merchandise: {
      id: BUNDLE_WRAPPER,
      plansConfig: {
        value: JSON.stringify({
          purchase_options: {
            Bundles: {
              "bundle001": {
                title: "Starter Wellness Bundle",
                bundle_type: overrides.bundle_type,
                bundle_config: { pricing_type: "sum_of_products" },
                payment_options: overrides.pt === 'subscription' ? [
                  {
                    optionCode: "1",
                    planFreq: { unit: "month", value: 1 },
                    planDuration: 3,
                    plan_type: false,
                    discount: { type: "percentage", value: 15 }
                  }
                ] : []
              }
            }
          }
        })
      }
    }
  };
}

function orderEditLine(overrides: {
  lt: 'original' | 'modified';
  sid: string;
  di: string;
  ui?: string;
  tc: string;
  ship?: { svc?: string; ppd?: number };
}) {
  return {
    id: "gid://shopify/CartLine/E",
    sb: null,
    sbShip: overrides.ship
      ? { value: JSON.stringify(overrides.ship) }
      : null,
    sbEdit: {
      value: JSON.stringify({
        sid: overrides.sid,
        st: "subscription",
        di: overrides.di,
        ui: overrides.ui ?? "0",
        lt: overrides.lt,
        tc: overrides.tc,
      })
    },
    selectedProducts: null,
    cost: { amountPerQuantity: { currencyCode: "USD" } },
    merchandise: {
      id: DUMMY_VARIANT,
      plansConfig: null,
    },
  };
}

const baseInput = (lines: any[]) => ({
  presentmentCurrencyRate: "1.0",
  cart: { lines },
  shop: { futureDeliveriesProduct: { value: DUMMY_VARIANT } }
});

const attrsToMap = (attrs: any[]) => Object.fromEntries(attrs.map((a: any) => [a.key, a.value]));

// ============ TESTS ============

describe('cart transform function', () => {
  it('returns no operations for empty cart', () => {
    const result = run({ cart: { lines: [] } });
    const expected: FunctionRunResult = { operations: [] };
    expect(result).toEqual(expected);
  });

  it('single with _selected_products missing → operations: []', () => {
    const result = run(baseInput([singleLine({ pay: 'prepaid', qty: 2, price: 25, selected: null })]));
    expect(result).toEqual({ operations: [] });
  });

  // ---- Single: prepaid (fixed plan) ----
  it('prepaid single — fixed plan → dummy qty=duration, full attribute set', () => {
    const result: any = run(baseInput([singleLine({ pay: 'prepaid', qty: 2, price: 25 })]));
    expect(result.operations).toHaveLength(1);
    const op = result.operations[0].lineExpand;
    expect(op.title).toBe("Monthly Protein Plan");

    const item = op.expandedCartItems[0];
    expect(item.merchandiseId).toBe(DUMMY_VARIANT);
    expect(item.quantity).toBe(6);
    expect(item.price.adjustment.fixedPricePerUnit.amount).toBe("52.50");

    const a = attrsToMap(item.attributes);
    expect(a._sb_subscription).toBe("true");
    expect(a._payment_method).toBe("prepaid");
    expect(a._plan_option_code).toBe("sub001-1");
    expect(a._original_price).toBe("25");
    expect(a._sb_qty).toBe("2");
    expect(a._custom_deliveries).toBeUndefined();
    expect(a.Info).toBe("Every 1 month for 6 deliveries");
    expect(a._original_variant_id).toBe(REAL_VARIANT);
    expect(a._sb_plan_title).toBe("Monthly Protein Plan");
    expect(a._sb_shipping_per_delivery).toBe("500");
    expect(a["Includes Shipping per delivery"]).toBe("USD 5.00");
    expect(a._sb_shipping_service).toBe("standard");
    expect(a._sb_tax_per_delivery).toBe("250");
    expect(a["Includes Tax"]).toBe("USD 2.50");
    expect(a.Contains).toBe("2 products");
    expect(a["  Protein - Vanilla"]).toBe("× 2 = USD 45.00");
  });

  // ---- Single: PAYG (flex plan) ----
  it('PAYG single — flex plan with cd → dummy qty=1, _custom_deliveries emitted', () => {
    const result: any = run(baseInput([singleLine({ pay: 'pay_as_you_go', qty: 1, price: 30, cd: 12, plan_type: true })]));
    expect(result.operations).toHaveLength(1);
    const item = result.operations[0].lineExpand.expandedCartItems[0];
    expect(item.merchandiseId).toBe(DUMMY_VARIANT);
    expect(item.quantity).toBe(1);
    // (30 * 0.9 * 1) + 5 + 2.50 = 27 + 7.50 = 34.50
    expect(item.price.adjustment.fixedPricePerUnit.amount).toBe("34.50");

    const a = attrsToMap(item.attributes);
    expect(a._payment_method).toBe("pay_as_you_go");
    expect(a._custom_deliveries).toBe("12");
    expect(a._sb_qty).toBeUndefined();
    expect(a.Info).toBe("Every 1 month for 12 deliveries");
  });

  // ---- Bundle: prepaid, fixed ----
  it('prepaid bundle — fixed, 3 products, 15% discount', () => {
    const products = [
      { variantId: V1, qty: 1, price: 12, title: "Vitamin C", variant: "60 caps" },
      { variantId: V2, qty: 2, price: 10, title: "Magnesium",  variant: "120 tabs" },
      { variantId: V3, qty: 1, price: 18, title: "Omega 3",   variant: "90 soft" },
    ];
    const result: any = run(baseInput([bundleLine({ pt: 'subscription', pay: 'prepaid', bundle_type: 'fixed', products })]));
    expect(result.operations).toHaveLength(1);
    const op = result.operations[0].lineExpand;
    expect(op.title).toBe("Starter Wellness Bundle");

    const item = op.expandedCartItems[0];
    expect(item.merchandiseId).toBe(DUMMY_VARIANT);
    expect(item.quantity).toBe(3); // duration
    // total = (12*1 + 10*2 + 18*1) = 50 → 50*0.85 = 42.50 → + 8 + 3 = 53.50
    expect(item.price.adjustment.fixedPricePerUnit.amount).toBe("53.50");

    const a = attrsToMap(item.attributes);
    expect(a._sb_subscription).toBe("true");
    expect(a._payment_method).toBe("prepaid");
    expect(a._bundle_code).toBe("bundle001");
    expect(a._bundle_plan_option).toBe("1");
    expect(a._bundle_duration).toBe("3");
    expect(a._selected_products).toBeUndefined(); // fixed does NOT emit
    expect(a.Contains).toBe("4 products"); // total qty
    expect(a["  Vitamin C - 60 caps"]).toBe("× 1 = USD 10.20");
    expect(a["  Magnesium - 120 tabs"]).toBe("× 2 = USD 17.00");
    expect(a["  Omega 3 - 90 soft"]).toBe("× 1 = USD 15.30");
    expect(a._sb_plan_title).toBe("Starter Wellness Bundle");
    expect(a._sb_shipping_per_delivery).toBe("800");
    expect(a._sb_tax_per_delivery).toBe("300");
  });

  // ---- Bundle: prepaid, mix_and_match ----
  it('prepaid bundle — mix_and_match → _selected_products emitted', () => {
    const products = [
      { variantId: V1, qty: 1, price: 20, title: "Granola",  variant: "Honey" },
      { variantId: V2, qty: 1, price: 10, title: "Trail Mix", variant: "Original" },
    ];
    const result: any = run(baseInput([bundleLine({ pt: 'subscription', pay: 'prepaid', bundle_type: 'mix_and_match', products })]));
    const item = result.operations[0].lineExpand.expandedCartItems[0];
    const a = attrsToMap(item.attributes);
    expect(a._selected_products).toBeDefined();
    // total = 30 * 0.85 = 25.50 → + 8 + 3 = 36.50
    expect(item.price.adjustment.fixedPricePerUnit.amount).toBe("36.50");
  });

  // ---- Bundle: PAYG, mix_and_match ----
  it('PAYG bundle — mix_and_match → dummy qty=1', () => {
    const products = [
      { variantId: V1, qty: 1, price: 20, title: "Granola",  variant: "Honey" },
      { variantId: V2, qty: 1, price: 10, title: "Trail Mix", variant: "Original" },
    ];
    const result: any = run(baseInput([bundleLine({ pt: 'subscription', pay: 'pay_as_you_go', bundle_type: 'mix_and_match', products })]));
    const item = result.operations[0].lineExpand.expandedCartItems[0];
    expect(item.quantity).toBe(1);
    expect(item.price.adjustment.fixedPricePerUnit.amount).toBe("36.50");
    const a = attrsToMap(item.attributes);
    expect(a._payment_method).toBe("pay_as_you_go");
    expect(a._selected_products).toBeDefined();
  });

  // ---- One-time bundle ----
  it('one-time bundle → N real-variant expanded items', () => {
    const products = [
      { variantId: V1, qty: 1, price: 18, title: "Candle",   variant: "Large" },
      { variantId: V2, qty: 2, price: 12, title: "Soap",     variant: "200g" },
      { variantId: V3, qty: 1, price: 8,  title: "Chocolate", variant: "70%" },
    ];
    const result: any = run(baseInput([bundleLine({ pt: 'one_time', bundle_type: 'mix_and_match', products })]));
    const op = result.operations[0].lineExpand;
    expect(op.expandedCartItems).toHaveLength(3);

    const c = op.expandedCartItems.find((i: any) => i.merchandiseId === V1);
    expect(c.quantity).toBe(1);
    expect(c.price.adjustment.fixedPricePerUnit.amount).toBe("18.00");

    const s = op.expandedCartItems.find((i: any) => i.merchandiseId === V2);
    expect(s.quantity).toBe(2);

    // Each item carries the same minimal one-time attrs
    const a = attrsToMap(c.attributes);
    expect(a._bundle_code).toBe("bundle001");
    expect(a._purchase_type).toBe("one_time");
    expect(a._selected_products).toBeDefined();
    expect(a._sb_subscription).toBeUndefined();
    expect(a._payment_method).toBeUndefined();
  });

  // ---- Order edit: original (PAYG payment) ----
  it('order edit lt=original → "Subscription Payment" + Info attribute', () => {
    const result: any = run(baseInput([orderEditLine({
      lt: 'original', sid: '42', di: '3', tc: '35.50',
      ship: { svc: "express", ppd: 700 },
    })]));
    const op = result.operations[0].lineExpand;
    expect(op.title).toBe("Subscription Payment");
    const item = op.expandedCartItems[0];
    expect(item.merchandiseId).toBe(DUMMY_VARIANT);
    expect(item.quantity).toBe(1);
    expect(item.price.adjustment.fixedPricePerUnit.amount).toBe("35.50");

    const a = attrsToMap(item.attributes);
    expect(a._sb_order_edit).toBe("true");
    expect(a._subscription_id).toBe("42");
    expect(a._delivery_index).toBe("3");
    expect(a._link_type).toBe("original");
    expect(a._total_charge).toBe("35.5");
    expect(a.Info).toBe("Order #3");
    expect(a._sb_shipping_service).toBe("express");
    expect(a._sb_shipping_per_delivery).toBe("700");
  });

  // ---- Order edit: modified ----
  it('order edit lt=modified → "Subscription Edit", no Info', () => {
    const result: any = run(baseInput([orderEditLine({ lt: 'modified', sid: '42', di: '3', ui: '2', tc: '12.00' })]));
    const op = result.operations[0].lineExpand;
    expect(op.title).toBe("Subscription Edit");
    const a = attrsToMap(op.expandedCartItems[0].attributes);
    expect(a._link_type).toBe("modified");
    expect(a._update_index).toBe("2");
    expect(a.Info).toBeUndefined();
    expect(a._sb_shipping_service).toBeUndefined();
  });
});
