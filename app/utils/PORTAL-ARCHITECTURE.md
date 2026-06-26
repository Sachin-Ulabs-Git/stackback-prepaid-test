# Portal Drawer Architecture

Complete reference doc for all portal-drawer states, flows, and component interactions.

---

## Drawer Action State Machine

The drawer's `currentAction` property determines which view is rendered. There are 13 possible states:

```
                    ┌─────────────────────────────────────────────────────┐
                    │                  ENTRY POINTS                       │
                    │                                                     │
                    │  data-action-event → openActionDrawer event         │
                    │  data-action="resume|cancel|pause" → direct click   │
                    │  openNewSubscriptionDrawer() → openActionDrawer     │
                    │  openStartBundleDrawer() → openActionDrawer         │
                    └────────────────┬────────────────────────────────────┘
                                     │
                                     ▼
                              portal-drawer.open(data)
                                     │
                    ┌────────────────┼──────────────────────┐
                    │                │                      │
                    ▼                ▼                      ▼
           new_subscription    start_bundle           edit_delivery
                 │                   │                      │
                 ▼                   ▼                      ▼
          choose_options ←    bundle_config         Tabbed View (swap|add|reschedule)
                 │                   │                      │
                 ▼                   ▼                      ▼
          Add to Cart          Add to Cart           edit_summary → Cart or Save
                                                           │
                                                    ┌──────┤
                                                    ▼      ▼
                                              Checkout   Direct Save

   Subscription-Level Actions (outside drawer or from menu):
        cancel        pause         resume         reschedule
           │            │              │                │
           ▼            ▼              ▼                ▼
     Cancel Form    confirm()    Resume Form     Reschedule Form
           │         dialog          │                │
           ▼            │            ▼                ▼
     POST /cancel  POST /pause  POST /resume   POST /reschedule
```

---

## Component Hierarchy (All States)

```
<portal-drawer>                           ← Orchestrator (no shadow DOM)
│
├── [edit_delivery] Tabbed Edit View
│   ├── Tab Bar (raw HTML buttons: Swap | Add | Reschedule)
│   ├── <portal-swap-tab>
│   │   ├── Products View (list of current products)
│   │   ├── Select View → <portal-product-list mode="swap_product">
│   │   └── Configure View → <portal-choose-options>
│   ├── <portal-add-tab>
│   │   ├── Grid View → <portal-product-list mode="add_products">
│   │   └── Configure View → <portal-choose-options>
│   ├── <portal-reschedule-tab>
│   │   └── Date picker + mode radios (self-contained HTML)
│   └── <portal-edit-summary> (sticky footer)
│
├── [new_subscription] Product Grid
│   └── <portal-product-list mode="new_subscription">
│       → navigates to choose_options
│
├── [start_bundle] Bundle Grid
│   └── <portal-start-bundle mode="select">
│       → navigates to bundle_config
│
├── [bundle_config] Bundle Configuration
│   └── <portal-start-bundle mode="configure">  (same element, internal view change)
│
├── [choose_options] Standalone Product Config
│   └── <portal-choose-options mode="standalone">
│
├── [menu] Action Menu (legacy)
│   └── Action boxes: Add Products | Swap Product | Reschedule
│       → navigates to add_products, swap_product, or reschedule
│
├── [add_products] Legacy Add Flow
│   └── <portal-product-list mode="add_products">
│       → navigates to choose_options (non-standalone)
│
├── [swap_product] Legacy Swap Flow
│   └── Current product card + <portal-product-list mode="swap_product">
│       → navigates to choose_options (non-standalone, isSwap)
│
├── [reschedule] Standalone Reschedule Form
│   └── Date picker + mode radios + footer buttons
│
├── [cancel] Cancellation Form
│   └── Reason dropdown + notes textarea + policy display + footer buttons
│
├── [pause] Pause (NOT FULLY IMPLEMENTED in drawer)
│   └── Duration select + footer buttons (shows "coming soon")
│
└── [resume] Resume Form
    └── Date picker + time picker + footer buttons

<portal-cart>                             ← Cart drawer (HAS shadow DOM, independent)
└── Collapsible sections: Order Edits / New Purchases
```

---

## State Ownership

### `portal-drawer` -- Central State Owner

```
editState = {
  key: string              // "{subscriptionId}-{deliveryIndex}" -- cache key
  subscriptionId: string
  subscriptionType: 'subscription' | 'bundle'
  deliveryIndex: number
  timelineEntry: object    // Full delivery data from timeline

  // === Accumulated changes ===
  productSwap: object|null         // Single-product swap (mutually exclusive with bundleSwaps)
  bundleSwaps: { [index]: swap }   // Bundle product swaps (mutually exclusive with productSwap)
  additionalProducts: array        // Products to add
  removedProducts: array           // Products to remove
  quantityChanges: array           // Quantity modifications
  shippingChange: object|null      // Shipping rate change
  reschedule: object|null          // { newDate, mode }

  // === Confirmation tracking ===
  calculatedResult: object|null    // Server calculation result
  changesConfirmed: boolean        // Has been saved to DB
  confirmedUpdateIndex: number|null // Index in timeline updates array
}
```

Each change item has an `isExisting: boolean` flag -- `true` means restored from a pending update in the timeline, `false` means new user action.

Other drawer state:
- `bundleState`: `{ selectedProducts, selectedOption, paymentType, isSubscription }` -- for start_bundle flow
- `shippingState`: Shipping rates and selection -- for edit_delivery checkout
- `currentProduct`: Product being configured in choose_options
- `currentBundle`: Bundle being configured in bundle_config
- `selectedProducts`: Array of products selected in legacy add flow
- `activeTab`: `'swap' | 'add' | 'reschedule'` -- for tabbed edit view

### Tab Components -- Local State Only

| Component | Internal State | Output Event |
|---|---|---|
| `portal-swap-tab` | `confirmedSwaps`, `swappingIndex`, `currentView`, `pendingProduct` | `swap-confirmed` |
| `portal-add-tab` | `selectedProducts`, `currentProduct`, `currentView` | `products-changed` |
| `portal-reschedule-tab` | `newDate`, `mode` | `reschedule-changed` |

### `portal-edit-summary` -- Derived/Calculated State

Receives `editState` from drawer, fetches server-side price calculation, renders breakdown. Does NOT own any edit data.

### `portal-cart` -- Independent State

Reads from Shopify `/cart.js` API. Parses `_sb_edit` line item properties to display order edit details. No direct communication with drawer.

---

## Entry Points & Triggers

### 1. `data-action-event` Attribute (Delivery-Level Actions)

Buttons in `<portal-deliveries-section>` have a `data-action-event` attribute containing JSON. A document-level click handler parses the JSON and dispatches `openActionDrawer`.

```
<button data-action-event='{"action":"edit_delivery","subscriptionId":"123","deliveryIndex":2,...}'>
    │
    ▼
document click handler → JSON.parse(attr) → window.dispatchEvent('openActionDrawer', parsed)
    │
    ▼
portal-drawer.open(data)
```

Used for: `edit_delivery`, `edit_delivery` with `defaultTab: 'swap'`

### 2. `data-action` Attribute (Subscription-Level Actions)

Buttons in `<portal-progress-component>` and other areas have `data-action`, `data-id`, `data-type` attributes.

```
<button data-action="resume" data-id="123" data-type="subscription">
    │
    ▼
document click handler:
  resume → opens drawer, calls renderResume()
  cancel → opens drawer, calls renderCancel()
  pause  → NO drawer, shows confirm() dialog, calls API directly
```

### 3. Portal Template Functions

Functions in `portal-templates.ts` dispatch `openActionDrawer` events:

```
openNewSubscriptionDrawer()  → { action: 'new_subscription' }
openStartBundleDrawer()      → { action: 'start_bundle' }
```

Triggered from portal menu buttons.

### 4. `openActionDrawer` Window Event

All entry points converge here. The drawer listens via `window.addEventListener('openActionDrawer')`.

---

## Flow 1: `edit_delivery` (Tabbed View)

### Phase 1: Opening

```
open(data) where data.action === 'edit_delivery'
    │
    ├── Creates cache key: "{subId}-{deliveryIndex}"
    ├── If same key → preserve editState, restore selectedProducts
    ├── If different key → resetEditState(), then restorePendingUpdates(timelineEntry)
    │   └── Scans timelineEntry.updates[] for pending (payment_status === 'pending')
    │       and hydrates editState.productSwap/bundleSwaps/additionalProducts/shippingChange
    │       with isExisting: true
    ├── Sets currentAction = 'edit_delivery'
    └── Calls renderTabbedEditView()
```

### Phase 2: Initializing Tabs

```
renderTabbedEditView()
    ├── Renders tab bar HTML (Swap | Add | Reschedule)
    ├── Creates 3 tab custom elements (hidden by default)
    ├── _initializeTabComponents()
    │   ├── swap-tab.subscriptionType = editState.subscriptionType
    │   ├── swap-tab.timelineEntry = timelineEntry
    │   ├── swap-tab.initialSwaps = editState.bundleSwaps
    │   ├── add-tab.currency = currency
    │   ├── add-tab.initialProducts = editState.additionalProducts
    │   ├── reschedule-tab.timelineEntry = timelineEntry
    │   └── reschedule-tab.initialReschedule = editState.reschedule
    ├── _bindTabComponentEvents()
    ├── _showTab(activeTab)
    └── updateEditSummary()
```

### Phase 3: Tab Switching

```
User clicks tab button → switchTab(tabName)
    ├── this.activeTab = tabName
    ├── Toggle CSS 'active' class on tab buttons
    └── _showTab(tabName)
        └── display:block on active, display:none on others
        └── NO re-rendering -- state is preserved in each tab component
```

### Event Flow: Tab -> Drawer -> Summary

**Swap Tab:**
```
User confirms swap in configure view
    │
    ▼
swap-tab dispatches: 'swap-confirmed'
  detail: { swaps: { [index]: { originalVariantId, newVariantId, newTitle, newPrice, ... } }, subscriptionType }
    │
    ▼
portal-drawer listener:
  if subscriptionType === 'bundle':
    editState.bundleSwaps = e.detail.swaps
    editState.productSwap = null
  else:
    editState.productSwap = firstSwap
    editState.bundleSwaps = {}
  updateEditSummary()
```

**Add Tab:**
```
User confirms addition
    │
    ▼
add-tab dispatches: 'products-changed'
  detail: { products: [{ variantId, productId, title, price, quantity, image }] }
    │
    ▼
portal-drawer listener:
  editState.additionalProducts = e.detail.products
  updateEditSummary()
```

**Reschedule Tab:**
```
User picks date / changes mode
    │
    ▼
reschedule-tab dispatches: 'reschedule-changed'
  detail: { newDate, mode, originalDate } | null (if cleared)
    │
    ▼
portal-drawer listener:
  editState.reschedule = e.detail
  updateEditSummary()
```

### Edit Summary Flow

```
updateEditSummary()
    │
    ▼
Sets summaryComponent.editState = {
  subscriptionId, subscriptionType, deliveryIndex,
  timelineEntry, productSwap, bundleSwaps,
  additionalProducts, reschedule,
  isChoosingOptions: false, isSwapMode: false
}
    │
    ▼
edit-summary setter triggers _debouncedFetch() (150ms debounce)
    │
    ▼
POST /apps/stackback-portal/calculate-edit-price
  body: { subscriptionId, subscriptionType, deliveryIndex,
          productSwap, bundleSwaps, additionalProducts, shippingChange }
    │
    ▼
Server returns: { totalCharge, breakdown, hasPendingUpdate, pendingUpdate? }
    │
    ▼
edit-summary._render()
  ├── Card 1: Original Order Total (Paid/Unpaid badge)
  ├── Card 2: Additional Products (images + prices)
  ├── Card 3: Swap Products (price diff: +/-)
  ├── Card 4: Shipping Rate Selection (if shippingState has rates)
  ├── Total Row: "Total Due" or "Credit Applied"
  └── CTA Button
```

### CTA Button Logic

```
if isChoosingOptions:
  → "Confirm Swap" or "Confirm Addition"  (action: 'confirm')

else if hasNewChanges (any item with isExisting: false):
  if totalCharge > 0:
    → "Add to Cart" or "Confirm & Add to Cart"  (action: 'checkout')
  if totalCharge <= 0:
    → "Save Changes"  (action: 'save-changes')

else if hasPendingUpdate && !hasNewChanges:
  → "Pending Payment" (disabled)

else:
  → "Make Changes to Edit" (disabled)
```

### Summary -> Drawer (Upward Events)

```
CTA button clicked
    │
    ▼
edit-summary dispatches one of:
  ├── 'confirm-clicked'      → drawer.handleConfirmFromSummary()
  ├── 'checkout-clicked'     → drawer.handleCheckout()
  ├── 'save-changes-clicked' → drawer.handleSaveChanges()
  ├── 'shipping-rate-changed'→ drawer updates shippingState + editState.shippingChange
  └── 'pending-update-found' → drawer._restoreFromPendingUpdate()
```

### Checkout Flow (Add to Cart)

```
handleCheckout()
    │
    ├── Phase 1: If no shipping rate selected
    │   ├── fetchShippingRates()
    │   │   └── POST /apps/stackback-portal/calculate-edit-shipping
    │   │       body: { subscriptionId, subscriptionType, products: [merged product list] }
    │   │       returns: { availableRates, originalShippingCost }
    │   └── Updates shippingState → re-renders summary with rate picker
    │   └── RETURN (user must click again after selecting rate)
    │
    └── Phase 2: Shipping selected → addAllChangesToCart()
        │
        ├── _removeExistingEditFromCart(subscriptionId, deliveryIndex)
        │   └── GET /cart.js → find item with matching _sb_edit → POST /cart/change.js qty:0
        │
        ├── _savePendingUpdate()
        │   └── POST /apps/stackback-portal/confirm-edit
        │       body: { subscriptionId, subscriptionType, deliveryIndex,
        │               productSwap, bundleSwaps, additionalProducts, shippingChange }
        │       returns: { totalCharge, updateIndex, useConsolidatedPricing }
        │
        ├── Build cart properties:
        │   _sb_edit:  JSON { sid, st, di, ui, tc, lt:"modified" }
        │   _product_swap: JSON (if single swap)
        │   _bundle_swaps: JSON (if bundle swaps)
        │   _additional_products: JSON (if additions)
        │   _sb_ship: JSON { svc, ppd } (if shipping selected)
        │   _use_consolidated_pricing: "true"/"false"
        │   _edit_source: "portal"
        │
        ├── POST /cart/add.js
        │   items: [{ id: dummyVariantId, quantity: 1, properties }]
        │
        └── portal-cart.refresh()
```

### Save Changes Flow (Credit/Refund -- No Cart)

```
handleSaveChanges()
    │
    └── confirmChanges()
        └── POST /apps/stackback-portal/confirm-edit
            body: { subscriptionId, subscriptionType, deliveryIndex,
                    productSwap, bundleSwaps, additionalProducts,
                    removedProducts, quantityChanges, shippingChange,
                    totalCharge, useConsolidatedPricing, breakdown }
            │
            ▼
        On success:
          ├── editState.changesConfirmed = true
          ├── _markAllItemsAsExisting()
          ├── resetEditState()
          ├── close drawer
          └── showNotification("Changes saved! Credit applied.")
```

---

## Flow 2: `new_subscription`

### Trigger
```
Portal menu button → openNewSubscriptionDrawer() → openActionDrawer { action: 'new_subscription' }
```

### Open Routing
```
open(data) where data.action === 'new_subscription'
    ├── showDrawer()
    ├── currentAction = 'new_subscription'
    ├── Does NOT set editState (no subscription/delivery context)
    └── renderNewSubscriptionProducts()
```

### Render Flow
```
renderNewSubscriptionProducts()
    ├── Title: "Start New Subscription"
    ├── Summary: hidden
    ├── Footer: none
    ├── Creates <portal-product-list mode="new_subscription">
    │   ├── products = window.PORTAL_PRODUCTS
    │   └── filterProductIds = window.PORTAL_SUBSCRIPTION_PRODUCT_IDS
    │
    └── Listens: 'product-selected'
            │
            ▼
        fetchProductDetails(product.productId)
            │
            ├── GET /products/{handle}.js  (Shopify storefront API)
            ├── Enriches with variant data, options
            └── Enriches with purchase options from window.PORTAL_PLAN_OPTIONS
                │
                ▼
            openChooseOptionsForProduct(enrichedProduct)
                ├── currentAction = 'choose_options'
                ├── currentData = { standalone: true }
                ├── Resets selectedProducts and editState
                └── renderChooseOptions(product, { isStandalone: true })
                        │
                        ▼
                    (See Flow 10: choose_options)
```

### Completion
Product is added to cart via the standalone choose_options flow. Drawer closes.

---

## Flow 3: `start_bundle`

### Trigger
```
Portal menu button → openStartBundleDrawer() → openActionDrawer { action: 'start_bundle' }
```

### Open Routing
```
open(data) where data.action === 'start_bundle'
    ├── showDrawer()
    ├── currentAction = 'start_bundle'
    ├── Does NOT set editState
    └── renderStartBundleGrid()
```

### Render Flow
```
renderStartBundleGrid()
    ├── Title: "Start Bundle"
    ├── Summary: hidden
    ├── Footer: none
    ├── resetBundleState()  → { selectedProducts: {}, selectedOption: null,
    │                            paymentType: 'prepaid', isSubscription: true }
    ├── Creates <portal-start-bundle> component
    │   ├── currency set
    │   └── loadBundles(window.PORTAL_BUNDLES)
    │
    ├── Listens: 'bundle-selected'
    │       │
    │       ▼
    │   this.currentBundle = e.detail.bundle
    │   currentAction = 'bundle_config'
    │   Title = bundle name
    │   startBundle.loadBundle(bundleCode)  → component switches to config view
    │   addBackButton() → returns to renderStartBundleGrid()
    │
    └── Listens: 'ready-to-add'
            │
            ▼
        portal-cart.addItem({
          variantId: e.detail.variantId,
          quantity: 1,
          properties: e.detail.properties
        })
            │
            ├── Success: notification + close drawer + open cart
            └── Failure: error notification
```

### `bundle_config` State

Not a separately triggered action. Set when a bundle is selected within `start_bundle`. The `<portal-start-bundle>` component internally switches from its grid view to its configuration view. The drawer just:
- Tracks `currentAction = 'bundle_config'`
- Updates the title
- Adds a back button to return to grid

---

## Flow 4: `menu` (Legacy Action Menu)

### Trigger
Falls through to default case in `open()` when action is NOT `new_subscription`, `start_bundle`, or `edit_delivery`. Typically triggered with `action: 'menu'` or an unrecognized action.

### Open Routing
```
open(data) where data.action falls to default
    ├── showDrawer()
    ├── Sets up editState (subscriptionId, deliveryIndex, timelineEntry)
    ├── Restores pending updates from timeline
    ├── currentAction = 'menu'
    └── renderActionMenu()
```

### Render Flow
```
renderActionMenu()
    ├── Title: "Edit Delivery #" + deliveryIndex
    ├── Summary: shown (via updateEditSummary()) if pending changes exist
    ├── Footer: none
    │
    ├── Renders 3 action boxes:
    │   ├── [data-action="add_products"]  "Add Products" / "Add more items to this delivery"
    │   ├── [data-action="swap_product"]  "Swap Product" / "Replace with a different product"
    │   └── [data-action="reschedule"]    "Reschedule" / "Change delivery date"
    │
    └── Click handler on each box → navigateToAction(action)
            │
            ▼
        Switch router dispatches to:
          'add_products'  → renderAddProducts()     (Flow 5)
          'swap_product'  → renderSwapProduct()     (Flow 6)
          'reschedule'    → renderReschedule()      (Flow 7)
```

---

## Flow 5: `add_products` (Legacy Standalone)

### Trigger
From action menu `navigateToAction('add_products')`.

### Render Flow
```
renderAddProducts()
    ├── Title: "Add Products"
    ├── Summary: hidden
    ├── Footer: none
    ├── Back button → navigateBack() → renderActionMenu()
    ├── Shows delivery info: "Delivery #" + deliveryIndex
    ├── Restores previously selected products from editState.additionalProducts
    ├── Creates <portal-product-list mode="add_products">
    │   └── products = window.PORTAL_PRODUCTS
    │
    └── Listens: 'product-selected'
            │
            ▼
        renderChooseOptions(product)  (non-standalone, isSwap: false)
            │
            ▼
        User configures variant → handleConfirmFromSummary()
            ├── Adds to selectedProducts and editState.additionalProducts
            └── navigateToAction('edit_summary')
```

---

## Flow 6: `swap_product` (Legacy Standalone)

### Trigger
From action menu `navigateToAction('swap_product')`.

### Render Flow
```
renderSwapProduct()
    ├── Title: "Swap Product"
    ├── Summary: hidden
    ├── Footer: none
    ├── Back button → navigateBack() → renderActionMenu()
    ├── Determines current product from: data.currentProduct or timelineEntry.products[0]
    ├── Renders current product card (image, title, price)
    ├── Sets swapMinPrice = current product price
    ├── Creates <portal-product-list mode="swap_product" min-price="...">
    │   └── Blocks products cheaper than current
    │
    └── Listens: 'product-selected'
            │
            ▼
        renderChooseOptions(product, { isSwap: true, originalProduct: currentProduct })
            │
            ▼
        User configures variant → handleConfirmFromSummary()
            ├── Saves to editState.productSwap (single) or editState.bundleSwaps (bundle)
            ├── Invalidates confirmation
            └── navigateToAction('edit_summary')
```

---

## Flow 7: `reschedule` (Standalone)

### Trigger
From action menu `navigateToAction('reschedule')`, or from tabbed view submit.

### Render Flow
```
renderReschedule()
    ├── Title: "Reschedule Delivery #" + deliveryIndex
    ├── Summary: hidden
    ├── Footer: "Cancel" (closes drawer) + "Reschedule Delivery" (disabled until date selected)
    ├── Shows current delivery date
    ├── Radio buttons: "Reschedule only this delivery" | "Shift all future deliveries"
    ├── Date picker (min = today + 3 days)
    │
    └── "Reschedule Delivery" button click:
            │
            ▼
        Reads newDate + rescheduleMode ('current' | 'shift_all')
            │
            ▼
        POST /apps/stackback-portal/reschedule?shop={shop}
          body: {
            subscriptionId, subscriptionType,
            deliveryIndex, newDate, rescheduleMode
          }
            │
            ├── Success: notification + close drawer + page reload (1s delay)
            └── Failure: error notification + re-enable button
```

---

## Flow 8: `cancel`

### Trigger
- `data-action="cancel"` button click (document-level handler) -- opens drawer
- `navigateToAction('cancel')` from any action

### Render Flow
```
renderCancel()
    ├── Title: "Request Cancellation"
    ├── Summary: hidden
    ├── Footer: "Go Back" (closes drawer) + "Submit Request" (danger-styled)
    │
    ├── Warning icon + explanatory text
    ├── Cancellation policy container (initially hidden)
    ├── Reason dropdown:
    │   ├── "" (Select a reason)
    │   ├── "too_expensive"
    │   ├── "not_using"
    │   ├── "found_alternative"
    │   ├── "quality_issues"
    │   └── "other"
    ├── Notes textarea (freeform)
    │
    ├── Immediately fetches cancellation policy:
    │   GET /apps/stackback-portal/cancellation-policy?shop={shop}
    │   → If policy exists, injects HTML into policy container and shows it
    │
    └── "Submit Request" button click:
            │
            ▼
        POST /apps/stackback-portal/cancel?shop={shop}
          body: {
            subscriptionId, subscriptionType,
            reason, notes
          }
            │
            ├── Success: notification + close drawer + page reload (1.5s delay)
            └── Failure: error notification + re-enable button
```

---

## Flow 9: `pause`

### Trigger (Two Paths)

**Path A: Direct Button (the actual working path)**
```
<button data-action="pause" data-id="123" data-type="subscription">
    │
    ▼
document click handler (does NOT open drawer)
    │
    ▼
confirm('Are you sure you want to pause this subscription?')
    │
    ├── Cancelled → do nothing
    └── Confirmed:
        ├── Disable button, show "Pausing..."
        │
        ▼
        POST /apps/stackback-portal/pause?shop={shop}
          body: { subscriptionId, subscriptionType }
            │
            ├── Success: notification + page reload (1s delay)
            └── Failure: error notification + re-enable button
```

**Path B: Drawer (NOT fully implemented)**
```
renderPause()
    ├── Title: "Pause Subscription"
    ├── Footer: "Cancel" + "Pause Subscription" (warning-styled)
    ├── Pause icon + explanatory text
    ├── Duration select: 1 month / 2 months / 3 months / "Until I resume"
    │
    └── "Pause Subscription" click → shows "Pause feature coming soon." notification
```

---

## Flow 10: `resume`

### Trigger
```
<button data-action="resume" data-id="123" data-type="subscription">
    │
    ▼
document click handler:
    ├── currentData = { action: 'resume', subscriptionId, subscriptionType }
    ├── showDrawer()
    └── renderResume(currentData)
```

### Render Flow
```
renderResume()
    ├── Title: "Resume Subscription"
    ├── Summary: hidden
    ├── Footer: "Cancel" (closes) + "Resume Subscription" (enabled, date defaults to tomorrow)
    │
    ├── Play icon + explanatory text
    ├── Date picker (min = tomorrow, default = tomorrow)
    ├── Time picker (default = 10:00)
    │
    └── "Resume Subscription" button click:
            │
            ▼
        Combines resumeDate + resumeTime → ISO datetime string
            │
            ▼
        POST /apps/stackback-portal/resume?shop={shop}
          body: {
            subscriptionId, subscriptionType,
            resumeDate  (ISO datetime)
          }
            │
            ├── Success: notification + close drawer + page reload (1s delay)
            └── Failure: error notification + re-enable button
```

---

## Flow 11: `choose_options` (Standalone)

### Trigger
Called from `new_subscription` flow after product selection and detail fetch, via `openChooseOptionsForProduct()`.

### Open Routing
```
openChooseOptionsForProduct(product)
    ├── showDrawer()
    ├── currentAction = 'choose_options'
    ├── currentData = { standalone: true }
    ├── Resets selectedProducts and editState
    └── renderChooseOptions(product, { isStandalone: true })
```

### Render Flow
```
renderChooseOptions(product, { isStandalone: true })
    ├── Title: "CHOOSE OPTIONS"
    ├── Summary: hidden
    ├── Footer: single "Add To Cart" button (full-width primary)
    ├── Back button → closes drawer entirely
    │
    ├── Creates <portal-choose-options>
    ├── chooseOptions.loadProduct(handle, { mode: 'standalone' })
    │
    ├── Listens: 'product-loaded'
    │   └── Stores variants on currentProduct
    │       Wires up "Add To Cart" click handler
    │
    ├── Listens: 'selection-changed'
    │   └── Updates currentProduct with selectedVariantId, quantity, selectedPlanType, selectedPlanCode
    │
    └── "Add To Cart" click:
            │
            ▼
        chooseOptionsEl.getSelection() → { variantId, quantity }
            │
            ▼
        Try: portal-cart.addItem({ variantId, quantity })
        Fallback: POST /cart/add.js { items: [{ id: variantId, quantity }] }
            │
            ├── Success: notification + close drawer
            └── Failure: error notification + re-enable button
```

### Non-Standalone Mode (from legacy add_products / swap_product)
```
renderChooseOptions(product, { isSwap: true/false })
    ├── Summary: shown (updateEditSummary with isChoosingOptions: true)
    ├── Footer: none (CTA is in edit-summary)
    ├── Back button → navigates to 'swap_product' or 'add_products'
    │
    ├── chooseOptions.loadProduct(handle, {
    │     mode: 'edit',
    │     originalProduct: (if swap) { variantId, productId, title, price }
    │   })
    │
    └── CTA "Confirm Swap/Addition" in edit-summary
        → 'confirm-clicked' → handleConfirmFromSummary()
            ├── Gets selection from chooseOptions.getSelection()
            ├── If swap: saves to editState.productSwap or editState.bundleSwaps
            ├── If add: saves to editState.additionalProducts
            └── navigateToAction('edit_summary')
```

---

## Cart Component: Rendering Order Edits

```
portal-cart.refresh()
    │
    └── GET /cart.js → _updateUI() → _renderItems()
        │
        ├── Classify items via _getItemType():
        │   props._sb_edit present? → 'order_edit'
        │   props._sb.po === 'bundle'? → 'bundle'
        │   props._sb.pt === 'subscription'? → 'subscription'
        │   else → 'regular'
        │
        ├── Order Edits Section (collapsible, closed by default):
        │   Group by "{sid}-{di}" key
        │   For each edit group:
        │     ├── Header: "Delivery #{n} -- Subscription #{id}"
        │     ├── Swap card (if _product_swap): Original → New + price diff
        │     ├── Bundle swaps (if _bundle_swaps): Position N swap cards
        │     ├── Additional products (if _additional_products): Product cards
        │     └── "Remove Edit" button
        │
        └── New Purchases Section (collapsible, open by default):
            Grouped by: subscription / bundle / regular
```

### Cart Remove Edit Flow

```
User clicks "Remove Edit"
    │
    ▼
_clearPendingEdit(props)
  └── POST /apps/stackback-portal/clear-pending-edit
      body: { subscriptionId, subscriptionType, deliveryIndex, updateIndex }
    │
    ▼
removeItem(key)
  └── POST /cart/change.js { id: key, quantity: 0 }
```

---

## Drawer `close()` Behavior

```
close()
    ├── Adds closing animation class
    ├── Waits 300ms
    ├── Hides overlay
    ├── Resets: currentAction, currentData, currentProduct, shippingState
    ├── Restores body scroll
    ├── Dispatches 'drawer-closed' event
    └── Does NOT reset editState (persists across open/close for same subscription+delivery)
```

---

## Global Variables Read

| Variable | Used By | Purpose |
|---|---|---|
| `window.PORTAL_PRODUCTS` | swap-tab, add-tab, drawer, cart, product-list | Full product catalog |
| `window.PORTAL_CONFIG.currency` | All components | Currency code |
| `window.PORTAL_CONFIG.dummyVariantId` | drawer (addAllChangesToCart) | Shopify variant for order edit line item |
| `window.PORTAL_CONFIG.shop` | cart | Shop domain fallback |
| `window.PORTAL_PLAN_OPTIONS` | drawer (fetchProductDetails) | Subscription plan metadata |
| `window.PORTAL_SUBSCRIPTION_PRODUCT_IDS` | drawer (new_subscription flow) | Filter for subscribable products |
| `window.PORTAL_BUNDLES` | drawer (start_bundle flow) | Available bundle configs |
| `window.Shopify.shop` | drawer, edit-summary, cart | Shop domain for API calls |
| `window.SBWidgetUtils` | edit-summary | Price formatting (formatPrice, getShopConfig) |

---

## API Endpoints

| Endpoint | Method | Called By | Purpose |
|---|---|---|---|
| `/apps/stackback-portal/calculate-edit-price` | POST | edit-summary | Server-side price calculation |
| `/apps/stackback-portal/calculate-edit-shipping` | POST | drawer | Fetch available shipping rates |
| `/apps/stackback-portal/confirm-edit` | POST | drawer | Save pending edit to timeline DB |
| `/apps/stackback-portal/clear-pending-edit` | POST | cart | Remove pending edit from timeline DB |
| `/apps/stackback-portal/reschedule` | POST | drawer | Reschedule delivery |
| `/apps/stackback-portal/cancel` | POST | drawer | Cancel subscription |
| `/apps/stackback-portal/resume` | POST | drawer | Resume paused subscription |
| `/apps/stackback-portal/pause` | POST | drawer | Pause subscription |
| `/apps/stackback-portal/cancellation-policy` | GET | drawer | Fetch cancellation policy text |
| `/products/{handle}.js` | GET | drawer | Shopify product JSON |
| `/cart.js` | GET | drawer, cart | Read Shopify cart |
| `/cart/add.js` | POST | drawer, cart | Add to Shopify cart |
| `/cart/change.js` | POST | drawer, cart | Update/remove cart item |

---

## Component Interface Summary

### `<portal-swap-tab>`
- **Props In**: `subscriptionType`, `timelineEntry`, `initialSwaps`, `currency`
- **Events Out**: `swap-confirmed` -> `{ swaps, subscriptionType }`
- **Children**: `<portal-product-list>`, `<portal-choose-options>`
- **Views**: `products` -> `select` -> `configure`

### `<portal-add-tab>`
- **Props In**: `initialProducts`, `currency`
- **Events Out**: `products-changed` -> `{ products }`
- **Children**: `<portal-product-list>`, `<portal-choose-options>`
- **Views**: `grid` -> `configure`

### `<portal-reschedule-tab>`
- **Props In**: `timelineEntry`, `initialReschedule`
- **Events Out**: `reschedule-changed` -> `{ newDate, mode, originalDate }` or `null`
- **Children**: None (self-contained HTML)
- **Views**: Single view with date input + radio buttons

### `<portal-edit-summary>`
- **Props In**: `editState`, `shippingState`, `changesConfirmed`
- **Events Out**: `confirm-clicked`, `checkout-clicked`, `save-changes-clicked`, `shipping-rate-changed`, `pending-update-found`
- **Children**: None (self-rendered HTML)
- **API**: `POST /calculate-edit-price` (auto-fetched on editState change, 150ms debounce)
- **Public Methods**: `refresh()`, `reset()`, `updateShippingState()`, `setLoading()`, `getTotalCharge()`

### `<portal-cart>` (Shadow DOM)
- **Attributes**: `currency`, `checkout-url`
- **Events Out**: `cart-opened`, `cart-closed`, `cart-updated`, `item-added`, `item-removed`
- **Public Methods**: `open()`, `close()`, `addItem()`, `removeItem()`, `updateQuantity()`, `refresh()`
- **API**: `/cart.js`, `/cart/add.js`, `/cart/change.js`, `/clear-pending-edit`
- **Reads**: `_sb_edit`, `_product_swap`, `_bundle_swaps`, `_additional_products` from cart item properties

### `<portal-product-list>`
- **Attributes**: `mode` ("add_products" | "swap_product" | "new_subscription"), `currency`, `min-price`, `show-search`
- **Props In**: `products`, `selectedProducts`, `filterProductIds`
- **Events Out**: `product-selected` -> `{ product, variantId, productId }`
- **Mode effect**: Only `swap_product` + `min-price` blocks cheaper products. Other modes are identical.

### `<portal-choose-options>`
- **Attributes**: `mode` ("standalone" | "edit"), `currency`, `money-format`, `taxes-included`, `locale-country`
- **Events Out**: `product-configured`, `selection-changed`, `back-requested`, `product-loaded`, `product-load-error`
- **Public Methods**: `loadProduct(handle, options)`, `setProduct()`, `getSelection()`, `reset()`
- **Static**: `_productCache` shared across instances

### `<portal-start-bundle>`
- **Attributes**: `mode` ("select" | "configure"), `currency`
- **Events Out**: `bundle-selected`, `selection-changed`, `ready-to-add`, `back-requested`
- **Public Methods**: `loadBundles(bundles)`, `loadBundle(bundleCode)`, `getSelection()`, `reset()`

---

## Key Design Notes

1. **Drawer is the orchestrator** -- tabs don't talk to each other, only up to drawer via events.
2. **editState persists across tab switches** -- tabs use `display:none/block`, not destroy/recreate.
3. **editState persists across drawer re-opens** -- keyed by `{subId}-{deliveryIndex}`. Same key = resume, different key = reset.
4. **editState does NOT persist across close()** for non-edit actions -- close() resets currentAction/currentData/currentProduct but keeps editState for resume on re-open.
5. **isExisting flag** -- distinguishes restored-from-DB items vs new user actions. Controls CTA button visibility.
6. **Two checkout paths**: `totalCharge > 0` -> Shopify cart (dummy variant with properties) -> customer pays at checkout. `totalCharge <= 0` -> Direct save to DB (credit/refund handled server-side).
7. **Cart is fully independent** -- no events from drawer. Reads cart item properties to reconstruct edit display.
8. **Shipping is lazy** -- only fetched when user clicks "Add to Cart" the first time. Second click completes checkout.
9. **Subscription-level actions (cancel, pause, resume) bypass editState entirely** -- they POST directly to their own endpoints.
10. **Pause has two paths**: The `data-action="pause"` button uses a `confirm()` dialog and API call directly (no drawer). The drawer-based pause form exists but shows "coming soon".
11. **new_subscription and start_bundle bypass editState** -- they don't set up subscription context, and go directly to their product/bundle grids.
12. **Legacy code** -- drawer still has `renderSwapTabContent()`, `renderAddTabContent()`, `renderRescheduleTabContent()` methods from pre-tab era. These are unused in `edit_delivery` flow but used by `menu` -> `add_products`/`swap_product`.
