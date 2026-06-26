// Portal API response types — shared between `client.ts` and consumer components.
// Keep additive only; extend these when endpoints gain fields.

// ---------- Orders ----------

export interface OrderLineItem {
  title: string;
  variantTitle: string | null;
  quantity: number;
  image: string | null;
  originalUnitPrice: string;  // shopMoney amount as string (keep as string to preserve precision)
  discountedUnitPrice: string;
  currencyCode: string;
}

export interface OrderAddress {
  name: string | null;
  address1: string | null;
  address2: string | null;
  city: string | null;
  province: string | null;
  country: string | null;
  zip: string | null;
}

export type OrderType = "Subscription" | "Bundle Subscription" | "One-time Bundle" | null;

export interface OrderListItem {
  id: string;                  // Numeric Shopify order ID as string, e.g. "12345" (GID built server-side when calling Admin)
  orderNumber: string;         // display name, e.g. "#1001"
  createdAt: string;           // ISO date
  financial: string | null;    // Shopify displayFinancialStatus (PAID, PENDING, REFUNDED, ...)
  fulfillment: string | null;  // Shopify displayFulfillmentStatus (FULFILLED, UNFULFILLED, ...)
  // Derived app-side:
  //   orderState — "cancelled" when order.cancelledAt is set, else null.
  //                Spec hides "open" and "closed" so those stay null.
  orderState: string | null;
  //   shipment   — latest fulfillment's displayStatus, lowercased.
  //                Examples: "in_transit", "out_for_delivery", "delivered".
  shipment: string | null;
  totalAmount: string;         // shopMoney amount
  currencyCode: string;
  products: OrderLineItem[];   // first 3 line items for list-card display
  // Derived server-side from Shopify order.tags + lineItem.customAttributes
  orderType: OrderType;                   // null when it's a normal non-subscription, non-bundle one-time order (hide pill)
  tags: string[];                         // derived descriptors: "Prepaid", "Mixed", "Auto"
  linkedSubscriptionId: string | null;    // numeric id of the linked detail record (subscription or bundle)
  linkedType: "subscription" | "bundle" | null; // which detail pool the id belongs to — routes the pill to /subscription/:id or /bundle/:id
}

export interface OrderSummary {
  subtotal: number;
  subtotalItems: number;
  shipping: number;
  tax: number;
  total: number;
  currency: string;
}

export interface OrderContactInfo {
  name: string;
  email: string;
}

export interface OrderPayment {
  method: string;
  amount: number;
  date: string;
}

export interface OrderDetail extends OrderListItem {
  products: OrderLineItem[];              // all line items (up to 50), flat
  subscriptionProducts: OrderLineItem[];  // lines flagged `_sb_subscription=true`
  onetimeProducts: OrderLineItem[];       // cart-sibling non-subscription lines
  shippingAddress: OrderAddress | null;
  billingAddress: OrderAddress | null;
  shippingMethod: string | null;          // e.g. "Standard Shipping" from Shopify shippingLine.title
  orderSummary: OrderSummary | null;      // null when Shopify returns no subtotal (rare)
  contactInfo: OrderContactInfo | null;   // customer name + email
  payment: OrderPayment | null;           // payment method + total charged + processed date
}

export interface OrdersListResponse {
  success: boolean;
  orders: OrderListItem[];
  pageInfo: {
    hasNextPage: boolean;
    endCursor: string | null;
  };
}

export interface OrderDetailResponse {
  success: boolean;
  order: OrderDetail;
}
