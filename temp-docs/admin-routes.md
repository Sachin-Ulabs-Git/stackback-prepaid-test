# Admin Routes

All routes mounted under `app/routes/app.tsx` (the embedded Shopify admin shell).

## Visible in NavMenu

Defined in `app/routes/app.tsx:37-50`.

| # | Label | Path | Route file |
|---|---|---|---|
| 1 | Home | `/app` | `app._index.tsx` |
| 2 | Manage Purchase Options | `/app/purchase-options` | `app.purchase-options.tsx` |
| 3 | Purchase Contracts | `/app/purchase-contracts` | `app.purchase-contracts.tsx` |
| 4 | Orders | `/app/orders` | `app.orders.tsx` |
| 5 | Customers | `/app/customers` | `app.customers.tsx` |
| 6 | Email Templates | `/app/email-template` | `app.email-template._index.tsx` |
| 7 | Portal Settings | `/app/portal-settings` | `app.portal-settings.tsx` |
| 8 | Landing Pages | `/app/landing-pages/templates` | `app.landing-pages.templates.tsx` |
| 9 | Billing | `/app/billing` | `app.billing.tsx` |
| 10 | Settings | `/app/settings` | `app.settings.tsx` |

## Detail / sub-pages (reached from inside nav entries)

### Purchase Options → Subscriptions / Bundles
| Path | Route file | Reached from |
|---|---|---|
| `/app/subscriptions` | `app.subscriptions.tsx` | Purchase Options tab |
| `/app/bundles` | `app.bundles.tsx` | Purchase Options tab |
| `/app/subscribe/$id` | `app.subscribe.$id.tsx` | Subscription editor |
| `/app/bundle/$id` | `app.bundle.$id.tsx` | **Active** bundle editor |
| `/app/bundles/$id` | `app.bundles.$id.tsx` | Redirect-only stub → `/app` (see "Dead routes") |

### Purchase Contracts / Orders
| Path | Route file | Reached from |
|---|---|---|
| `/app/subscribe-orders` | `app.subscribe-orders.tsx` | Contracts/Orders list |
| `/app/subscribe-order/$id` | `app.subscribe-order.$id.tsx` | Subscribe-order detail |
| `/app/subscribe-order/create` | `app.subscribe-order.create.tsx` | Manual subscribe-order create |
| `/app/bundle-orders` | `app.bundle-orders.tsx` | Bundle orders list |
| `/app/bundle-order/$id` | `app.bundle-order.$id.tsx` | Bundle order detail |
| `/app/timeline-order-v2/$type/$subscriptionId/$index` | `app.timeline-order-v2.$type.$subscriptionId.$index.tsx` | Timeline entry editor (v2) |
| `/app/timeline-order-v3/$type/$subscriptionId/$index` | `app.timeline-order-v3.$type.$subscriptionId.$index.tsx` | Timeline entry editor (v3) |

### Customers
| Path | Route file | Reached from |
|---|---|---|
| `/app/customer/$id` | `app.customer.$id.tsx` | Customer row click |

### Email Templates
| Path | Route file | Reached from |
|---|---|---|
| `/app/email-template/$id` | `app.email-template.$id.tsx` | Template editor |
| `/app/email-template/$id/preview` | `app.email-template.$id.preview.tsx` | Preview tab |
| `/app/email-template/$id/test` | `app.email-template.$id.test.tsx` | Send-test tab |

### Portal Settings
| Path | Route file | Reached from |
|---|---|---|
| `/app/portal-settings/templates` | `app.portal-settings.templates.tsx` | Templates sub-tab |
| `/app/portal-settings/customize` | `app.portal-settings.customize.tsx` | Customize sub-tab |
| `/app/portal-settings/preview` | `app.portal-settings.preview.tsx` | Preview sub-tab |
| `/app/portal-settings/advanced` | `app.portal-settings.advanced.tsx` | Advanced sub-tab |

### Landing Pages
| Path | Route file | Reached from |
|---|---|---|
| `/app/landing-pages` | `app.landing-pages.tsx` | Landing-pages index |
| `/app/landing-pages/customize/$id` | `app.landing-pages.customize.$id.tsx` | Page customizer |
| `/app/landing-pages/customize/$id/flash-sale/$saleId` | `app.landing-pages.customize.$id_.flash-sale.$saleId.tsx` | Flash-sale editor |
| `/app/landing-pages/customize/$id/bundle/$bundleCode` | `app.landing-pages.customize.$id_.bundle.$bundleCode.tsx` | Bundle editor on a landing page |
| `/app/landing-pages/customize/$id/product/$productGid` | `app.landing-pages.customize.$id_.product.$productGid.tsx` | Product editor on a landing page |


