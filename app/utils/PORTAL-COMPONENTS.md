# Portal Component Reference

Companion doc to `PORTAL-ARCHITECTURE.md`. Deep-dives into each child component's internals, cross-referenced to the architectural flows.

---

## 1. `<portal-swap-tab>`

**File:** `portal-swap-tab-component.ts` | **Shadow DOM:** No | **Tag:** `portal-swap-tab`

### Used In
- **Flow 1: edit_delivery** -- Swap tab in the tabbed edit view

### Internal State

```
bundleProducts: []           // Products extracted from timeline entry
swappingIndex: null          // Index of product being swapped (null = none)
confirmedSwaps: {}           // { [index]: swapData } -- confirmed swaps by product index
currentView: 'products'     // 'products' | 'select' | 'configure'
pendingProduct: null         // Product selected from grid, awaiting variant configuration
_subscriptionType: 'subscription'
_timelineEntry: {}
_currency: 'USD'
```

### Properties & Attributes

| Property | Setter | Getter | Side Effect |
|---|---|---|---|
| `subscriptionType` | Yes | Yes | Calls `_extractProducts()` -> re-extracts and re-renders |
| `timelineEntry` | Yes | Yes | Calls `_extractProducts()` -> re-extracts and re-renders |
| `initialSwaps` | Yes | No | Sets `confirmedSwaps`, re-renders if connected |
| `currency` | Yes | Yes | Stores currency code |

No observed HTML attributes.

### Product Extraction (`_extractProducts()`)

Called when `subscriptionType` or `timelineEntry` changes:

```
if subscriptionType === 'bundle':
    bundleProducts = timelineEntry.products || []
else:
    if timelineEntry.products?.length > 0:
        bundleProducts = timelineEntry.products
    else if timelineEntry has variantId + productId:
        bundleProducts = [wrap single product]
    else:
        bundleProducts = []
```

### Views & Navigation

```
┌──────────────┐    Click "Swap"     ┌──────────────┐   Select product   ┌──────────────────┐
│              │ ──────────────────>  │              │ ──────────────────> │                  │
│   products   │                     │    select     │                    │    configure      │
│  (list view) │  <────────────────  │ (product grid)│  <──────────────── │ (variant options) │
│              │    Back button      │              │    Back button      │                  │
└──────────────┘                     └──────────────┘                     └──────────────────┘
       │                                                                          │
       │  <───────────────── Confirm swap ────────────────────────────────────────┘
       │                     (resets state, emits event)
```

**`_renderProductsView()`** -- List of current products
- Each product row: image, title, quantity, price
- "Swap" button (or "Change" if swap already confirmed for that index)
- If swap exists: shows indicator with arrow, new product name, new price, remove (x) button

**`_renderSelectView()`** -- Product selection grid
- Back button -> returns to products view
- Header: "Select Replacement" + name of product being swapped
- Creates `<portal-product-list>` in `#swap-product-grid` container

**`_renderConfigureView()`** -- Variant/option configuration
- Back button -> returns to select view
- Header: "Configure Replacement"
- Creates `<portal-choose-options>` in `#swap-choose-options` container
- "Confirm Swap" button in footer

### Child Components Created

**In `_setupProductGrid()` (select view):**
```
<portal-product-list>
    mode = "swap_product"
    currency = this._currency
    min-price = originalProduct.price
    products = window.PORTAL_PRODUCTS
    Listens: 'product-selected' -> _onProductSelected(product)
```

**In `_setupChooseOptions()` (configure view):**
```
<portal-choose-options>
    loadProduct(handle, {
      mode: 'edit',
      originalProduct: { variantId, productId, title, price }
    })
    Listens: 'product-configured' -> _onProductConfigured(detail)
    Listens: 'cancel' -> back to select view
```

### Events Dispatched

| Event | Bubbles | Detail | When |
|---|---|---|---|
| `swap-confirmed` | Yes | `{ swaps: {...confirmedSwaps}, subscriptionType }` | After confirming a swap or removing a swap |

### Swap Confirmation (Two Paths)

**Path 1: `_confirmSwap()`** (user clicks "Confirm Swap" button)
- Reads selection from `portal-choose-options.getSelection()`
- Falls back to `pendingProduct` for price/title/image

**Path 2: `_onProductConfigured(detail)`** (choose-options emits `product-configured`)
- Uses detail fields directly (variantId, title, price, image)

Both paths create the same swap data structure:
```
confirmedSwaps[swappingIndex] = {
    originalVariantId, originalProductId, originalTitle, originalPrice,
    quantity,
    newVariantId, newProductId, newTitle, newPrice, newImage,
    priceDifference: (newPrice - originalPrice),
    productIndex: swappingIndex
}
```
Then reset state, emit `swap-confirmed`, and render products view.

### Public Methods

| Method | Returns | Effect |
|---|---|---|
| `reset()` | void | Clears all state, renders products view |
| `getSwaps()` | `{...confirmedSwaps}` | Returns copy of confirmed swaps |

### How Drawer Uses This Component (Flow 1)

```
drawer._initializeTabComponents():
    swapTab.subscriptionType = editState.subscriptionType
    swapTab.timelineEntry = editState.timelineEntry
    swapTab.initialSwaps = editState.bundleSwaps   // restore pending swaps
    swapTab.currency = currency

drawer._bindTabComponentEvents():
    swapTab.on('swap-confirmed', (e) => {
        if bundle: editState.bundleSwaps = e.detail.swaps
        else: editState.productSwap = firstSwap
        updateEditSummary()
    })
```

---

## 2. `<portal-add-tab>`

**File:** `portal-add-tab-component.ts` | **Shadow DOM:** No | **Tag:** `portal-add-tab`

### Used In
- **Flow 1: edit_delivery** -- Add tab in the tabbed edit view

### Internal State

```
selectedProducts: []         // Array of added products { variantId, productId, title, price, quantity, image }
currentProduct: null         // Product being configured in choose-options
currentView: 'grid'         // 'grid' | 'configure'
_currency: 'USD'
```

### Properties & Attributes

| Property | Setter | Getter | Side Effect |
|---|---|---|---|
| `initialProducts` | Yes | No | Maps input array to `selectedProducts`, re-renders |
| `currency` | Yes | Yes | Stores currency code |

### Views & Navigation

```
┌──────────────┐   Select product    ┌──────────────────┐
│              │ ──────────────────>  │                  │
│     grid     │                     │    configure      │
│ (product list│  <────────────────  │ (variant options) │
│  + selected) │    Back button      │                  │
└──────────────┘                     └──────────────────┘
       │                                      │
       │  <────── Confirm addition ───────────┘
```

**`_renderGridView()`** -- Product grid with selected products list
- **Section 1** (if `selectedProducts.length > 0`): "Added Products (N)" header + list with remove buttons
- **Section 2**: "Add Products" header + product grid container
- Creates `<portal-product-list>` via `_setupProductGrid()`

**`_renderConfigureView()`** -- Variant/option configuration
- Back button -> returns to grid
- Header: "Configure" + product title
- Creates `<portal-choose-options>` via `_setupChooseOptions()`
- "Confirm" button in footer

### Child Components Created

**In `_setupProductGrid()` (grid view):**
```
<portal-product-list>
    mode = "add_products"
    currency = this._currency
    products = window.PORTAL_PRODUCTS
    Listens: 'product-selected' -> _onProductSelected(product)
```

**In `_setupChooseOptions()` (configure view):**
```
<portal-choose-options>
    loadProduct(handle, { mode: 'edit' })
    Listens: 'product-configured' -> _onProductConfigured(detail)
    Listens: 'cancel' -> back to grid view
```

### Events Dispatched

| Event | Bubbles | Detail | When |
|---|---|---|---|
| `products-changed` | Yes | `{ products: [...selectedProducts] }` | After adding or removing a product |

### Product Addition (Deduplication)

Both `_confirmAddition()` and `_onProductConfigured()`:
- Check if `selectedProducts` already has this `variantId`
- If yes: increment existing product's `quantity`
- If no: push new product object
- Emit `products-changed`, reset state, render grid

### Public Methods

| Method | Returns | Effect |
|---|---|---|
| `reset()` | void | Clears all state, renders grid view |
| `getProducts()` | `[...selectedProducts]` | Returns copy of selected products |

### How Drawer Uses This Component (Flow 1)

```
drawer._initializeTabComponents():
    addTab.currency = currency
    addTab.initialProducts = editState.additionalProducts   // restore pending additions

drawer._bindTabComponentEvents():
    addTab.on('products-changed', (e) => {
        editState.additionalProducts = e.detail.products
        updateEditSummary()
    })
```

---

## 3. `<portal-reschedule-tab>`

**File:** `portal-reschedule-tab-component.ts` | **Shadow DOM:** No | **Tag:** `portal-reschedule-tab`

### Used In
- **Flow 1: edit_delivery** -- Reschedule tab in the tabbed edit view

### Internal State

```
currentDate: null            // Original delivery date (Date object)
newDate: null                // Selected new date (string 'YYYY-MM-DD')
mode: 'current'              // 'current' | 'shift_all'
_timelineEntry: {}
```

### Properties & Attributes

| Property | Setter | Getter | Side Effect |
|---|---|---|---|
| `timelineEntry` | Yes | Yes | Calls `_extractCurrentDate()` -> parses datetime, re-renders |
| `initialReschedule` | Yes | No | Sets `newDate` and `mode` from object, re-renders |

### Single View (No Navigation)

`render()` produces a single view with:

1. **Current Delivery Date** -- formatted display (e.g., "Monday, February 11, 2026")
2. **New Delivery Date** -- HTML date input (min = tomorrow)
   - If `newDate` set: shows arrow with preview of new date
3. **Reschedule Mode** -- two radio buttons:
   - "This delivery only" (`current`)
   - "Shift all future deliveries" (`shift_all`)
4. **Summary** (if `newDate` set) -- "Moving delivery from X to Y" + clear button

### Events Dispatched

| Event | Bubbles | Detail | When |
|---|---|---|---|
| `reschedule-changed` | Yes | `{ newDate, mode, originalDate }` or `null` | Date changed, mode changed (if date set), or cleared |

### Internal Event Handlers

- Date input `change` -> `_onDateChange(value)`: sets `newDate`, emits event, re-renders
- Radio `change` -> `_onModeChange(value)`: sets `mode`, emits only if `newDate` exists, re-renders
- Clear button `click` -> `_clearReschedule()`: resets `newDate` and `mode`, emits `null`, re-renders

### Public Methods

| Method | Returns | Effect |
|---|---|---|
| `reset()` | void | Clears `newDate` and `mode`, re-renders |
| `getReschedule()` | `{ newDate, mode, originalDate }` or `null` | Returns current reschedule data |

### How Drawer Uses This Component (Flow 1)

```
drawer._initializeTabComponents():
    rescheduleTab.timelineEntry = editState.timelineEntry
    rescheduleTab.initialReschedule = editState.reschedule   // restore pending reschedule

drawer._bindTabComponentEvents():
    rescheduleTab.on('reschedule-changed', (e) => {
        editState.reschedule = e.detail
        updateEditSummary()
    })
```

### API Calls
None. Pure UI state. The actual reschedule API call (`POST /reschedule`) is made by the drawer, not this component.

---

## 4. `<portal-edit-summary>`

**File:** `portal-edit-summary-component.ts` | **Shadow DOM:** No | **Tag:** `portal-edit-summary`

### Used In
- **Flow 1: edit_delivery** -- Sticky price summary in tabbed edit view
- **Flow 5: add_products** (legacy) -- Summary with choose-options integration
- **Flow 6: swap_product** (legacy) -- Summary with choose-options integration

### Internal State

```
_editState: null             // Edit changes object (set by drawer)
_calculationResult: null     // Server price calculation response
_shippingState: null         // Shipping rates and selection
_loading: false              // Fetch in progress
_error: null                 // Fetch error message
_changesConfirmed: false     // User confirmed changes
_fetchTimeout: null          // Debounce timeout ID (150ms)
_lastFetchHash: null         // Hash for deduplication (prevents re-fetch if unchanged)
_fetchRequestId: 0           // Counter for stale response detection
```

### Properties & Attributes

| Property | Setter | Getter | Side Effect |
|---|---|---|---|
| `editState` | Yes | Yes | Resets `_changesConfirmed`, triggers `_debouncedFetch()` |
| `calculationResult` | Yes | Yes | Sets result directly, calls `_render()` |
| `shippingState` | Yes | Yes | Sets shipping options, calls `_render()` |
| `loading` | Yes | Yes | Sets loading flag, calls `_render()` |
| `changesConfirmed` | Yes | Yes | Sets confirmed flag, calls `_render()` |

### Server Fetch System

```
editState setter
    │
    ▼
_debouncedFetch()  (150ms debounce)
    │
    ▼
_getFetchHash()  -- builds hash from all change data
    │
    ├── Hash unchanged + result cached → skip fetch
    │
    └── Hash changed → _fetchCalculation()
            │
            ├── Increments _fetchRequestId (stale detection)
            ├── Sets _loading = true
            │
            ▼
        POST /apps/stackback-portal/calculate-edit-price?shop={shop}
          body: {
            subscriptionId, subscriptionType, deliveryIndex,
            productSwap, bundleSwaps, additionalProducts, shippingChange
          }
            │
            ▼
        Response:
          ├── Checks requestId === _fetchRequestId (discard stale)
          ├── Stores _calculationResult
          ├── If response has pendingUpdate → emits 'pending-update-found'
          └── _render()
```

### Rendered Output (`_render()`)

```
┌─────────────────────────────────────┐
│  Original Order              Paid   │  ← _renderOriginalOrderCard()
│  Delivery #2          $968.25       │     status badge: Paid (green) / Unpaid (red)
├─────────────────────────────────────┤
│  Additional Products :              │  ← _renderAdditionalProductsCard()
│  [img] Product Name x2    $50.00    │     each product with image, title, qty, price
├─────────────────────────────────────┤
│  Swaps :                            │  ← _renderSwapsCard()
│  [img] New Product x1     +$25.00   │     price diff: green (+) / red (-) / neutral
├─────────────────────────────────────┤
│  Shipping :                         │  ← _renderShippingCard()
│  ○ Standard     $5.00               │     radio buttons if multiple rates
│  ● Express      $15.00    +$10.00   │     shows difference from original
├─────────────────────────────────────┤
│  Total Due:              $85.00     │  ← or "Credit Applied:" if negative
├─────────────────────────────────────┤
│  [ Add to Cart ]                    │  ← CTA button (logic below)
└─────────────────────────────────────┘
```

### CTA Button Logic

```
_renderCtaButton(hasChanges, totalCharge):

  if editState.isChoosingOptions:
    → "Confirm Swap" or "Confirm Addition"        dispatches: 'confirm-clicked'

  else if _hasNewChanges() (any item without isExisting: true):
    if totalCharge > 0:
      → "Add to Cart" / "Confirm & Add to Cart"   dispatches: 'checkout-clicked'
    if totalCharge <= 0:
      → "Save Changes"                            dispatches: 'save-changes-clicked'

  else if _hasPendingUpdate() && !_hasNewChanges():
    → "Pending Payment" (DISABLED)

  else:
    → "Make Changes to Edit" (DISABLED)
```

**`_hasNewChanges()`**: checks productSwap, bundleSwaps, additionalProducts, reschedule for any item where `isExisting !== true`

**`_hasPendingUpdate()`**: checks `_changesConfirmed` or `_calculationResult.hasPendingUpdate`

### Events Dispatched

| Event | Bubbles | Detail | When |
|---|---|---|---|
| `confirm-clicked` | Yes | `{ editState, calculationResult }` | CTA with action='confirm' |
| `checkout-clicked` | Yes | `{ editState, calculationResult }` | CTA with action='checkout' |
| `save-changes-clicked` | Yes | `{ editState, calculationResult }` | CTA with action='save-changes' |
| `shipping-rate-changed` | Yes | `{ rate, rateTitle }` | User selects shipping radio |
| `pending-update-found` | Yes | `{ pendingUpdate }` | Server response includes pending update |

### Public Methods

| Method | Returns | Effect |
|---|---|---|
| `refresh()` | void | Clears hash, forces re-fetch |
| `reset()` | void | Clears all state, re-renders |
| `updateShippingState(state)` | void | Sets shipping state, triggers debounced fetch |
| `setLoading(bool)` | void | Sets loading state, re-renders |
| `getTotalCharge()` | number | Returns `_calculationResult?.totalCharge \|\| 0` |
| `hasConfirmedChanges()` | boolean | Returns `_changesConfirmed` |

### How Drawer Uses This Component (Flows 1, 5, 6)

```
drawer.updateEditSummary():
    summaryComponent.editState = {
        subscriptionId, subscriptionType, deliveryIndex,
        timelineEntry, productSwap, bundleSwaps,
        additionalProducts, reschedule,
        isChoosingOptions: bool,   // true in legacy choose-options flow
        isSwapMode: bool
    }
    summaryComponent.shippingState = this.shippingState
    summaryComponent.changesConfirmed = editState.changesConfirmed

drawer listens:
    'confirm-clicked'       → handleConfirmFromSummary()
    'checkout-clicked'      → handleCheckout()
    'save-changes-clicked'  → handleSaveChanges()
    'shipping-rate-changed' → updates shippingState + editState.shippingChange
    'pending-update-found'  → _restoreFromPendingUpdate()
```

### Global Dependencies
- `window.Shopify.shop` -- shop domain for API calls
- `window.SBWidgetUtils.formatPrice()` -- price formatting (fallback: `'$' + amount.toFixed(2)`)

---

## 5. `<portal-product-list>`

**File:** `portal-product-list-component.ts` | **Shadow DOM:** No | **Tag:** `portal-product-list`

### Used In
- **Flow 1: edit_delivery** -- Inside swap-tab (select view) and add-tab (grid view)
- **Flow 2: new_subscription** -- Main product grid
- **Flow 5: add_products** (legacy) -- Product grid
- **Flow 6: swap_product** (legacy) -- Product grid with min-price filtering

### Internal State

```
_products: []                // Full product array
_filteredProducts: []        // After filtering (search + filterProductIds)
_selectedProducts: []        // Selected variant IDs (for visual highlighting)
_filterProductIds: null      // When set, only show these product IDs
_searchDebounceTimer: null   // 300ms search debounce
_searchQuery: ''             // Current search input
```

### Observed HTML Attributes

| Attribute | Default | Purpose |
|---|---|---|
| `mode` | `"add_products"` | `"add_products"` \| `"swap_product"` \| `"new_subscription"` |
| `currency` | `"USD"` | Currency for price formatting |
| `min-price` | `0` | Minimum price (used only in `swap_product` mode) |
| `show-search` | `"true"` | Show/hide search input |

### Property Setters (JS)

| Property | Setter | Effect |
|---|---|---|
| `products` | Yes | Sets `_products`, triggers `_applyFilters()` + `_renderProductGrid()` |
| `selectedProducts` | Yes | Sets `_selectedProducts`, calls `_updateSelectionUI()` |
| `filterProductIds` | Yes | Sets `_filterProductIds`, triggers filtering + render |

### Filtering Logic (`_applyFilters()`)

```
1. Start with copy of _products
2. If filterProductIds set → keep only matching product IDs (GID numeric comparison)
3. For swap_product mode: products below minPrice are NOT removed from array,
   but are rendered as DISABLED cards in _renderProductCard()
```

### Search System

```
User types in search input
    │
    ▼
_onSearchInput() -- 300ms debounce
    │
    ├── Empty query → _applyFilters() + _renderProductGrid() (show all)
    │
    └── Has query → _searchProducts(query)
            │
            ├── GET /search/suggest.json?q=QUERY&resources[type]=product...
            │   (Shopify Predictive Search API)
            │
            ├── Transform results: standardize variantId to GID format
            ├── Apply filterProductIds if set
            ├── Render grid
            │
            └── On error: fallback to _filterLocal(query)
                    └── Simple case-insensitive title.includes(query)
```

### Product Card Rendering

Each card shows:
- Thumbnail image (48x48px, lazy loading)
- Product title (max 2 lines)
- Original price (strikethrough if discounted) + current price
- Discount badge (e.g., "-20%")
- "Select" button
- **Disabled states**: sold out, or below `min-price` in swap mode

Card has `data-*` attributes: `data-variant-id`, `data-product-id`, `data-handle`, `data-price`, `data-title`, `data-image`

### Events Dispatched

| Event | Bubbles | Detail | When |
|---|---|---|---|
| `product-selected` | Yes | `{ product, variantId, productId }` | User clicks "Select" on a product card |
| `search-changed` | Yes | `{ query, results }` | Search query changes |
| `products-loaded` | Yes | `{ count }` | After rendering product grid |

### Public Methods

| Method | Returns | Effect |
|---|---|---|
| `setProducts(products)` | void | Wrapper for `this.products = products` |
| `clearSelection()` | void | Resets `_selectedProducts`, updates UI |
| `highlightProduct(variantId)` | void | Highlights specific card, scrolls into view |
| `search(query)` | void | Programmatic search |
| `reset()` | void | Clears all state, reapplies filters, re-renders |

### How Parents Use This Component

**swap-tab (`_setupProductGrid()`):**
```
productList.setAttribute('mode', 'swap_product')
productList.setAttribute('currency', currency)
productList.setAttribute('min-price', originalProduct.price)
productList.products = window.PORTAL_PRODUCTS
productList.on('product-selected', (e) => _onProductSelected(e.detail.product))
```

**add-tab (`_setupProductGrid()`):**
```
productList.setAttribute('mode', 'add_products')
productList.setAttribute('currency', currency)
productList.products = window.PORTAL_PRODUCTS
productList.on('product-selected', (e) => _onProductSelected(e.detail.product))
```

**drawer (new_subscription):**
```
productList.setAttribute('mode', 'new_subscription')
productList.filterProductIds = window.PORTAL_SUBSCRIPTION_PRODUCT_IDS
productList.products = window.PORTAL_PRODUCTS
productList.on('product-selected', (e) => fetchProductDetails(e.detail.product.productId))
```

### Global Dependencies
- `window.PORTAL_PRODUCTS` -- passed as `products` property by parent
- Shopify Predictive Search API (`/search/suggest.json`) -- for search

---

## 6. `<portal-choose-options>`

**File:** `portal-choose-options-component.ts` | **Shadow DOM:** No | **Tag:** `portal-choose-options`

### Used In
- **Flow 1: edit_delivery** -- Inside swap-tab (configure view) and add-tab (configure view)
- **Flow 2: new_subscription** -- Standalone product configuration
- **Flow 5: add_products** (legacy) -- Non-standalone product configuration
- **Flow 6: swap_product** (legacy) -- Non-standalone swap configuration
- **Flow 10: choose_options** -- Standalone from new_subscription

### Internal State

```
_product: null               // Currently loaded product object
_lastHandle: null            // For retry on error
_purchaseOptions: []         // Subscription/bundle plan options
_originalProduct: null       // For swap mode: product being replaced
_variants: []                // Variant array from product

// Selection
_selectedVariantId: null
_selectedOptions: {}         // { optionName: value }
_quantity: 1
_selectedPlanType: 'one-time'   // 'one-time' | 'subscription' | 'bundle'
_selectedPlanCode: null
_selectedSubtype: null          // 'prepaid' | 'pay_as_you_go'
_selectedSubtypeConfig: null
_customDeliveries: null

// Class-level (shared across all instances)
static _productCache: {}    // Caches product fetches by handle
```

### Observed HTML Attributes

| Attribute | Default | Purpose |
|---|---|---|
| `mode` | `"edit"` | `"standalone"` (new subscription) \| `"edit"` (swap/add in delivery) |
| `currency` | `"USD"` | Currency code |
| `money-format` | `"${{amount}}"` | Price format string |
| `taxes-included` | `"false"` | Boolean for tax display |
| `locale-country` | `""` | Country code |

### Product Loading

```
loadProduct(handle, options = {})
    │
    ├── options.mode: 'standalone' | 'edit'
    ├── options.originalProduct: { variantId, productId, title, price }  (for swaps)
    │
    ├── Shows loading spinner
    ├── Checks static _productCache[handle]
    │
    ├── Cache miss:
    │   GET /apps/stackback-portal/product-fragment?handle={handle}
    │       → Parses HTML response
    │       → Extracts .drawer-product-data JSON (product data)
    │       → Extracts .drawer-purchase-options JSON (subscription plans)
    │       → Caches result
    │
    ├── Calls setProduct(productData, { purchaseOptions, originalProduct })
    ├── Emits 'product-loaded'
    │
    └── On error: shows retry button, emits 'product-load-error'
```

### Rendered Output

```
┌─────────────────────────────────────┐
│  [img]  Product Title               │  ← _renderProductInfo()
│         $29.99  -20%                │     original price (strikethrough) + current
├─────────────────────────────────────┤
│  Size:    [S ▾]                     │  ← _renderVariantSelectors()
│  Color:   [Red ▾]                   │     one dropdown per option (option1, option2, option3)
├─────────────────────────────────────┤
│  Quantity: [−] 1 [+]               │  ← _renderQuantitySelector()
├─────────────────────────────────────┤
│  Purchase Options:                  │  ← _renderPurchaseOptions()
│  <purchase-options-widget-v2>       │     ONLY in standalone mode
│  or <sb-plan-options>               │     hidden in edit mode
└─────────────────────────────────────┘
```

### Variant Selection Logic

```
User changes variant dropdown
    │
    ▼
_handleVariantChange()
    ├── Updates _selectedOptions[optionKey]
    ├── _updateSelectedVariant()
    │   └── Finds variant matching all selected options (option1, option2, option3)
    │       Updates _selectedVariantId
    │       Updates displayed price
    └── Emits 'selection-changed'
```

### Events Dispatched

| Event | Bubbles | Detail | When |
|---|---|---|---|
| `selection-changed` | Yes | `getSelection()` result | Variant, quantity, or plan changes |
| `product-loaded` | Yes | `{ handle, product }` | Product successfully loaded |
| `product-load-error` | Yes | `{ handle, error }` | Product fetch failed |
| `product-configured` | Yes | Selection details | Used by some parent flows |

### Public Methods

| Method | Returns | Effect |
|---|---|---|
| `loadProduct(handle, options)` | Promise | Async fetch + render product |
| `setProduct(product, options)` | void | Direct set product + purchase options |
| `getSelection()` | object | Returns current selection (see below) |
| `getSelectedVariantPrice()` | number | Current variant's price |
| `reset()` | void | Clears all state, re-renders |
| `static clearCache(handle?)` | void | Clears product cache (specific or all) |

### `getSelection()` Return Value

```
{
    variantId: string,           // Shopify GID
    productId: string,           // Shopify GID
    quantity: number,
    planType: 'one-time' | 'subscription',
    planCode: string | null,
    subtype: 'prepaid' | 'pay_as_you_go' | null,
    subtypeConfig: object | null,
    customDeliveries: number | null,
    price: number,               // variant price
    title: string,               // product + variant title
    image: string                // image URL
}
```

### Mode Differences

| Behavior | `mode="standalone"` | `mode="edit"` |
|---|---|---|
| Purchase options | Shown (`<purchase-options-widget-v2>`) | Hidden |
| Back button | Closes drawer | Navigates to previous action |
| CTA | "Add To Cart" in footer | CTA in edit-summary |
| Plan selection | User can pick subscription plans | Not available |

### Global Dependencies
- `window.SBWidgetUtils` -- price formatting, plan operations
- `window.PORTAL_PLAN_OPTIONS` -- subscription plan metadata (used by drawer before passing to component)

---

## 7. `<portal-start-bundle>`

**File:** `portal-start-bundle-component.ts` | **Shadow DOM:** No | **Tag:** `portal-start-bundle`

### Used In
- **Flow 3: start_bundle** -- Bundle selection grid
- **Flow 11: bundle_config** -- Bundle configuration (same component, different internal view)

### Internal State

```
_bundles: []                 // Array of all available bundles
_currentBundle: null         // Bundle being configured

// Selection state
_selectedProducts: {}        // { variantId: quantity } -- for mix-and-match
_selectedOption: null        // Selected plan option object
_paymentType: 'prepaid'     // 'prepaid' | 'pay_as_you_go'
_isSubscription: false       // Whether subscription mode selected
_customDeliveries: 2         // For customer-picks-duration plans
_planSelected: false         // Whether a valid plan is selected

// Bundle constraints
_minProducts: 1
_maxProducts: 10

// Shipping
_selectedShippingRate: null
_bundleHasSubOptions: false
```

### Observed HTML Attributes

| Attribute | Default | Purpose |
|---|---|---|
| `mode` | `"select"` | `"select"` (grid) \| `"configure"` (bundle config) |
| `currency` | `"USD"` | Currency code |

### Views & Navigation

```
┌──────────────────────┐    bundle-selected    ┌──────────────────────────────┐
│                      │ ───────────────────>  │                              │
│   Bundle Grid        │                       │   Bundle Configuration       │
│   (mode="select")    │  <─────────────────── │   (mode="configure")         │
│                      │    Back button         │                              │
└──────────────────────┘    (drawer adds)       └──────────────────────────────┘
                                                          │
                                                          ▼
                                                  ready-to-add event
                                                  (drawer handles cart)
```

**`_renderBundleGrid()`** (select mode):
- If no bundles: empty state with icon + message
- For each bundle: card with up to 4 product images, title, type badge ("Fixed" / "Mix & Match"), product count
- Click handler emits `bundle-selected`

**`_renderBundleConfig()`** (configure mode):
- Bundle header (image + title + type badge)
- `<sb-bundle-products>` -- product selection/display
- `<sb-bundle-mode>` -- one-time vs subscribe toggle
- `<sb-plan-options>` -- subscription plan picker (hidden until subscribe selected)
- `<sb-shipping-estimator>` -- shipping rates (prepaid only)
- `<sb-sticky-bar>` -- price display + "Add to Cart" CTA

### Child Components (in configure mode)

```
<sb-bundle-products>        Products selector (mix-and-match) or display (fixed)
<sb-bundle-mode>            One-time / Subscribe toggle
<sb-bundle-payment-toggle>  Prepaid / Pay-as-you-go toggle
<sb-plan-options>           Plan frequency picker
<sb-shipping-estimator>     Shipping rate calculator
<sb-sticky-bar>             Sticky footer with price + CTA
```

### Bundle Initialization (`_initBundleState()`)

```
For fixed bundles:
    _selectedProducts = all bundle products with quantities
    _minProducts = _maxProducts = products.length

For mix-and-match:
    _selectedProducts = {}  (empty, user picks)
    _minProducts and _maxProducts from bundle_config
```

### Configuration Event Flow

```
Mix-and-match product add/remove
    → _onBundleSelectionChange()
    → Update pricing + sticky bar
    → If min products reached: show mode picker

Mode change (one-time ↔ subscribe)
    → Show/hide plan options section
    → Update pricing

Plan selected
    → _handlePlanSelected()
    → Show shipping (if prepaid)
    → Update pricing + sticky bar

Shipping resolved
    → Store _selectedShippingRate
    → Update pricing + sticky bar

Sticky bar CTA clicked
    → Validate selection
    → _handleAddToCart()
    → Emit 'ready-to-add'
```

### Events Dispatched

| Event | Bubbles | Detail | When |
|---|---|---|---|
| `bundle-selected` | Yes | `{ bundleCode, bundle }` | User clicks bundle card in grid |
| `selection-changed` | Yes | `getSelection()` result | Any selection change |
| `ready-to-add` | Yes | `{ bundle, variantId, quantity, properties, selectedProducts, selectedOption, paymentType, isSubscription, customDeliveries, total }` | User confirms bundle for cart |

### `ready-to-add` Detail -- Cart Properties

The `properties` object in the event contains everything needed for the Shopify cart line item, built by `SBWidgetUtils.buildBundleCartProperties()`:
- Bundle code, type, selected products map
- Option code, payment method, custom deliveries
- Shipping properties (if prepaid)

### Public Methods

| Method | Returns | Effect |
|---|---|---|
| `loadBundles(bundles)` | void | Populates grid, sets mode to "select" |
| `loadBundle(bundleCode)` | Promise | Fetches bundle details, renders config view |
| `getSelection()` | object | Returns current bundle selection state |
| `reset()` | void | Clears all state, renders grid |

### How Drawer Uses This Component (Flows 3, 11)

```
drawer.renderStartBundleGrid():
    startBundle = document.createElement('portal-start-bundle')
    startBundle.currency = currency
    startBundle.loadBundles(window.PORTAL_BUNDLES)

    startBundle.on('bundle-selected', (e) => {
        drawer.currentBundle = e.detail.bundle
        drawer.currentAction = 'bundle_config'
        drawer.titleEl.textContent = bundle.title
        startBundle.loadBundle(bundleCode)
        drawer.addBackButton(() => renderStartBundleGrid())
    })

    startBundle.on('ready-to-add', (e) => {
        portal-cart.addItem({ variantId, quantity: 1, properties })
        notification + close drawer + open cart
    })
```

### API Calls

| Endpoint | When |
|---|---|
| `GET /apps/stackback-portal/bundle-fragment?code={code}` | `loadBundle()` -- fetches bundle details |

### Global Dependencies
- `window.PORTAL_PRODUCTS` -- product images/prices for enrichment
- `window.PORTAL_BUNDLES` -- passed via `loadBundles()`
- `window.SBWidgetUtils` -- `calculateBundleSubtotal()`, `applyBundlePricing()`, `calculatePaymentSummary()`, `buildBundleCartProperties()`, `formatPrice()`, `formatFrequency()`, `getShippingProperties()`, `getPaymentMethodFromConfig()`

---

## 8. `<portal-cart>`

**File:** `portal-cart-component.ts` | **Shadow DOM:** Yes | **Tag:** `portal-cart`

### Used In
- **Flow 1: edit_delivery** -- Displays order edits after checkout
- **Flow 2: new_subscription** -- Receives new subscription items
- **Flow 3: start_bundle** -- Receives bundle items
- **Flow 10: choose_options** -- Receives standalone product adds
- **Independent** -- Always present, manages its own state from Shopify cart

### Internal State

```
_isOpen: boolean             // Drawer visibility
_cart: object | null         // Current cart state from /cart.js
_products: array             // Product catalog for bundle lookups
_productsLoaded: boolean     // Prevents re-fetching product catalog
```

### Observed HTML Attributes

| Attribute | Default | Purpose |
|---|---|---|
| `currency` | `"USD"` | Currency for price formatting |
| `checkout-url` | `"/checkout"` | Checkout page URL |

### Shadow DOM Structure

```
#shadow-root
├── <style>                              (750+ lines, scoped CSS)
└── <div class="cart-overlay">
    └── <div class="cart-drawer">         (right-side panel, max-width 420px)
        ├── <div class="cart-header">
        │   ├── <h3> "Your Cart"
        │   └── <button class="cart-close"> ×
        ├── <div class="cart-content">
        │   ├── <div class="cart-empty">   "Your cart is empty"
        │   └── <div class="cart-items">   (dynamically rendered sections)
        └── <div class="cart-footer">
            ├── <div class="cart-total">
            ├── <a class="cart-checkout-btn"> "Checkout"
            └── <button class="cart-continue-btn"> "Continue Shopping"
```

### Item Classification (`_getItemType()`)

```
Priority 1: props._sb_edit exists OR props._edit_source === 'portal'
    → type: 'order_edit'

Priority 2: Parse props._sb JSON → sb.po === 'bundle'
    → type: 'bundle'

Priority 3: Parse props._sb JSON → sb.pt === 'subscription'
    → type: 'subscription'

Fallback:
    → type: 'regular'
```

### Cart Item Properties Parsed

| Property | Format | Contains |
|---|---|---|
| `_sb_edit` | JSON string | `{ sid, st, di, ui }` -- subscription ID, type, delivery index, update index |
| `_sb` | JSON string | `{ po, pt }` -- purchase option type, purchase type |
| `_product_swap` | JSON string | Single product swap data |
| `_bundle_swaps` | JSON string | `{ [index]: swapData }` -- bundle swaps by position |
| `_additional_products` | JSON string | Array of additional products |
| `_selected_products` | JSON string | `{ variantId: qty }` or `{ variantId: [qty, price] }` -- bundle composition |
| `_edit_source` | string | `"portal"` -- marks portal edits |

### Rendered Sections

**Order Edits Section** (collapsed by default):
```
Grouped by "{subId}-{deliveryIndex}" key

For each edit group:
├── Header: "Delivery #X" + "Subscription #Y"
├── Swap card (if _product_swap):
│   Original product → "Swap With" → New product + price difference
├── Bundle swaps (if _bundle_swaps):
│   For each index: "Position N" original → new with price delta
├── Additional products (if _additional_products):
│   Product cards with images, titles, prices
└── "Remove Edit" button
```

**New Purchases Section** (expanded by default):
```
Grouped by type: subscription, bundle, regular

For each group:
├── Header with type label + badge
├── If bundle: _renderBundleProductCards()
│   └── Reads _selected_products, looks up each variant in _products
│       Renders individual product cards
└── Else: _renderSingleProductCard()
    └── Thumbnail, title, prices, discount badge, delete button
```

### Product Catalog Loading (`_ensureProductsLoaded()`)

```
Check window.PORTAL_PRODUCTS → use if available
    │
    └── Check sessionStorage('portalProducts') → parse and use
            │
            └── GET /products.json?limit=250
                    → Flatten products into variant-array format
                    → Store in window.PORTAL_PRODUCTS and sessionStorage
```

### Remove Edit Flow

```
User clicks "Remove Edit" on order edit item
    │
    ▼
_clearPendingEdit(props)
    │
    ├── Parse _sb_edit → extract { sid, st, di, ui }
    │
    └── POST /apps/stackback-portal/clear-pending-edit?shop={shop}
        body: { subscriptionId, subscriptionType, deliveryIndex, updateIndex }
            │
            ▼
removeItem(key)
    └── POST /cart/change.js { id: key, quantity: 0 }
```

### Events Dispatched

| Event | Bubbles+Composed | Detail | When |
|---|---|---|---|
| `cart-opened` | Yes | none | Drawer opens |
| `cart-closed` | Yes | none | Drawer closes |
| `cart-updated` | Yes | `{ cart }` | Any cart change |
| `item-added` | Yes | `{ items }` | After successful add |
| `item-removed` | Yes | `{ key }` | After item removal |

Also dispatches camelCase versions on `window` for backward compatibility:
`portalCartOpened`, `portalCartClosed`, `portalCartUpdated`, `portalCartItemAdded`, `portalCartItemRemoved`

### Public Methods

| Method | Returns | Effect |
|---|---|---|
| `open()` | Promise | Opens drawer, fetches cart, renders items |
| `close()` | void | Closes drawer, restores body scroll |
| `addItem(options)` | Promise<cart\|null> | Adds item to Shopify cart |
| `removeItem(key)` | Promise | Removes item (calls `updateQuantity(key, 0)`) |
| `updateQuantity(key, qty)` | Promise<cart\|null> | Updates item quantity |
| `refresh()` | Promise<cart\|null> | Fetches cart and re-renders |

### `addItem(options)` Detail

```
options: {
    variantId: string,       // Shopify variant ID (GID or numeric)
    quantity: number,        // default 1
    properties: object,      // Line item properties (default {})
    showNotification: bool,  // default true
    buttonElement: element   // Button to show loading state
}

Flow:
1. Extract numeric ID from GID
2. If no properties: check for <purchase-options-widget-v2> on page, use widget.cartProperties
3. POST /cart/add.js { items: [{ id, quantity, properties }] }
4. refresh() → _updateUI() → _renderItems()
5. Show notification + emit 'item-added'
```

### External UI Updates (`_updateUI()`)

Updates elements OUTSIDE the shadow DOM:
- `[data-cart-count]` -- sets textContent to `item_count`
- `[data-cart-total]` -- sets textContent to formatted total price

### Event Listeners

- Close button click -> `close()`
- Continue shopping click -> `close()`
- Overlay click (outside drawer) -> `close()`
- Escape key -> `close()` (document-level)
- Remove buttons `[data-remove-key]` -> clear pending edit (if order edit) + remove item
- Section toggle buttons `[data-toggle-section]` -> expand/collapse sections
- Quantity buttons `[data-qty-action]` -> increment/decrement quantity (min 1)

### API Calls

| Endpoint | Method | When |
|---|---|---|
| `GET /cart.js` | GET | `refresh()`, `open()` |
| `POST /cart/add.js` | POST | `addItem()` |
| `POST /cart/change.js` | POST | `updateQuantity()`, `removeItem()` |
| `GET /products.json?limit=250` | GET | `_ensureProductsLoaded()` (fallback) |
| `POST /apps/stackback-portal/clear-pending-edit` | POST | Before removing order edit items |

### Global Dependencies
- `window.Shopify.shop` -- shop domain
- `window.PORTAL_CONFIG.shop` -- fallback shop domain
- `window.PORTAL_PRODUCTS` -- product catalog (primary source)
- `sessionStorage('portalProducts')` -- product catalog (secondary cache)

---

## Cross-Reference: Components by Flow

| Flow | Components Used |
|---|---|
| **1. edit_delivery** | `portal-swap-tab`, `portal-add-tab`, `portal-reschedule-tab`, `portal-edit-summary`, `portal-product-list` (inside tabs), `portal-choose-options` (inside tabs), `portal-cart` (post-checkout) |
| **2. new_subscription** | `portal-product-list` (mode=new_subscription), `portal-choose-options` (standalone), `portal-cart` (add to cart) |
| **3. start_bundle** | `portal-start-bundle` (grid), `portal-cart` (add to cart) |
| **4. menu** | None (raw HTML action boxes) |
| **5. add_products** (legacy) | `portal-product-list`, `portal-choose-options` (edit mode), `portal-edit-summary` |
| **6. swap_product** (legacy) | `portal-product-list` (swap_product mode), `portal-choose-options` (edit mode, isSwap), `portal-edit-summary` |
| **7. reschedule** | None (raw HTML form in drawer) |
| **8. cancel** | None (raw HTML form in drawer) |
| **9. pause** | None (confirm dialog or raw HTML form) |
| **10. resume** | None (raw HTML form in drawer) |
| **11. bundle_config** | `portal-start-bundle` (configure mode, same element as Flow 3) |
