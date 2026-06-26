# Portal Data Fetching — App Proxy Patterns & Endpoints

## What this is
Reference for how the React portal under `app/portal/` fetches data via the Shopify App Proxy. Skills for creating new components/templates should use this to pick the correct existing pattern and hit the correct existing endpoint — not invent new plumbing.

## Scope
- **In scope:** React portal code under `app/portal/` (templates, components, hooks, context providers, utils, pages, entry points)
- **Out of scope:** Liquid-based custom elements in `app/utils/portal-*.ts` — reference only
- **Server side:** catch-all proxy route `app/routes/app_proxy.$.tsx` + explicit proxy routes `app/routes/apps.proxy.*.tsx`

## Caveats
- First pass. Line numbers / endpoint paths captured at time of writing; re-verify before depending on specifics.
- "Used by" lists are from file-level import inspection, not exhaustive call-graph analysis.

---

## 1. Fetching patterns in use

### Pattern 1: `api.<method>()` — the canonical wrapper
**File:** `app/portal/api/client.ts` — defines `portalFetch<T>()` + `api` object

**Used by:** 14+ portal components (majority of portal data access)

```ts
import { api } from "~/portal/api/client";

api.getSubscriptions(page, 10, filter)
  .then(data => setSubscriptions(data.subscriptions))
  .catch(err => setError(err.message));
```

**Characteristics:**
- `portalFetch()` prefixes `/apps/stackback-portal/` base URL, sends `credentials: "include"` (session auth), sets `Content-Type: application/json`, throws on non-OK, returns parsed JSON.
- `api` object exposes typed methods per endpoint.

**Use for:** Any portal endpoint served via app proxy (subscriptions, edits, reschedule, pause/resume, cancel).

### Pattern 2: Raw `fetch()` — for Shopify-native endpoints
**Used by:**
- `app/portal/utils/cart.ts` — cart operations (`/cart/add.js`, `/cart/change.js`, `/cart.js`)
- `app/portal/utils/product-store.ts` — predictive search (`/search/suggest.json`)
- `app/portal/utils/widget-utils.ts` — shipping rates (`/apps/stackback-portal/shipping-rates`)
- `app/portal/block-entry.tsx` — widget config

```ts
const res = await fetch("/cart/add.js", {
  method: "POST",
  headers: { "Content-Type": "application/json", Accept: "application/json" },
  body: JSON.stringify({ items, sections }),
});
const data = await res.json();
return { ok: res.ok, data };
```

**Use for:** Shopify-native endpoints that require different auth/headers than the app proxy. Don't use raw fetch for portal endpoints — use `api.*` instead.

### Pattern 3: `useEffect` + promise chaining — for initial load
**Used by:** `ModernDashboard`, `ModernDetails`, `TrendingCarousel`, `EditSummary`, `ShippingEstimator`

```ts
useEffect(() => {
  setLoading(true);
  api.getSubscriptions(page, 10, filter)
    .then(data => setSubscriptions(data.subscriptions))
    .catch(err => setError(err.message))
    .finally(() => setLoading(false));
}, [page, filter]);
```

**Use for:** Fetching on mount, or when a dependency (pagination, filter) changes.

### Pattern 4: Debounced fetch + request dedup — for expensive recalcs
**Used by:** `EditSummary` (price recalculation on every user edit)

```ts
const fetchHashRef = useRef("");
const requestIdRef = useRef(0);

useEffect(() => {
  const hash = buildHash();
  if (hash === fetchHashRef.current) return;

  requestIdRef.current++;
  const currentRequestId = requestIdRef.current;

  const timeout = setTimeout(async () => {
    const data = await api.calculateEditPrice({...});
    if (currentRequestId !== requestIdRef.current) return;  // discard if superseded
    fetchHashRef.current = hash;
    setCalcResult(data);
  }, 150);

  return () => clearTimeout(timeout);
}, [editState.productSwap, editState.bundleSwaps, ...]);
```

**Use for:** Any fetch triggered by frequent user input where only the latest result matters.

### Pattern 5: Async click handler — for user-triggered actions
**Used by:** `PortalDrawerManager`, action buttons in various templates

```ts
const handleEditCheckout = async (editState, calcResult) => {
  try {
    const result = await api.confirmEdit({...});
    if (result?.success !== false && result?.totalCharge > 0) {
      await addToCart(portalConfig.dummyVariantId, 1, properties);
    }
    handleClose();
  } catch (err) {
    console.error("[PortalDrawerManager] Error:", err);
  }
};
```

**Use for:** Confirm/save actions (edit, reschedule, pause, resume, cancel).

### Pattern 6: `Promise.all()` — for parallel server-side fetches
**Found at:** server-side in `app/routes/app_proxy.$.tsx`. Clients do not commonly parallelize; most UI flows fetch one endpoint at a time.

---

## 2. Custom hooks / wrappers / utilities

### `portalFetch<T>(path, options)` — `app/portal/api/client.ts`
- Constructs URL from `/apps/stackback-portal/` base + path
- Adds `credentials: "include"` + `Content-Type: application/json`
- Throws on non-OK with error text
- Returns parsed JSON as `T`

### `api` object — `app/portal/api/client.ts`
Typed wrapper over `portalFetch`. All portal data access goes through this.

**Reads:**
- `getSubscriptions(page, limit, filter)`
- `getSubscription(id, type)`
- `getProducts()`
- `getProduct(handle)`
- `getTrending(collectionId)`
- `getCancellationPolicy()`

**Calculations (POST):**
- `calculateEditPrice(data)`
- `calculateEditShipping(data)`

**Mutations (POST):**
- `confirmEdit(data)`
- `getPendingEditState(data)`
- `clearPendingEdit(data)`
- `reschedule(data)`
- `pauseSubscription(data)`
- `resumeSubscription(data)`
- `cancelSubscription(data)`

### `addToCartFetch()`, `fetchCart()`, `handleWidgetCartAdd()` — `app/portal/utils/cart.ts`
Shopify-native cart operations. Use these for add-to-cart / cart-read flows.

### `getProducts()`, `getProductDetail()`, `searchProducts()` — `app/portal/utils/product-store.ts`
Module-level caches for product catalog and detail. Dedupes concurrent requests. Used by the browse drawer.

### `fetchShippingRates()` — `app/portal/utils/widget-utils.ts`
POST to `/apps/stackback-portal/shipping-rates`. Used by `ShippingEstimator` and `PurchaseOptionsWidget`.

---

## 3. App proxy endpoint inventory

All endpoints below are served by `app/routes/app_proxy.$.tsx` (catch-all) unless noted. Explicit proxy route: `app/routes/apps.proxy.cancellation-policy.tsx`.

### GET endpoints

Data source legend: **DB** = local Postgres (Drizzle); **Admin** = Shopify Admin GraphQL via `unauthenticated.admin(shop)`; **Hybrid** = DB lookup + Admin enrichment (e.g., fetch rows from DB, then pull product images from Admin); **Shopify-native** = storefront endpoints like `/cart.js`.

| Path | Auth | Data source | Returns | Used for |
|---|---|---|---|---|
| `/api/widget-config` | Public | DB (`settings` table) + metaobject via Admin | `{globalConfig, widgetConfig}` | Widget block boot (fonts, colors) |
| `/api/customer-subscriptions` | JWT or session | DB | `{subscriptions[], total, shop}` | Shopify customer account extension summary |
| `/api/subscriptions` | Session | **Hybrid** (DB for rows, Admin for variant images via `fetchVariantImages`) | `{subscriptions[], pagination}` | Portal dashboard list (paginated, enriched) |
| `/api/subscription/:type/:id` | Session | **Hybrid** (DB for row + timeline, Admin for images + freebie product data) | `{subscription: {timeline, summary, shippingAddress, ...}}` | Detail page |
| `/api/trending` | Public | **Admin** (`fetchCollectionProducts` — Collection → products) | `{products[]}` | Trending carousel |
| `/api/products` | Public | **Admin** (`fetchStoreProducts` — storefront catalog) | `{products[]}` | Browse drawer catalog |
| `/product-fragment?handle=X` | Session | **Admin** (Product + purchase options) + server-rendered HTML | HTML w/ embedded JSON (`.drawer-product-data`, `.drawer-purchase-options`) | Choose-Options drawer |
| `/bundle-fragment?code=X` | Session | DB (bundle row) + Admin (product hydration) | HTML w/ embedded JSON (bundle config) | Bundle builder flow |
| `/pay/:type/:id/:deliveryIndex` | Session | DB + redirect | Redirect to payment link | Payment-due button |
| `/apps/proxy/cancellation-policy` | App-proxy signature | Admin (metaobject) | `{cancellation_policy}` | Cancel drawer |

### POST endpoints

| Path | Auth | Data source | Body | Returns | Used for |
|---|---|---|---|---|---|
| `/shipping-rates` | Public | **Admin** (`draftOrderCalculate` via `shipping-estimator.server.ts`) | `{type, subscribeCode/bundleCode, optionCode, duration, country, province, postalCode, appliedDiscount, presentmentCurrency, shopCurrency}` | `{rates[], estimatedTax?}` | Widget shipping estimate |
| `/calculate-edit-price` | Session | DB (timeline recompute) | `{subscriptionId, subscriptionType, deliveryIndex, productSwap, bundleSwaps, additionalProducts, shippingChange, taxChange}` | `{totalCharge, swapPriceDifference, taxDifference, shippingDifference, hasPendingEdit}` | Debounced price recalc in edit drawer |
| `/confirm-edit` | Session | DB (writes pending update) | calculate-edit-price body + `clientTotalCharge`, `clientBreakdown` | `{updateIndex, totalCharge, requiresPayment, requiresRefund}` | Save edit to timeline |
| `/get-pending-edit-state` | Session | DB | `{subscriptionId, subscriptionType, deliveryIndex}` | `{hasPendingUpdate, updateIndex, pendingState}` | Pre-fill edit drawer |
| `/clear-pending-edit` | Session | DB | Same as above | `{success}` | User removes edit-item from cart |
| `/calculate-edit-shipping` | Session | **Admin** (`draftOrderCalculate`) | `{subscriptionId, subscriptionType, deliveryIndex, products[]}` | `{availableRates[], originalShippingCost, taxDifference}` | Review-phase shipping options |
| `/reschedule` | Session | DB + job manager | `{subscriptionId, subscriptionType, deliveryIndex, newDate, rescheduleMode}` | `{message, affectedCount, updatedDate}` | Reschedule delivery(s) |
| `/pause` | Session | DB + job manager | `{subscriptionId, subscriptionType}` | `{message}` | Pause subscription |
| `/resume` | Session | DB + job manager | Same | `{message}` | Resume subscription |
| `/cancel` | Session | DB | `{subscriptionId, subscriptionType, reason, notes}` | `{message}` | Submit cancellation request |

### Auth model (summary)
- **Session-based:** Shopify App Proxy forwards `logged_in_customer_id` as a query param. Server checks `subscription.shopify_customer_id === logged_in_customer_id` before returning/modifying data.
- **Public:** `/api/widget-config`, `/api/products`, `/api/trending`, `/shipping-rates` — no auth; config/catalog/estimation data.
- **JWT:** `/api/customer-subscriptions` accepts Bearer token for the Shopify customer-account extension.

---

## 4. Cross-reference — consumer → endpoint → pattern

| Portal consumer | Endpoint | Pattern | Trigger |
|---|---|---|---|
| `ModernDashboard` | `/api/subscriptions` | useEffect + `api.getSubscriptions` | Mount, pagination, filter change |
| `ModernDetails` | `/api/subscription/:type/:id` | useEffect + `api.getSubscription` | Detail-page mount, after pause/resume |
| `TrendingCarousel` | `/api/trending` | useEffect + `api.getTrending` | Mount (when config set) |
| `ProductBrowse` | `/api/products` | `getProducts()` with module cache | Browse drawer mount |
| `ProductBrowse` (search) | `/search/suggest.json` | `searchProducts()` raw fetch | User types in search |
| `ChooseOptions` | `/product-fragment?handle=X` | `getProductDetail()` with cache | Product selected |
| `PurchaseOptionsWidget` | `/api/widget-config` | raw fetch | Widget mount |
| `PurchaseOptionsWidget` | `/shipping-rates` | `fetchShippingRates()` raw fetch | Country change (prepaid) |
| `ShippingEstimator` (edit) | `/calculate-edit-shipping` | `api.calculateEditShipping` | Click "Review" in edit drawer |
| `EditSummary` | `/calculate-edit-price` | Debounced `api.calculateEditPrice` | Edit state change (~150ms debounce) |
| `EditSummary` | `/confirm-edit` | `api.confirmEdit` | Click Save / Add to Cart |
| `EditDeliveryContent` | `/get-pending-edit-state` | `api.getPendingEditState` | Drawer mount |
| `PortalDrawerManager` | `/confirm-edit` | `api.confirmEdit` | Edit checkout |
| `PortalDrawerManager` | `/cart/add.js` | `handleWidgetCartAdd()` raw fetch | Widget CTA click |
| `PortalApp` | `/cart.js` | `fetchCart()` raw fetch | App mount, `cart:update` event |
| `RescheduleDrawerContent` | `/reschedule` | `api.reschedule` | Submit new date |
| `CancelDrawerContent` | `/apps/proxy/cancellation-policy` | `api.getCancellationPolicy` | Drawer mount |
| `CancelDrawerContent` | `/cancel` | `api.cancelSubscription` | Submit reason |
| `ModernDetails` (FocusBar) | `/pause`, `/resume` | `api.pauseSubscription`, `api.resumeSubscription` | Pause/resume click |

---

## 5. Conventions & notes

### Canonical pattern
- **Default:** `api.<method>()` from `app/portal/api/client.ts` for anything going through the app proxy.
- **Exception:** Raw `fetch()` for Shopify-native endpoints (`/cart/*`, `/search/suggest.json`) that require different auth.

### Error handling
- **Via `api`:** throws on non-OK; caller catches in `.catch()` or `try/catch`, sets state.
- **Via raw fetch:** caller checks `res.ok` manually and parses.
- **Components:** `.then/.catch/.finally` pattern with local `loading` / `error` state. No global error handler.

### Loading state
- Local `useState` per consumer. `setLoading(true)` before fetch, `finally(setLoading(false))`.
- Expensive recalcs: debounce + request-ID dedup (see `EditSummary`).

### Caching
- Module-level caches in `product-store.ts` (catalog + details).
- Component-level state for most other data.
- No Redux / Zustand / React Query; plain React context for bootstrap/drawer state.

### Server-side Admin API access inside a proxy handler
Many `/api/*` endpoints hit Shopify Admin (trending, products, catalog, metaobjects, images, draft-order shipping calc). The pattern inside `app/routes/app_proxy.$.tsx`:

```ts
import { unauthenticated } from '~/shopify.server';

const { admin } = await unauthenticated.admin(shop);
const res = await admin.graphql(query, { variables });
const json = await res.json();
```

`unauthenticated.admin(shop)` pulls the offline session from the Drizzle session store (`DrizzleSessionStoragePostgres`) for that shop and returns an admin GraphQL client. No manual HMAC / access-token juggling needed — the Shopify Remix package handles it.

Used by: `/api/trending`, `/api/products`, `/api/subscriptions` (image enrichment), `/api/subscription/:type/:id` (images + freebie data), `/shipping-rates`, `/calculate-edit-shipping`, `/product-fragment`, metaobject fetches in `/api/widget-config` + `/apps/proxy/cancellation-policy`.

### Anti-patterns noted (non-critical)
- **No request cancellation** — if a component unmounts mid-fetch, the promise still resolves and may call `setState` on an unmounted component. Use `AbortController` if this becomes an issue.
- **No pagination debounce** — rapid page clicks issue multiple requests. Only `EditSummary` uses request-ID dedup.
- **`addToCart()` mixes concerns** — POST + refetch + DOM update + event dispatch in one utility. Harder to test.

### Edge cases handled well
- Pending-edit pre-fill on drawer mount.
- Shipping-rate filtering excludes downgrades; auto-selects matching service.
- Timeline parsing handles null entries, missing products, zero prices.
- Customer-name fallback: Shopify Customer → subscription.customer.

---

## How new-component / new-template skills should use this doc

When a skill is adding a component that needs data:
1. **Check the endpoint inventory** — does an existing endpoint return what you need?
2. **Check the cross-reference** — does a similar consumer already fetch this? Follow its pattern.
3. **Default to `api.<method>()`** unless you're hitting a Shopify-native endpoint (cart, search).
4. **Wrap initial load in `useEffect` + `api` promise chain**; use local `loading`/`error` state.
5. **If the data changes frequently on user input,** use the debounced-dedup pattern from `EditSummary`.
6. **If no endpoint exists:** flag to user BEFORE writing — adding a new proxy endpoint is a cross-cutting change. Decide the data source up-front:
   - **DB-backed** — match existing list endpoints (`/api/subscriptions`) that use integer `page/limit` pagination.
   - **Admin-API-backed** — match existing reads like `/api/trending` / `/api/products`. Use `unauthenticated.admin(shop)` inside the handler. Watch Shopify's cost-based rate limits; cache if the same data reloads often. GraphQL connections return cursor-based pagination (`edges`, `pageInfo`, `after`); the consumer needs to send `after` instead of `page`.
   - **Hybrid** — like `/api/subscriptions` (DB rows + Admin image enrichment); do the DB read first, then batch-Admin only for the current page.
