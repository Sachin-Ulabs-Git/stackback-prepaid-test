import { db } from "../db.server";
import type { AdminApiContext } from "node_modules/@shopify/shopify-app-remix/dist/ts/server/clients";
import { unauthenticated } from "../shopify.server";
import { LoaderArgs, json } from "@remix-run/node";
// import { debitStoreCredit } from "../models/Subscribe.server"; // COMMENTED OUT - will be integrated in later versions
import { subscriptionDetailsTable, bundleDetailsTable, sessionTable, customerTable } from "../../drizzle/schema";
import { and, eq, not } from "drizzle-orm";
import { isNotNull } from "drizzle-orm";
import { sendOrderStatusEmail, getCustomerEmailFromSubscription } from "../services/email.server";
import { normalizePhone } from "../services/whatsapp/phone";
import { resolveCustomerContact } from "../services/customer-contact.server";

function ensureVariantGid(id: string): string {
  return id.startsWith("gid://") ? id : `gid://shopify/ProductVariant/${id}`;
}

let adminApiContext: AdminApiContext;

// Loader to set up admin context
export const loader = async ({ request }: LoaderArgs) => {
  // Create an authenticated admin object from the request.
  const shop = getShopFromExternalRequest(request);
  const { admin, session } = await unauthenticated.admin(shop);
  adminApiContext = admin;
  // return json({ message: "Admin object is now available to background tasks" });
};

// ScheduleEntry interface defined at line ~720

// ===== DRIZZLE version of getUpcomingSchedules =====
export async function getUpcomingSchedules() {
  const now = new Date();
  // Get all details rows with non-empty details
  const scheduledPlans = await db
    .select()
    .from(subscriptionDetailsTable)
    .where(isNotNull(subscriptionDetailsTable.details));

    console.log(`🔍 Found ${scheduledPlans.length} scheduled plans with details.`);

  let upcomingSchedules: {
    id: number;
    planId: number;
    customerEmail: string;
    details: ScheduleEntry[];
  }[] = [];

  scheduledPlans.forEach(plan => {
    try {
      const parsedDetails: ScheduleEntry[] = JSON.parse(plan.details || "[]");
      const validSchedules = parsedDetails.filter(entry => {
        // You can keep or remove the minute rounding, as discussed earlier.
        const entryTime = new Date(entry.datetime);
        return entryTime > now && entry.status !== 1;
      });

      if (validSchedules.length > 0) {
        upcomingSchedules.push({
          id: plan.id,
          planId: plan.planId,
          customerEmail: plan.customerEmail,
          details: validSchedules,
        });
      }
    } catch (error) {
      console.error(`❌ Failed to parse details for plan ${plan.planId}:`, error);
    }
  });

  return upcomingSchedules;
}

// ... Your CreateOrderParams remains unchanged

// Enhanced createorders function to handle main product + freebies + additional products
// Add this import at the top of your scheduler.ts file:
// import { customerTable } from "../../drizzle/schema";

export async function createorders(
  email: string,
  timelineEntry: ScheduleEntry,
  subscriptionId: number,
  shop: string,
  purchase_option?: 'subscription' | 'bundle',
  orderIndex?: number
) {
  try {
    console.log(`🚀 Placing Enhanced Order from scheduler for ${email}`);
    console.log(`📦 Order contents:`, {
      productsCount: timelineEntry.products?.length || 0,
      products: timelineEntry.products?.map(p => ({ title: p.productTitle, price: p.price, qty: p.quantity })),
      freebiesCount: timelineEntry.freebieIds?.length || 0,
      additionalProductsCount: timelineEntry.additionalProducts?.length || 0,
      scheduledTime: timelineEntry.datetime
    });

    // ✅ Fetch subscription OR bundle details to get shipping address
    let subscriptionDetails;
    let isBundle = purchase_option === 'bundle';

    if (isBundle) {
      // Query bundle details
      subscriptionDetails = await db
        .select()
        .from(bundleDetailsTable)
        .where(and(
          eq(bundleDetailsTable.id, subscriptionId),
          eq(bundleDetailsTable.shop, shop)  // ✅ CRITICAL: Add shop filter to prevent cross-shop contamination
        ))
        .limit(1);
    } else {
      // Query subscription details
      subscriptionDetails = await db
        .select()
        .from(subscriptionDetailsTable)
        .where(and(
          eq(subscriptionDetailsTable.id, subscriptionId),
          eq(subscriptionDetailsTable.shop, shop)  // ✅ CRITICAL: Add shop filter to prevent cross-shop contamination
        ))
        .limit(1);
    }

    if (subscriptionDetails.length === 0) {
      throw new Error(`${isBundle ? 'Bundle' : 'Subscription'} ${subscriptionId} not found for shop ${shop}`);
    }

    const details = subscriptionDetails[0];

    console.log(`📍 Retrieved ${isBundle ? 'bundle' : 'subscription'} with shipping address: ${details.shipping_city}, ${details.shipping_country}`);

    // Fetch customer details to get first_name and last_name
    let customerDetails = null;
    if (details.shopify_customer_id) {
      const [customer] = await db
        .select()
        .from(customerTable)
        .where(and(
          eq(customerTable.shopify_customer_id, details.shopify_customer_id),
          eq(customerTable.shop, shop)
        ))
        .limit(1);
      customerDetails = customer;
    }

    // Resolve the canonical contact (email + phone) the same way the notification
    // stack does: customers table → caller fallback → live Shopify backfill →
    // self-heal write-back. This is the single source of truth for order contact,
    // so order creation and notifications never disagree. Phone is then normalized
    // to E.164 for Shopify; a recoverable email lets the order attach by email
    // instead of falling into the phone-only branch.
    const contact = await resolveCustomerContact(shop, {
      subscriptionId,
      subscriptionType: isBundle ? "bundle" : "subscription",
      shopifyCustomerId: details.shopify_customer_id,
      fallbackEmail: email,
      fallbackPhone: details.shipping_phone,
    });
    const normalizedPhone = normalizePhone(contact.phone, details.shipping_country || "IN");
    const orderPhone = normalizedPhone ? `+${normalizedPhone}` : undefined; // E.164 for Shopify
    const resolvedEmail = contact.email;

    const { admin } = await unauthenticated.admin(shop);

    // ===== GET SHOP CURRENCY DYNAMICALLY =====
    const shopData = await admin.graphql(`
      query {
        shop {
          currencyCode
        }
      }
    `);
    const shopDataJson = await shopData.json();
    const shopCurrency = shopDataJson.data.shop.currencyCode;

    // ===== BUILD LINE ITEMS ARRAY =====
    const lineItems = [];
    let totalOrderAmount = 0;

    // Extract shipping information from timeline details
    const shippingCost = parseFloat(timelineEntry.shippingCost?.toString() || "0");
    const taxesIncluded = timelineEntry.taxesIncluded || false;
    const shippingTitles = timelineEntry.shippingTitles || ["Shipping"];

    // Tax will be calculated from per-product data after products loop

    // Variables for main product tracking (used later in logging/notes)
    // For bundles: represents total bundle quantity, For subscriptions: main product quantity
    let mainProductQuantity = 0;
    let mainProductTotal = 0;
    let mainProductPrice = 0;

    // 1. MAIN PRODUCT(S) - Uses standardized `products` array for both single and bundles
    const products = timelineEntry.products || [];

    if (products.length === 0) {
      throw new Error(`No products found in timeline entry. Timeline structure may be invalid.`);
    }

    console.log(`📦 Adding ${products.length} product(s)...`);

    // Calculate total from products array
    let calculatedTotal = 0;
    products.forEach(product => {
      const productPrice = parseFloat(product.price?.toString() || "0");
      const productQuantity = parseInt(product.quantity?.toString() || "1");
      calculatedTotal += productPrice * productQuantity;
    });

    console.log(`💰 Products total: ${calculatedTotal} ${shopCurrency}`);

    mainProductQuantity = products.length;
    mainProductTotal = calculatedTotal;
    mainProductPrice = calculatedTotal / products.length;

    products.forEach((product, index) => {
      if (product.variantId && product.variantId.trim() !== '') {
        const productQuantity = parseInt(product.quantity?.toString() || "1");
        const productPrice = parseFloat(product.price?.toString() || "0");
        const productTotal = productPrice * productQuantity;

        lineItems.push({
          variantId: ensureVariantGid(product.variantId),
          quantity: productQuantity,
          // Must set explicitly: when priceSet is supplied, Shopify treats
          // the line as a custom-priced override and defaults
          // requiresShipping to false rather than reading the variant's
          // inventoryItem.requiresShipping (verified empirically against
          // 2025-10 Admin API). Subscription deliveries are always
          // physical goods — hardcode true so the order stays fulfillable.
          requiresShipping: true,
          priceSet: {
            shopMoney: {
              amount: productPrice.toString(),
              currencyCode: shopCurrency,
            },
          },
        });

        totalOrderAmount += productTotal;
        console.log(`  ✅ Added product ${index + 1}: ${product.productTitle || 'Unknown'} - Qty: ${productQuantity} - ${productPrice} ${shopCurrency} (Total: ${productTotal} ${shopCurrency})`);
      } else {
        console.warn(`  ⚠️ Skipped invalid product at index ${index}: missing variantId`);
      }
    });

    // ===== CALCULATE TAX =====
    // Entry-level taxAmount/taxRate are the canonical source for both prepaid
    // and PAYG now (subscription-processor synthesises per-product taxLines
    // from the same numbers). Per-product summation is gone — it broke on
    // bundle PAYG where the per-product taxLines were always empty.
    const taxAmount = timelineEntry.taxAmount || 0;
    const taxTitles = timelineEntry.taxTitles?.length ? timelineEntry.taxTitles : ["Tax"];
    const taxRate = timelineEntry.taxRate || 0;

    console.log(`🧾 TAX DEBUG: payment_method=${timelineEntry.payment_method}, taxAmount=${taxAmount}`);

    console.log(`💸 Order Tax & Shipping Details:`);
    console.log(`   • Tax Amount: ${taxAmount.toFixed(2)} ${shopCurrency} (Included: ${taxesIncluded ? 'YES' : 'NO'})`);
    console.log(`   • Shipping Cost: ${shippingCost} ${shopCurrency}`);

    // 2. FREEBIES (0 price, no quantity restrictions)
    if (timelineEntry.freebieIds && Array.isArray(timelineEntry.freebieIds) && timelineEntry.freebieIds.length > 0) {
      console.log(`🎁 Adding ${timelineEntry.freebieIds.length} freebies...`);
      
      timelineEntry.freebieIds.forEach((freebieVariantId, index) => {
        if (freebieVariantId && freebieVariantId.trim() !== '') {
          lineItems.push({
            variantId: ensureVariantGid(freebieVariantId),
            quantity: 1,
            requiresShipping: true, // see main-product comment above
            priceSet: {
              shopMoney: {
                amount: "0", // Freebies are always free
                currencyCode: shopCurrency,
              },
            },
          });
          console.log(`  ✅ Added freebie ${index + 1}: ${freebieVariantId} - 0 ${shopCurrency}`);
        } else {
          console.warn(`  ⚠️ Skipped invalid freebie variant ID at index ${index}`);
        }
      });
    }

    // 3. ADDITIONAL PRODUCTS (charged at their own prices)
    if (timelineEntry.additionalProducts && Array.isArray(timelineEntry.additionalProducts) && timelineEntry.additionalProducts.length > 0) {
      console.log(`➕ Adding ${timelineEntry.additionalProducts.length} additional products...`);
      
      timelineEntry.additionalProducts.forEach((product, index) => {
        if (product.variantId && product.variantId.trim() !== '') {
          const productQuantity = parseInt(product.quantity?.toString() || "1");
          const productPrice = parseFloat(product.price?.toString() || "0");
          const productTotal = productPrice * productQuantity;
          
          lineItems.push({
            variantId: ensureVariantGid(product.variantId),
            quantity: productQuantity,
            requiresShipping: true, // see main-product comment above
            priceSet: {
              shopMoney: {
                amount: productPrice.toString(),
                currencyCode: shopCurrency,
              },
            },
          });
          
          totalOrderAmount += productTotal;
          console.log(`  ✅ Added additional product ${index + 1}: ${product.title || 'Unknown'} - Qty: ${productQuantity} - ${productPrice} ${shopCurrency} (Total: ${productTotal} ${shopCurrency})`);
        } else {
          console.warn(`  ⚠️ Skipped invalid additional product at index ${index}: missing variantId`);
        }
      });
    }

    const shippingAddress = {
      firstName: customerDetails?.first_name || details.customer || "Customer",
      lastName: customerDetails?.last_name || "", // Get from customer table
      address1: details.shipping_address_line1,
      address2: details.shipping_address_line2,
      city: details.shipping_city,
      province: details.shipping_state,
      provinceCode: details.shipping_state, // Add provinceCode for Shopify
      zip: details.shipping_postal_code,
      countryCode: details.shipping_country, // Use countryCode instead of country
      phone: orderPhone,
    };

    const billingAddress = {
      firstName: customerDetails?.first_name || details.customer || "Customer",
      lastName: customerDetails?.last_name || "", // Get from customer table
      address1: details.shipping_address_line1,
      address2: details.shipping_address_line2,
      city: details.shipping_city,
      province: details.shipping_state,
      provinceCode: details.shipping_state,
      zip: details.shipping_postal_code,
      countryCode: details.shipping_country,
      phone: orderPhone,
    };

    // ===== VALIDATE LINE ITEMS =====
    if (lineItems.length === 0) {
      throw new Error("No valid line items found. Cannot create order without products.");
    }

    // Calculate final order total including tax and shipping
    const productSubtotal = totalOrderAmount;
    const finalTaxAmount = taxesIncluded ? 0 : taxAmount; // Don't add tax if already included
    const finalOrderTotal = productSubtotal + finalTaxAmount + shippingCost;
    
    console.log(`📦 Order Summary:`, {
      totalLineItems: lineItems.length,
      productSubtotal: `${productSubtotal} ${shopCurrency}`,
      taxAmount: `${taxAmount} ${shopCurrency} (${taxesIncluded ? 'included' : 'additional'})`,
      shippingCost: `${shippingCost} ${shopCurrency}`,
      finalOrderTotal: `${finalOrderTotal} ${shopCurrency}`,
      shippingTo: `${shippingAddress.city}, ${shippingAddress.countryCode}`,
      mainProductQuantity: mainProductQuantity,
      breakdown: {
        mainProduct: `${mainProductTotal} ${shopCurrency}`,
        freebies: `${timelineEntry.freebieIds?.length || 0} items (0 ${shopCurrency})`,
        additionalProducts: `${productSubtotal - mainProductTotal} ${shopCurrency}`,
        tax: `${finalTaxAmount} ${shopCurrency} (${taxesIncluded ? 'included in prices' : 'added separately'})`,
        shipping: `${shippingCost} ${shopCurrency}`
      }
    });
    
    // Update totalOrderAmount to include tax and shipping for order creation
    totalOrderAmount = finalOrderTotal;

    // ===== CREATE SHOPIFY ORDER WITH ADDRESSES =====
    const orderMutation = `#graphql
      mutation OrderCreate($order: OrderCreateOrderInput!) {
        orderCreate(order: $order) {
          userErrors {
            field
            message
          }
          order {
            id
            name
            shippingAddress {
              address1
              address2
              city
              province
              provinceCode
              countryCodeV2
              zip
              phone
              firstName
              lastName
            }
            totalPrice
            subtotalPrice
            customer {
              id
            }
            lineItems(first: 50) {
              nodes {
                id
                title
                quantity
                originalUnitPrice
                variant {
                  id
                  title
                }
              }
            }
          }
        }
      }
    `;

    // Build order input with conditional tax and shipping. `taxesIncluded`
    // tells Shopify whether lineItem prices already contain tax. On
    // tax-inclusive shops the timeline stores gross prices; with the flag set
    // Shopify uses the supplied taxLines for the breakdown only and totals
    // come out matching the customer's contract. On tax-exclusive shops the
    // flag is false (the existing default) and Shopify adds taxLines on top.

    // Customer attachment: prefer email; on phone-only checkouts (e.g. India)
    // the webhook stamps "Unknown" into customerEmail, which Shopify rejects.
    // Fall back to associating by the contract's stored shopify_customer_id
    // (toAssociate.id is the only customer-attach form that works without an
    // email — toUpsert.phone is rejected with "requires at least one of id,
    // email"). order.phone is added alongside when available, so the order
    // itself carries a contact number.
    const isValidEmail = !!resolvedEmail && /.+@.+\..+/.test(resolvedEmail);
    const phone = orderPhone || null;
    const customerGid = details.shopify_customer_id
      ? `gid://shopify/Customer/${details.shopify_customer_id}`
      : null;
    if (!isValidEmail && !customerGid && !phone) {
      throw new Error(`Cannot create order for ${isBundle ? 'bundle' : 'subscription'} ${subscriptionId}: customer has no valid email, customer ID, or phone`);
    }

    const orderInput = {
      order: {
        ...(isValidEmail
          ? { email: resolvedEmail }
          : {
              ...(phone ? { phone } : {}),
              ...(customerGid ? { customer: { toAssociate: { id: customerGid } } } : {}),
            }),
        lineItems: lineItems,
        shippingAddress: shippingAddress,
        billingAddress: billingAddress,
        taxesIncluded: taxesIncluded,
        // Always include a shipping line — Shopify treats orderCreate with
        // a shippingAddress but no shippingLines as "Shipping not required"
        // and the order skips the fulfillment workflow. For free-shipping
        // plans we still send an entry with amount 0 so the order surfaces
        // as fulfillable and the existing scheduled-fulfillment webhook
        // continues to fire.
        shippingLines: [{
          title: shippingTitles[0] || (shippingCost > 0 ? "Subscription Delivery" : "Free Shipping"),
          priceSet: {
            shopMoney: {
              amount: shippingCost.toString(),
              currencyCode: shopCurrency,
            },
          },
        }],
        // Supply tax lines when timeline carries a per-delivery tax. Shopify
        // distributes this across line items using the canonical rate.
        ...(taxAmount > 0 && {
          taxLines: [{
            title: taxTitles[0] || "Tax",
            priceSet: {
              shopMoney: {
                amount: taxAmount.toString(),
                currencyCode: shopCurrency,
              },
            },
            rate: taxRate,
          }],
        }),
        financialStatus: "PAID",
        note: `Automated subscription order #${subscriptionId} - ${lineItems.length} items (${mainProductQuantity}x main product)${taxesIncluded ? ' - Tax Inclusive' : ''}`,
        // Tag format matches what webhooks.app.orders-create.tsx writes for
        // the initial contract order, so the portal's order-tag derivation
        // (`deriveOrderMeta`) routes both parent and renewal orders to the
        // correct detail page (/subscription/:id vs /bundle/:id).
        tags: [
          isBundle ? "bundle" : "subscription",
          "automated",
          "scheduler",
          "child",
          `${isBundle ? "bundle-id" : "id"}-${subscriptionId}`,
        ],
        // Use total order amount for transaction
        transactions: [
          {
            kind: "SALE",
            status: "SUCCESS",
            gateway: "Shop",
            amountSet: {
              shopMoney: {
                amount: totalOrderAmount.toString(),
                currencyCode: shopCurrency,
              },
            },
          },
        ],
      },
    };

    const rawOrderResponse = await admin.graphql(orderMutation, {
      variables: { order: orderInput.order },
    });

    const orderResponse = await rawOrderResponse.json();

    // ===== HANDLE SHOPIFY RESPONSE =====
    if (orderResponse?.data?.orderCreate?.userErrors?.length > 0) {
      console.error("❌ Shopify order creation errors:", orderResponse.data.orderCreate.userErrors);
      throw new Error(`Shopify order creation failed: ${orderResponse.data.orderCreate.userErrors.map(e => e.message).join(', ')}`);
    }

    if (!orderResponse?.data?.orderCreate?.order) {
      console.error("❌ No order data in Shopify response:", orderResponse);
      throw new Error("Shopify order creation failed: No order data returned");
    }

    const createdOrder = orderResponse.data.orderCreate.order;
    console.log(`✅ Shopify Order Created Successfully:`, {
      orderId: createdOrder.id,
      orderName: createdOrder.name,
      totalPrice: createdOrder.totalPrice,
      subtotalPrice: createdOrder.subtotalPrice,
      lineItemsCount: createdOrder.lineItems?.nodes?.length || 0
    });


    // ===== HANDLE STORE CREDIT DEBIT (COMMENTED OUT - will be integrated in later versions) =====
    const customerId = createdOrder.customer?.id;
    const orderNumber = createdOrder.id;
    const orderName = createdOrder.name;

    // Store credit debit logic commented out for future implementation
    // if (customerId) {
    //   const customerNumber = customerId.split("/").pop();
    //   console.log(`💳 Processing store credit debit for customer ${customerNumber}...`);

    //   // Process store credit debit asynchronously to avoid blocking
    //   (async () => {
    //     try {
    //       const debitResponse = await debitStoreCredit(admin, customerNumber, totalOrderAmount, "INR");
    //       console.log("💳 Store Credit Debit Response:", debitResponse);
    //       
    //       // Update status in database with comprehensive order info
    //       await updateStatus(subscriptionId, timelineEntry.datetime, orderNumber, orderName, {
    //         totalAmount: totalOrderAmount,
    //         lineItemsCount: lineItems.length,
    //         hasFreebies: (timelineEntry.freebieIds?.length || 0) > 0,
    //         hasAdditionalProducts: (timelineEntry.additionalProducts?.length || 0) > 0,
    //         mainProductQuantity: mainProductQuantity
    //       });
    //       
    //       console.log(`🔄 Status updated in DB for subscription ${subscriptionId}`);
    //     } catch (debitError) {
    //       console.error("❌ Store credit debit failed:", debitError);
    //       // Still update status even if debit fails
    //       await updateStatus(subscriptionId, timelineEntry.datetime, orderNumber, orderName, {
    //         totalAmount: totalOrderAmount,
    //         debitFailed: true,
    //         debitError: debitError.message,
    //         mainProductQuantity: mainProductQuantity
    //       });
    //     }
    //   })();
    // } else {
    //   console.warn("⚠️ No customer ID found in order response; skipping store credit debit");
    //   // Update status without debit
    //   await updateStatus(subscriptionId, timelineEntry.datetime, orderNumber, orderName, {
    //     totalAmount: totalOrderAmount,
    //     debitSkipped: true,
    //     reason: "No customer ID found",
    //     mainProductQuantity: mainProductQuantity
    //   });
    // }

    // Update status in database without store credit logic
    await updateStatus(subscriptionId, orderNumber, orderName, {
      totalAmount: totalOrderAmount,
      lineItemsCount: lineItems.length,
      hasFreebies: (timelineEntry.freebieIds?.length || 0) > 0,
      hasAdditionalProducts: (timelineEntry.additionalProducts?.length || 0) > 0,
      mainProductQuantity: mainProductQuantity
    }, purchase_option, orderIndex);

    // ===== RETURN SUCCESS RESPONSE =====
    return {
      success: true,
      order: createdOrder,
      summary: {
        orderId: createdOrder.id,
        orderName: createdOrder.name,
        totalAmount: totalOrderAmount,
        products: timelineEntry.products?.map(p => ({
          title: p.productTitle,
          price: p.price,
          quantity: p.quantity,
        })),
        productsTotal: mainProductTotal,
        freebies: timelineEntry.freebieIds?.length || 0,
        additionalProducts: timelineEntry.additionalProducts?.length || 0,
        lineItemsCreated: lineItems.length,
        shippingAddress: `${shippingAddress.city}, ${shippingAddress.countryCode} ${shippingAddress.zip || ''}`
      }
    };

  } catch (error) {
    console.error("❌ Enhanced order creation failed:", error);

    // Log detailed error information
    console.error("❌ Error context:", {
      email,
      subscriptionId,
      timelineEntry: {
        datetime: timelineEntry.datetime,
        products: timelineEntry.products,
        freebiesCount: timelineEntry.freebieIds?.length || 0,
        additionalProductsCount: timelineEntry.additionalProducts?.length || 0
      }
    });

    return {
      success: false,
      error: error.message || "Unknown error occurred",
      orderCreated: false
    };
  }
}


// ---- Drizzle updateStatus ----
async function updateStatus(
  id: number,
  orderNumber: string,
  orderName: string,
  additionalInfo?: any,
  purchaseOption?: 'subscription' | 'bundle',
  orderIndex?: number
) {
  console.log(`🔍 [updateStatus] Called with:`, { id, orderIndex, orderName, purchaseOption });

  try {
    const table = purchaseOption === 'bundle' ? bundleDetailsTable : subscriptionDetailsTable;
    const orderType = purchaseOption === 'bundle' ? 'Bundle' : 'Subscription';

    const [plan] = await db
      .select()
      .from(table)
      .where(eq(table.id, id));

    if (!plan) {
      const error = new Error(`${orderType} ${id} not found for status update`);
      console.error(`❌`, error.message);
      throw error;
    }

    const details = JSON.parse(plan.details || "[]");

    if (orderIndex === undefined || !details[orderIndex]) {
      console.error(`❌ [updateStatus] Invalid orderIndex ${orderIndex} for ${orderType} ${id}`);
      throw new Error(`Invalid orderIndex ${orderIndex}`);
    }

    const entry = details[orderIndex];
    details[orderIndex] = {
      ...entry,
      status: 1,
      orderNumber,
      orderName,
      processedAt: new Date().toISOString(),
      orderInfo: additionalInfo || {},
      finalOrderSummary: {
        mainProductIncluded: true,
        freebiesIncluded: entry.freebieIds?.length || 0,
        additionalProductsIncluded: entry.additionalProducts?.length || 0,
        totalOrderValue: additionalInfo?.totalAmount || entry.price
      }
    };

    await db
      .update(table)
      .set({ details: JSON.stringify(details) })
      .where(eq(table.id, id));

    console.log(`✅ Updated ${orderType} ${id} index ${orderIndex}: Order ${orderName} marked as completed`);

  } catch (error) {
    console.error(`❌ Failed to update ${purchaseOption || 'subscription'} ${id} status:`, error);
    throw error;
  }
}

// ===== ENHANCED INTERFACE DEFINITIONS =====
interface TimelineProduct {
  variantId: string;
  productId: string;
  productTitle: string;
  originalPrice: number;
  price: number;
  quantity: number;
  taxable?: boolean;
  taxLines?: Array<{ title: string; price: number; rate: number }>;
}

interface ScheduleEntry {
  datetime: string;
  deliveryNumber: number;
  status?: number;
  orderName?: string;
  payment_method: 'prepaid' | 'pay_as_you_go';

  // STANDARDIZED: Products array (1 for single, N for bundles)
  products: TimelineProduct[];

  // Plan reference
  plan_option_code?: string;

  // Pricing
  subtotalAmount?: number;
  totalAmount?: number;
  taxAmount?: number;
  shippingCost?: number;
  taxRate?: number;
  taxesIncluded?: boolean;
  currency?: string;
  taxTitles?: string[];
  shippingTitles?: string[];

  // Bundle metadata (only for bundles)
  bundle_code?: string;
  bundle_type?: string;
  bundle_config?: any;

  // Freebies support
  freebieIds?: string[];

  // Additional products support
  additionalProducts?: Array<{
    variantId: string;
    productId?: string;
    title?: string;
    quantity?: number;
    price?: number;
  }>;

  // Draft order tracking
  draft_order_id?: string;
  reminder_status?: string;
  swap_status?: string;

  // Processing metadata
  processedAt?: string;
  orderNumber?: string;
  orderInfo?: any;
  finalOrderSummary?: any;

  // PAYG specific
  first_payment?: boolean;
  latest_payment_link?: string;
}

// --- Main scheduler ---
export async function processScheduledOrders(
  admin: AdminApiContext
) {
  const upcomingSchedules = await getUpcomingSchedules();
  const now = new Date();
  console.log(upcomingSchedules);
  if (!admin) {
    console.error("❌ Admin API context is undefined! Attempting to authenticate...");
    const { admin: authenticatedAdmin } = await unauthenticated.admin("testingrse.myshopify.com");
    admin = authenticatedAdmin;
  }

  // Get shop currency dynamically
  const shopData = await admin.graphql(`
    query {
      shop {
        currencyCode
      }
    }
  `);
  const shopDataJson = await shopData.json();
  const currencyCode = shopDataJson.data.shop.currencyCode;

  for (const schedule of upcomingSchedules) {
    const email = schedule.customerEmail;
    for (const entry of schedule.details) {
      const variantId = entry.variantId as string;
      const amount = entry.price;
      const quantity = 1;
      const entryTime = new Date(entry.datetime);

      const nowMinutes = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        now.getHours(),
        now.getMinutes(),
        0,
        0
      ).getTime();
      const entryMinutes = new Date(
        entryTime.getFullYear(),
        entryTime.getMonth(),
        entryTime.getDate(),
        entryTime.getHours(),
        entryTime.getMinutes(),
        0,
        0
      ).getTime();

      const gracePeriodMs = 5 * 60 * 1000; // 5 minutes
      console.log(`entryMinutes ${entryMinutes} nowMinutes ${nowMinutes}`);

      if (entryMinutes <= nowMinutes + gracePeriodMs) {
        console.log(`🚀 Creating order for planId ${schedule.planId} at ${entry.datetime}`);

        try {
          // Pass planId & datetime to createorders()
            const orderResponse = await createorders(
              email,
              entry, // Pass the complete timeline entry
              schedule.id
            );

          console.log(
            `✅ Order successfully created for planId ${schedule.planId} at ${entry.datetime}:`,
            orderResponse
          );
        } catch (error) {
          console.error(`❌ Failed to create order for planId ${schedule.planId}:`, error);
        }
      }
    }
  }
}

// ===== PAY-AS-YOU-GO: NON-PAYMENT HANDLING =====
/**
 * Processes overdue pay-as-you-go payments and marks them as skipped
 * This function should be called by a cron job or scheduled task periodically
 */
export async function processOverduePayAsYouGoPayments() {
  console.log(`\n⏰ Starting pay-as-you-go non-payment check...`);

  try {
    const now = new Date();

    // Query all active subscriptions
    const activeSubscriptions = await db
      .select()
      .from(subscriptionDetailsTable)
      .where(eq(subscriptionDetailsTable.planStatus, 'active'));

    console.log(`📋 Found ${activeSubscriptions.length} active subscriptions to check`);

    let totalChecked = 0;
    let totalSkipped = 0;
    const skippedDeliveries = [];

    for (const subscription of activeSubscriptions) {
      try {
        let timelineDetails = [];
        try {
          timelineDetails = JSON.parse(subscription.details || "[]");
        } catch (parseError) {
          console.warn(`⚠️ Failed to parse timeline for subscription ${subscription.id}:`, parseError);
          continue;
        }

        let timelineUpdated = false;

        for (let index = 0; index < timelineDetails.length; index++) {
          const delivery = timelineDetails[index];

          // Only check pay-as-you-go deliveries
          if (delivery.payment_method !== "pay_as_you_go") {
            continue;
          }

          totalChecked++;

          // Check if invoice was sent but payment not received
          if (delivery.reminder_status === "invoice_sent" &&
              delivery.payment_due_date &&
              delivery.status !== 1) { // Not completed

            const paymentDueDate = new Date(delivery.payment_due_date);

            // Check if payment is overdue
            if (now > paymentDueDate) {
              console.log(`⚠️ [${subscription.shop}] Overdue payment detected:`, {
                subscriptionCode: subscription.subscriptionCode,
                deliveryIndex: index,
                deliveryNumber: delivery.deliveryNumber,
                dueDate: paymentDueDate.toISOString(),
                daysOverdue: Math.floor((now.getTime() - paymentDueDate.getTime()) / (1000 * 60 * 60 * 24))
              });

              // Mark delivery as skipped due to non-payment
              timelineDetails[index] = {
                ...delivery,
                status: 2, // 2 = failed/skipped
                reminder_status: "payment_overdue",
                skipped_reason: "non_payment",
                skipped_at: new Date().toISOString(),
                payment_overdue_days: Math.floor((now.getTime() - paymentDueDate.getTime()) / (1000 * 60 * 60 * 24)),
                last_updated: new Date().toISOString()
              };

              timelineUpdated = true;
              totalSkipped++;

              skippedDeliveries.push({
                subscriptionId: subscription.id,
                subscriptionCode: subscription.subscriptionCode,
                deliveryIndex: index,
                deliveryNumber: delivery.deliveryNumber,
                customerEmail: subscription.customerEmail,
                productTitle: delivery.productTitle,
                dueDate: paymentDueDate.toISOString()
              });

              console.log(`✅ [${subscription.shop}] Marked delivery ${index} as skipped for subscription ${subscription.subscriptionCode}`);
            }
          }
        }

        // Update subscription if any deliveries were skipped
        if (timelineUpdated) {
          await db
            .update(subscriptionDetailsTable)
            .set({ details: JSON.stringify(timelineDetails) })
            .where(eq(subscriptionDetailsTable.id, subscription.id));

          console.log(`✅ [${subscription.shop}] Updated subscription ${subscription.id} with skipped deliveries`);
        }

      } catch (subscriptionError) {
        console.error(`❌ Error processing subscription ${subscription.id}:`, subscriptionError);
      }
    }

    console.log(`\n✅ Pay-as-you-go non-payment check complete:`);
    console.log(`   • Total deliveries checked: ${totalChecked}`);
    console.log(`   • Total deliveries skipped: ${totalSkipped}`);

    if (skippedDeliveries.length > 0) {
      console.log(`   • Skipped deliveries:`, skippedDeliveries);
    }

    return {
      success: true,
      totalChecked,
      totalSkipped,
      skippedDeliveries,
      processedAt: new Date().toISOString()
    };

  } catch (error) {
    console.error(`❌ Error in processOverduePayAsYouGoPayments:`, error);
    return {
      success: false,
      error: error.message,
      processedAt: new Date().toISOString()
    };
  }
}
