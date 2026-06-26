# StackBack Bundle Builder — Design Token Customisation Spec

This document defines the complete set of design tokens exposed to merchants via the StackBack app's bundle builder page customisation panel. The bundle builder inherits the PDP widget's core visual language (Groups 1–6) and adapts Group 7 (Component Presets) for bundle-specific UI patterns. Group 8 (Bundle Incentives) replaces the flash sale's urgency layer and the subscription page's rewards layer with a bundle-appropriate incentive and progress layer.

---

## Relationship to the PDP Widget Token Spec

The bundle builder shares Groups 1–6 with the PDP widget spec identically. Group 7 carries over with bundle-builder-specific additions replacing the flash sale's day-tab, product-card, and locked-day presets. Group 8 is rewritten — the flash sale's time-pressure urgency tokens and the subscription page's reward-only tokens are replaced with a broader incentive layer that covers tier progress, BXGY gift theming, subscriber rewards, and shipping gates.

Merchants who have already configured their PDP widget tokens will see those values inherited as defaults. They then only need to review Group 7 additions and configure Group 8.

---

## Token Groups

### Group 1 — Brand Colors

The three core action colors. Identical to the PDP widget spec.

| Token | Label | Description | Default |
|---|---|---|---|
| `colors.primary` | Primary | CTA buttons (Add to Cart / Subscribe Now), selected card borders, radio fill, payment toggle active state, bundle selector active tab border, mobile CTA bar button, scroll-down pill background, grab handle active state | `#0f172a` |
| `colors.subscriptionAccent` | Subscription accent | Subscribe card purple gradient accent bar, "Extra X% off" badge accent, customer-choice plan tag color | `#7c3aed` |
| `colors.savings` | Savings color | Tier progress bar fill, discount badges (% OFF), "BUILD YOUR OWN" meta pill, savings text in pricing breakdown, schedule card discount badges, reward pill active state, confetti accent | `#16a34a` |

**Derived automatically — not exposed:**

| Derived | Computation | Used in |
|---|---|---|
| `colors.primarySubtle` | `colors.primary` at 8% opacity | Selected card background fill (purchase mode cards, schedule cards, bundle selector active tab) |
| `colors.savingsSubtle` | `colors.savings` at 10% opacity | Tier progress unlocked segment bg, discount badge bg, "BUILD YOUR OWN" pill bg, "FLAT ₹X" pill bg, "FREE GIFT" pill bg |
| `colors.savingsBorder` | `colors.savings` at 30% opacity | Tier pill borders, savings meta pill borders |
| `colors.subscriptionAccentSubtle` | `colors.subscriptionAccent` at 10% opacity | Customer-choice tag bg, subscribe card accent bar gradient end |

---

### Group 2 — Surfaces

Controls all background and fill colors. Identical to the PDP widget spec.

| Token | Label | Description | Default |
|---|---|---|---|
| `surfaces.pageBackground` | Page background | Full page background (mobile), sidebar background (desktop), CTA bar background, drawer background, subscription section card fill, product card background | `#ffffff` |
| `surfaces.mutedSurface` | Muted surface | Product grid container background (desktop), tier progress bar container, pricing breakdown panel, payment toggle container, quantity stepper inactive buttons, cancel/pause reassurance box, variant selector container | `#f8fafc` |
| `surfaces.inputBackground` | Input background | Variant dropdown selects on product cards, shipping estimator inputs (country, state, pincode), quantity stepper display area | `#ffffff` |

---

### Group 3 — Borders & Strokes

One system of stroke weights. Identical to the PDP widget spec.

| Token | Label | Description | Default |
|---|---|---|---|
| `borders.default` | Default border | Product card borders (unselected), purchase mode card borders (unselected), schedule card borders (unselected), bundle selector tab borders, variant dropdown borders, stepper borders, tier progress track, drawer border, CTA bar top border, subscription section card border, divider lines, shipping rate card borders (unselected) | `#e2e8f0` |
| `borders.strong` | Selected border | Product card border (qty > 0), selected purchase mode card border, selected schedule card border, active payment toggle border, selected shipping rate card border | `#0f172a` |

> Note: `borders.strong` defaults to match `colors.primary`. They can be set independently.

---

### Group 4 — Text

Three levels of text hierarchy. Identical to the PDP widget spec.

| Token | Label | Description | Default |
|---|---|---|---|
| `text.primary` | Primary text | Bundle name heading, product names, prices (current), "Choose how to buy" heading, schedule frequency text, CTA bar amount, pricing breakdown totals, section headings (Your Box), quantity stepper count | `#0f172a` |
| `text.secondary` | Secondary text | Bundle description, product weight/unit text, "One-time purchase" / "Subscribe & save" labels, delivery count on schedule cards, variant label text, CTA bar amount note, breakdown row labels, "per delivery" text, shipping rate estimated days | `#334155` |
| `text.muted` | Muted text | Original strikethrough prices, "Clear all" link, disabled stepper buttons, empty box placeholder text, breakdown secondary labels, customer-choice delivery range hint, grab handle inactive state, chevron arrows, "CURATED BUNDLE" meta pill text | `#64748b` |

> Note: `text.secondary` defaults to `#334155` (slate-700) rather than `#64748b` (slate-500) for improved readability on product cards and schedule cards with dense information. Merchants can override to match their PDP widget if desired.

---

### Group 5 — Shape

Single master control. Identical to the PDP widget spec.

| Token | Label | Description | Default |
|---|---|---|---|
| `shape.radius` | Corner radius | Applied to: product cards, purchase mode cards, schedule cards, bundle selector tabs, subscription section container, variant dropdowns, quantity stepper, CTA buttons, pricing summary area, shipping rate cards, drawer panel, scroll-down pill (always full-round), meta pills, reward section, cancel/pause reassurance box | `12` (px) |

**Preset options exposed in the UI:**

| Preset | Value | Character |
|---|---|---|
| Sharp | `0px` | Geometric, editorial |
| Default | `12px` | Balanced, modern |
| Rounded | `20px` | Soft, friendly |
| Custom | merchant-defined | — |

**Derived radius scale (computed from master):**

| Derived | Computation | Used in |
|---|---|---|
| `R` | `shape.radius` | Product cards, purchase mode cards, schedule cards, subscription container, drawer |
| `R_BTN` | `shape.radius - 2` (min 6) | CTA buttons, payment toggle container, "Get Rates" button |
| `R_IN` | `shape.radius - 4` (min 4) | Bundle selector tabs, variant dropdowns, stepper, shipping inputs, quantity badge pill |
| `R_SM` | `shape.radius / 2` (min 4) | Meta pills (BUILD YOUR OWN, CURATED BUNDLE, FLAT ₹X, FREE GIFT), discount badges, tag badges, reward trigger badges |

---

### Group 6 — Page Chrome

Controls the bundle builder's outer presentation. Adapted from the PDP widget spec for the full-page context.

| Token | Label | Description | Default |
|---|---|---|---|
| `chrome.borderVisible` | Outer border | Show or hide the outer border of the bundle builder container. Relevant when the page is embedded inside an existing storefront frame via iframe | `false` |
| `chrome.borderColor` | Border color | Color of the outer border when visible. Defaults to `borders.default` | `#e2e8f0` |
| `chrome.shadow` | Shadow | Controls elevation of the bundle builder container. Three presets: None, Subtle, Elevated | `none` |

> Note: Chrome defaults match the subscription page and flash sale (border hidden, no shadow) because the bundle builder renders as a full page.

**Shadow preset values:**

| Preset | CSS value |
|---|---|
| None | `none` |
| Subtle | `0 4px 20px rgba(0,0,0,0.07)` |
| Elevated | `0 8px 40px rgba(0,0,0,0.12)` |

---

### Group 7 — Component Style Presets

Behavior-level style switches. Inherits the PDP widget's core presets and adds bundle-builder-specific ones.

| Token | Label | Options | Default |
|---|---|---|---|
| `components.ctaButton` | CTA button style | `solid`, `outline` | `solid` |
| `components.discountBadge` | Discount badge style | `filled`, `pill-outline`, `minimal` | `filled` |
| `components.selectedCardState` | Selected card state | `border-only`, `border-and-fill` | `border-and-fill` |
| `components.productCardStyle` | Product card image ratio | `square`, `landscape` | `square` |
| `components.bundleSelectorStyle` | Bundle selector style | `pill-tabs`, `underline-tabs`, `dropdown` | `pill-tabs` |
| `components.variantSelector` | Variant selector style | `chip`, `dropdown` | `dropdown` |

**Inherited from PDP widget — identical behavior:**

**`ctaButton` — solid vs outline:**
- `solid` — filled button, `colors.primary` bg, white text
- `outline` — transparent bg, `colors.primary` border and text

**`discountBadge` — three options:**
- `filled` — `colors.savingsSubtle` background, `colors.savings` text
- `pill-outline` — transparent bg, `colors.savings` border, `colors.savings` text, pill radius
- `minimal` — no bg, no border, `colors.savings` text only

**`selectedCardState` — two options:**
- `border-only` — only the card border changes to `borders.strong` on selection
- `border-and-fill` — border changes + card background fills with `colors.primarySubtle`

**New — bundle-builder-specific:**

**`productCardStyle` — image aspect ratio:**
- `square` — 1:1 image ratio (default, maximises product visibility in the 2-col mobile grid and 3–4 col desktop grid). Uses CSS subgrid for row alignment
- `landscape` — 4:3 image ratio (shorter cards, more products visible above fold, better for bundles with many products)

**`bundleSelectorStyle` — how bundle tabs are presented (only visible when multiple bundles exist):**
- `pill-tabs` — horizontally scrollable bordered pill buttons, active tab gets `borders.strong` border and `colors.primarySubtle` fill (current default)
- `underline-tabs` — flat strip, active tab gets a bottom border in `colors.primary`, no background fill
- `dropdown` — compact dropdown select for stores with 5+ bundles where horizontal tabs would overflow

**`variantSelector` — how product variants (grind, flavor, size, etc.) are presented on product cards:**
- `chip` — text-only chips below the product card. Saves vertical space but requires multiple taps for multi-level variants
- `dropdown` — compact dropdown select on the product card (current default, best when products have multi-level variants like grind + weight)

---

### Group 8 — Bundle Incentives

The bundle builder's action-driving layer. Replaces the flash sale's urgency group and the subscription page's rewards group. Controls tier progress theming, BXGY gift presentation, subscriber reward styling, and shipping gate colors.

| Token | Label | Description | Default |
|---|---|---|---|
| `incentives.tier` | Tier color | Tier progress bar filled segments, tier unlocked celebration text, "X% off applied" label, confetti accent particles, tier milestone labels (active) | `#16a34a` |
| `incentives.tierSubtle` | Tier subtle | Tier progress bar unlocked segment background, tier strip background when a tier is active | `#f0fdf4` |
| `incentives.tierBorder` | Tier border | Tier progress bar segment borders, tier label dividers | `#bbf7d0` |
| `incentives.gift` | Gift color | "FREE" tag on BXGY get-items, gift icon accent, BXGY discount label text, gift pill active state text on schedule cards | `#b45309` |
| `incentives.giftSubtle` | Gift subtle | "FREE GIFT INSIDE" meta pill background, BXGY get-item card highlight tint, gift detail badge background | `#fffbeb` |
| `incentives.giftBorder` | Gift border | "FREE GIFT INSIDE" meta pill border, gift badge border, gift-item card highlight border | `#fde68a` |
| `incentives.warning` | Warning color | Shipping "Required" label text, "Add location to proceed" CTA text, pricing breakdown amber "Add location" rows, "Pending" total label | `#d97706` |
| `incentives.warningSubtle` | Warning subtle | "Required" badge background, shipping estimator pulse animation highlight, "Add location" row background tint | `#fef3c7` |
| `incentives.warningBorder` | Warning border | "Required" badge border, pulse animation border highlight | `#fde68a` |

**Why three sub-palettes?**

- **Tier** (green) — drives progress and achievement. Tier progress bar, milestone celebrations, active discount indicators. Defaults to match `colors.savings` so tier progress and savings text use a unified green palette. Can be separated if the merchant wants progress visuals in a different color (e.g., blue) from savings text.
- **Gift** (amber/gold) — drives delight and incentive. BXGY free-item presentation, subscriber reward gift indicators, gift count badges on schedule cards.
- **Warning** (amber) — drives action and completion. Shipping gate that blocks checkout until location is provided for prepaid subscribers.

> Note: `incentives.tier` defaults to match `colors.savings`. Merchants who want tier progress in a different color from general savings text (e.g., blue progress bar with green savings labels) can set them independently.

**Derived automatically — not exposed:**

| Derived Token | Computation | Used in |
|---|---|---|
| `incentives.tierAt12` | `incentives.tier` at 12% opacity | Tier label background tint on segment markers |
| `incentives.giftAt12` | `incentives.gift` at 12% opacity | Gift count pill tint on schedule cards |
| `incentives.pulseBg` | `incentives.warningSubtle` | Shipping estimator pulse keyframe mid-point color |

> Note: Schedule card tags ("Most Popular", "Best Value", etc.) use colors defined per plan in the app admin's plan option builder, not theme tokens. The tag color, text, and background are merchant-configured at the individual selling plan level.

---

## Element-to-Token Mapping

How every visible element on the bundle builder maps back to the token system.

### Header

| Element | Token(s) |
|---|---|
| Header background | `surfaces.pageBackground` |
| Top accent bar (3px) | `colors.primary` |
| Header bottom border | `borders.default` |
| Logo icon gradient | `colors.savings` to lighter savings |
| Logo text ("StackBack") | `text.primary` |
| "GO TO SHOP" button border | `borders.default` |
| "GO TO SHOP" button text | `text.muted` |

### Bundle Selector (Multi-Bundle Tabs)

| Element | Token(s) |
|---|---|
| Tab border (active) | `borders.strong` (1.5px) |
| Tab border (inactive) | `borders.default` (1.5px) |
| Tab background (active) | `colors.primarySubtle` |
| Tab background (inactive) | transparent |
| Tab label (active) | `text.primary`, font-bold |
| Tab label (inactive) | `text.muted` |
| Tab radius | `shape.R_IN` |

### Bundle Info (Name, Description, Meta Pills)

| Element | Token(s) |
|---|---|
| Bundle name (h1) | `text.primary`, font-extrabold |
| Bundle description | `text.secondary` |
| "BUILD YOUR OWN" pill | `colors.savings` text, `colors.savingsSubtle` bg, `colors.savingsBorder` border |
| "CURATED BUNDLE" pill | `text.muted` text, `surfaces.mutedSurface` bg, `borders.default` border |
| "FLAT ₹X" pill | `colors.savings` text, `colors.savingsSubtle` bg, `colors.savingsBorder` border |
| "FREE GIFT INSIDE" pill | `colors.savings` text, `colors.savingsSubtle` bg, `colors.savingsBorder` border |
| "GET X% OFF" pill | `colors.savings` text, `colors.savingsSubtle` bg, `colors.savingsBorder` border |

### Tier Progress Strip (BYOB Mode)

| Element | Token(s) |
|---|---|
| Strip background (no tier active) | `surfaces.pageBackground` |
| Strip background (tier active) | `incentives.tierSubtle` |
| Status text (active tier) | `incentives.tier` |
| Status text (no tier) | `text.muted` |
| Confetti emoji | `incentives.tier` tint |
| Segmented bar — filled segments | `incentives.tier` |
| Segmented bar — empty segments | `borders.default` |
| Segment radius | full-round (99px) |
| Tier milestone labels (below bar) | `text.muted` (default), `text.primary` (reached) |
| Compact variant padding | `8px 16px 10px` |
| Full variant padding | `12px 0 10px` |
| Full variant bottom border | `borders.default` |

### Product Cards

| Element | Token(s) |
|---|---|
| Card border (qty = 0) | `borders.default` (1.5px) |
| Card border (qty > 0) | `borders.strong` (2px) |
| Card background | `surfaces.pageBackground` |
| Card radius | `shape.R` |
| Product image container | `surfaces.mutedSurface` bg |
| Product image radius | `shape.R_SM` |
| Product name | `text.primary`, font-semibold |
| Product weight/detail | `text.muted` |
| Current price | `text.primary`, font-bold |
| Original price (strikethrough) | `text.muted`, line-through |
| Discount badge (tiered) | `colors.savings` text, `colors.savingsSubtle` bg per `components.discountBadge` |
| "FREE" badge (BXGY get-items) | `incentives.gift` text, `incentives.giftSubtle` bg, `incentives.giftBorder` border |
| Qty badge (fixed bundles) | `text.primary` |
| Variant dropdown border | `borders.default` |
| Variant dropdown text | `text.secondary` |
| Variant dropdown radius | `shape.R_SM` |

### Quantity Stepper (BYOB Product Cards)

| Element | Token(s) |
|---|---|
| Stepper container border | `borders.default` |
| Stepper container radius | `shape.R_IN` |
| Minus/plus buttons (active) | `colors.primary` bg, white text |
| Minus/plus buttons (inactive) | `surfaces.mutedSurface` bg, `text.muted` text |
| Count display | `text.primary`, font-bold |
| Count background | `surfaces.pageBackground` |

### Subscription Section ("Choose how to buy")

| Element | Token(s) |
|---|---|
| Section container border (mobile) | `borders.default` (1.5px) |
| Section container background | `surfaces.pageBackground` |
| Section container radius | `shape.R` |
| Section container padding (mobile) | `20px` |
| "Choose how to buy" heading | `text.primary`, font-bold |

### Purchase Mode Cards (One-time / Subscribe)

| Element | Token(s) |
|---|---|
| Card border (selected) | `borders.strong` (2px) |
| Card border (unselected) | `borders.default` (1.5px) |
| Card background (selected) | `colors.primarySubtle` per `components.selectedCardState` |
| Card radius | `shape.R` |
| Radio circle (selected) | `borders.strong` (5px inset) |
| Radio circle (unselected) | `text.muted` (2px border) |
| "One-time purchase" label | `text.primary`, font-semibold |
| "Subscribe & save" label | `text.primary`, font-semibold |
| Price text (one-time) | `text.primary`, font-extrabold |
| MRP strikethrough | `text.muted`, line-through |
| "Extra X% off" badge | `colors.savings` text, `colors.savingsSubtle` bg |
| Subscribe card accent bar | `colors.subscriptionAccent` gradient |

### Payment Toggle (Prepaid / PAYG)

| Element | Token(s) |
|---|---|
| Container background | `surfaces.mutedSurface` |
| Container border | `borders.default` |
| Active pill | `colors.primary` bg, white text |
| Inactive pill | `text.muted` |
| Container radius | `shape.R_BTN` |

### Schedule Cards

| Element | Token(s) |
|---|---|
| Card border (selected) | `borders.strong` (2px) |
| Card border (unselected) | `borders.default` (1.5px) |
| Card background (selected) | `colors.primarySubtle` per `components.selectedCardState` |
| Card radius | `shape.R` |
| Radio circle (selected) | `borders.strong` |
| Radio circle (unselected) | `text.muted` |
| Frequency text | `text.primary`, font-bold |
| Delivery count | `text.secondary` |
| Current price | `text.primary`, font-extrabold |
| Original price (strikethrough) | `text.muted`, line-through |
| Discount badge (% OFF) | `colors.savings` text, `colors.savingsSubtle` bg |
| Tag (e.g. "Most Popular") | Merchant-defined per plan in app admin (not a theme token) |
| Gift count indicator | `incentives.gift` text |
| Customer-choice stepper buttons | `text.primary` (active), `text.muted` (disabled) |
| Customer-choice stepper border | `borders.default` |
| Customer-choice count | `text.primary`, font-bold |

### Reward Pills (Subscriber Gifts)

| Element | Token(s) |
|---|---|
| Pill background (collapsed) | `incentives.giftSubtle` |
| Pill border | `incentives.giftBorder` |
| Pill text | `incentives.gift` |
| Reward detail row background | `incentives.giftSubtle` |
| Reward item name | `text.primary` |
| Reward item variant | `text.secondary` |
| Delivery trigger badge | `incentives.gift` text, `incentives.giftSubtle` bg, `incentives.giftBorder` border |

### Shipping Estimator (Prepaid)

| Element | Token(s) |
|---|---|
| Input backgrounds | `surfaces.inputBackground` |
| Input borders | `borders.default` |
| Input text | `text.primary` |
| Input placeholder | `text.muted` |
| "Get Rates" button | `colors.primary` bg, white text |
| Pulse animation bg | `incentives.warningSubtle` |
| Pulse animation (keyframe) | transparent → `incentives.warningSubtle` → transparent |
| Shipping rate card border (selected) | `borders.strong` |
| Shipping rate card border (unselected) | `borders.default` |
| Rate title | `text.primary` |
| Estimated days | `text.secondary` |
| Rate price | `text.primary` |
| Check icon (selected) | `colors.savings` |

### Cancel/Pause Reassurance Box

| Element | Token(s) |
|---|---|
| Box background | `surfaces.mutedSurface` |
| Box border | `borders.default` |
| Box radius | `shape.R` |
| Text | `text.muted` |
| Icon | `text.secondary` |

### Scroll-Down Pill (Mobile — Subscription Discovery)

| Element | Token(s) |
|---|---|
| Pill background | `colors.primary` |
| Pill text | white (derived contrast against `colors.primary`) |
| Pill radius | full-round (99px) |
| Pill shadow | `0 4px 20px rgba(0,0,0,0.15)` |
| Radial glow | `surfaces.pageBackground` at varying opacity |
| Arrow icon | white |

### Mobile CTA Bar (Sticky Bottom)

| Element | Token(s) |
|---|---|
| Bar background | `surfaces.pageBackground` |
| Top border | `borders.default` (1.5px) |
| Bar shadow (closed) | `0 -4px 20px rgba(0,0,0,0.06)` |
| Bar shadow (open) | `0 -8px 30px rgba(0,0,0,0.12)` |
| Grab handle (inactive) | `borders.default` |
| Grab handle (active/open) | `colors.primary` |
| Box pill (closed) | `surfaces.mutedSurface` bg, `text.primary` text, `borders.default` border |
| Box pill (open) | `colors.primary` bg, white text |
| Amount text | `text.primary`, font-extrabold |
| Amount suffix ("+ shipping", "/delivery") | `text.muted` |
| Amount note text | `text.muted` |
| Chevron arrow | `text.muted` |
| CTA button (active) | `colors.primary` bg, white text per `components.ctaButton` |
| CTA button (disabled) | `surfaces.mutedSurface` bg, `text.muted` text |
| CTA button radius | `shape.R_BTN` |
| Backdrop overlay | `rgba(0,0,0,0.25)` |

### Drawer Panel (Mobile — Items + Breakdown)

| Element | Token(s) |
|---|---|
| Panel transition | max-height 0.3s cubic-bezier |
| Bottom border (open) | `borders.default` |
| "Your Box" heading | `text.primary`, font-bold |
| "Clear all" link | `text.muted`, underline |
| Item row product name | `text.primary` |
| Item row variant text | `text.muted` |
| Item row price | `text.primary` |
| Item row qty stepper | Same tokens as Quantity Stepper |
| Dashed divider | `borders.default`, dashed |

### Pricing Breakdown

| Element | Token(s) |
|---|---|
| MRP row (strikethrough) | `text.muted`, line-through |
| Bundle discount row | `colors.savings` |
| Subscription discount row | `colors.savings` |
| Per delivery row (bold) | `text.primary`, font-bold |
| Dashed divider | `borders.default`, dashed |
| Multiplier row | `text.secondary` |
| Shipping row (with title) | `text.secondary` |
| Tax row | `text.secondary` |
| Total row | `text.primary`, font-bold |
| Amber "Add location" row | `incentives.warning` text, `incentives.warningSubtle` bg |

### Desktop Sidebar

| Element | Token(s) |
|---|---|
| Sidebar background | `surfaces.pageBackground` |
| Sidebar left border | `borders.default` |
| "Your Box" heading | `text.primary`, font-bold |
| Empty state text | `text.muted` |
| Scrollable area | overflow-y auto |
| Pinned bottom section | `surfaces.pageBackground`, top border `borders.default` |
| Desktop CTA button | Same tokens as mobile CTA button |

---

## Full JSON Schema

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "StackBackBundleBuilderTheme",
  "description": "Design token configuration for the StackBack Bundle Builder page",
  "type": "object",
  "required": ["colors", "surfaces", "borders", "text", "shape", "chrome", "components", "incentives"],
  "properties": {

    "colors": {
      "type": "object",
      "description": "Core brand action colors — inherited from PDP widget config",
      "required": ["primary", "subscriptionAccent", "savings"],
      "properties": {
        "primary": {
          "type": "string",
          "pattern": "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$",
          "description": "Primary action color. Drives CTA buttons, selected card borders, radio fill, payment toggle active state, bundle selector active tab, scroll-down pill, grab handle active state.",
          "default": "#0f172a"
        },
        "subscriptionAccent": {
          "type": "string",
          "pattern": "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$",
          "description": "Subscription accent color. Drives subscribe card gradient accent bar, 'Extra X% off' badge tint, customer-choice plan tag.",
          "default": "#7c3aed"
        },
        "savings": {
          "type": "string",
          "pattern": "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$",
          "description": "Savings highlight color. Drives discount badges on product/schedule cards, tier progress bar (default), savings text in pricing breakdown, savings meta pills.",
          "default": "#16a34a"
        }
      },
      "additionalProperties": false
    },

    "surfaces": {
      "type": "object",
      "description": "Background and fill colors",
      "required": ["pageBackground", "mutedSurface", "inputBackground"],
      "properties": {
        "pageBackground": {
          "type": "string",
          "pattern": "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$",
          "description": "Page background on mobile, sidebar and CTA bar fill on desktop, product card fill, subscription section card fill, drawer fill.",
          "default": "#ffffff"
        },
        "mutedSurface": {
          "type": "string",
          "pattern": "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$",
          "description": "Product grid background (desktop), tier bar container, breakdown panel, payment toggle container, stepper inactive buttons, reassurance box.",
          "default": "#f8fafc"
        },
        "inputBackground": {
          "type": "string",
          "pattern": "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$",
          "description": "Variant dropdowns on product cards, shipping estimator inputs (country, state, pincode).",
          "default": "#ffffff"
        }
      },
      "additionalProperties": false
    },

    "borders": {
      "type": "object",
      "description": "Stroke colors across all borders",
      "required": ["default", "strong"],
      "properties": {
        "default": {
          "type": "string",
          "pattern": "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$",
          "description": "Default border color. Product cards, purchase mode cards, schedule cards, bundle tabs, variant dropdowns, stepper borders, tier track, dividers, CTA bar top, drawer border, subscription section card border, shipping rate cards.",
          "default": "#e2e8f0"
        },
        "strong": {
          "type": "string",
          "pattern": "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$",
          "description": "Selected/active border color. Product card (qty > 0), selected purchase mode card, selected schedule card, active payment toggle, selected shipping rate card. Defaults to colors.primary but can be set independently.",
          "default": "#0f172a"
        }
      },
      "additionalProperties": false
    },

    "text": {
      "type": "object",
      "description": "Text hierarchy colors",
      "required": ["primary", "secondary", "muted"],
      "properties": {
        "primary": {
          "type": "string",
          "pattern": "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$",
          "description": "Primary text. Bundle name, product names, prices, headings, CTA bar amount, breakdown totals, stepper count.",
          "default": "#0f172a"
        },
        "secondary": {
          "type": "string",
          "pattern": "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$",
          "description": "Secondary text. Bundle description, product details, purchase mode labels, delivery counts, variant text, CTA bar note, breakdown labels, shipping rate days.",
          "default": "#334155"
        },
        "muted": {
          "type": "string",
          "pattern": "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$",
          "description": "Muted text. Strikethrough prices, Clear all link, disabled steppers, empty placeholder, breakdown secondary labels, delivery range hints, chevron arrows.",
          "default": "#64748b"
        }
      },
      "additionalProperties": false
    },

    "shape": {
      "type": "object",
      "description": "Corner radius system",
      "required": ["radius"],
      "properties": {
        "radius": {
          "type": "integer",
          "minimum": 0,
          "maximum": 24,
          "description": "Master corner radius in px. Derived scale: R = radius, R_BTN = radius-2, R_IN = radius-4, R_SM = radius/2. Preset mapping: 0 = Sharp, 12 = Default, 20 = Rounded.",
          "default": 12
        }
      },
      "additionalProperties": false
    },

    "chrome": {
      "type": "object",
      "description": "Outer container presentation — border and shadow",
      "required": ["borderVisible", "borderColor", "shadow"],
      "properties": {
        "borderVisible": {
          "type": "boolean",
          "description": "Show or hide the outer container border. Default false because bundle builder renders as a full page.",
          "default": false
        },
        "borderColor": {
          "type": "string",
          "pattern": "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$",
          "description": "Color of the outer border when borderVisible is true. Defaults to borders.default.",
          "default": "#e2e8f0"
        },
        "shadow": {
          "type": "string",
          "enum": ["none", "subtle", "elevated"],
          "description": "Container elevation shadow. Default none for full-page context.",
          "default": "none"
        }
      },
      "additionalProperties": false
    },

    "components": {
      "type": "object",
      "description": "Component-level style presets — extends PDP widget with bundle-builder-specific additions",
      "required": ["ctaButton", "discountBadge", "selectedCardState", "productCardStyle", "bundleSelectorStyle", "variantSelector"],
      "properties": {
        "ctaButton": {
          "type": "string",
          "enum": ["solid", "outline"],
          "description": "CTA button style. solid = colors.primary fill with white text. outline = transparent fill with colors.primary border and text.",
          "default": "solid"
        },
        "discountBadge": {
          "type": "string",
          "enum": ["filled", "pill-outline", "minimal"],
          "description": "Discount badge visual style. Applied to product card discount badges, schedule card OFF badges, and tier milestone labels.",
          "default": "filled"
        },
        "selectedCardState": {
          "type": "string",
          "enum": ["border-only", "border-and-fill"],
          "description": "How selected product cards, purchase mode cards, schedule cards, and shipping rate cards are highlighted.",
          "default": "border-and-fill"
        },
        "productCardStyle": {
          "type": "string",
          "enum": ["square", "landscape"],
          "description": "Product card image aspect ratio. square = 1:1 (maximises visibility). landscape = 4:3 (shorter cards, more above fold). Uses CSS subgrid for row alignment.",
          "default": "square"
        },
        "bundleSelectorStyle": {
          "type": "string",
          "enum": ["pill-tabs", "underline-tabs", "dropdown"],
          "description": "Bundle selector style (visible when multiple bundles exist). pill-tabs = bordered pills. underline-tabs = flat strip with active bottom border. dropdown = compact select for 5+ bundles.",
          "default": "pill-tabs"
        },
        "variantSelector": {
          "type": "string",
          "enum": ["chip", "dropdown"],
          "description": "Variant selector style on product cards. chip = text chips below card. dropdown = compact inline select (current default).",
          "default": "dropdown"
        }
      },
      "additionalProperties": false
    },

    "incentives": {
      "type": "object",
      "description": "Bundle incentive layer — tier progress, BXGY gifts, rewards, and shipping gates. New to bundle builder.",
      "required": ["tier", "tierSubtle", "tierBorder", "gift", "giftSubtle", "giftBorder", "warning", "warningSubtle", "warningBorder"],
      "properties": {
        "tier": {
          "type": "string",
          "pattern": "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$",
          "description": "Tier progress color. Filled bar segments, unlocked tier text, '% off applied' label, confetti accent. Defaults to colors.savings.",
          "default": "#16a34a"
        },
        "tierSubtle": {
          "type": "string",
          "pattern": "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$",
          "description": "Tier subtle fill. Progress strip background when tier active, unlocked segment bg.",
          "default": "#f0fdf4"
        },
        "tierBorder": {
          "type": "string",
          "pattern": "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$",
          "description": "Tier border. Segment borders, label dividers in tier progress.",
          "default": "#bbf7d0"
        },
        "gift": {
          "type": "string",
          "pattern": "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$",
          "description": "Gift color. BXGY FREE tag text, gift icon accent, reward pill active text, Delivery N trigger badge text.",
          "default": "#b45309"
        },
        "giftSubtle": {
          "type": "string",
          "pattern": "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$",
          "description": "Gift subtle fill. FREE GIFT meta pill bg, BXGY get-item tint, reward pill bg, gift badge bg.",
          "default": "#fffbeb"
        },
        "giftBorder": {
          "type": "string",
          "pattern": "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$",
          "description": "Gift border. FREE GIFT meta pill border, gift badge border, reward pill border.",
          "default": "#fde68a"
        },
        "warning": {
          "type": "string",
          "pattern": "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$",
          "description": "Warning color. Shipping Required badge text, Add location CTA text, breakdown amber rows, Pending total text.",
          "default": "#d97706"
        },
        "warningSubtle": {
          "type": "string",
          "pattern": "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$",
          "description": "Warning subtle fill. Required badge bg, shipping pulse animation, Add location row tint.",
          "default": "#fef3c7"
        },
        "warningBorder": {
          "type": "string",
          "pattern": "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$",
          "description": "Warning border. Required badge border, pulse animation border.",
          "default": "#fde68a"
        }
      },
      "additionalProperties": false
    }

  },
  "additionalProperties": false
}
```

---

## Default Theme Object

The complete default token object as it ships out of the box:

```json
{
  "colors": {
    "primary": "#0f172a",
    "subscriptionAccent": "#7c3aed",
    "savings": "#16a34a"
  },
  "surfaces": {
    "pageBackground": "#ffffff",
    "mutedSurface": "#f8fafc",
    "inputBackground": "#ffffff"
  },
  "borders": {
    "default": "#e2e8f0",
    "strong": "#0f172a"
  },
  "text": {
    "primary": "#0f172a",
    "secondary": "#334155",
    "muted": "#64748b"
  },
  "shape": {
    "radius": 12
  },
  "chrome": {
    "borderVisible": false,
    "borderColor": "#e2e8f0",
    "shadow": "none"
  },
  "components": {
    "ctaButton": "solid",
    "discountBadge": "filled",
    "selectedCardState": "border-and-fill",
    "productCardStyle": "square",
    "bundleSelectorStyle": "pill-tabs",
    "variantSelector": "dropdown"
  },
  "incentives": {
    "tier": "#16a34a",
    "tierSubtle": "#f0fdf4",
    "tierBorder": "#bbf7d0",
    "gift": "#b45309",
    "giftSubtle": "#fffbeb",
    "giftBorder": "#fde68a",
    "warning": "#d97706",
    "warningSubtle": "#fef3c7",
    "warningBorder": "#fde68a"
  }
}
```

---

## Token-to-Variable Mapping

How the JSON tokens map to the current JSX constants in `bundle-builder.jsx`:

| JSX Constant | Token Path | Notes |
|---|---|---|
| `BG` | `surfaces.pageBackground` | — |
| `FG` | `text.primary` | — |
| `PRI` | `colors.primary` | — |
| `PRI_FG` | derived (white or black) | Auto-computed for contrast against `colors.primary` |
| `MUTED` | `surfaces.mutedSurface` | — |
| `MUTED_FG` | `text.muted` | — |
| `SEC_FG` | `text.secondary` | — |
| `BORDER` | `borders.default` | — |
| `ACC` | `colors.primarySubtle` | Derived: primary at 8% opacity |
| `SAVE` | `colors.savings` | — |
| `SAVE_L` | `colors.savingsSubtle` | Derived: savings at 10% opacity |
| `SAVE_B` | `colors.savingsBorder` | Derived: savings at 30% opacity |
| `REWARD` | `incentives.gift` | — |
| `REWARD_L` | `incentives.giftSubtle` | — |
| `REWARD_B` | `incentives.giftBorder` | — |
| `R` | `shape.radius` | — |
| `R_BTN` | `shape.R_BTN` | Derived |
| `R_IN` | `shape.R_IN` | Derived |
| `R_SM` | `shape.R_SM` | Derived |

**Hardcoded colors to tokenise** (currently raw hex in the JSX):

| Current Hex | Should Map To | Where Used |
|---|---|---|
| `#f0fdf4` | `incentives.tierSubtle` | Tier strip bg when active |
| `#bbf7d0` | `incentives.tierBorder` | Tier segment borders, savings pill borders |
| `#b45309` | `incentives.gift` | Reward pill text, BXGY gift badge text |
| `#fffbeb` | `incentives.giftSubtle` | Reward pill bg, gift badge bg |
| `#fde68a` | `incentives.giftBorder` | Reward pill border, gift badge border |
| `#d97706` | `incentives.warning` | Amber breakdown rows, Required badge text |
| `#fef3c7` | `incentives.warningSubtle` | Required badge bg, pulse animation |
| `#7c3aed` / `#a855f7` | `colors.subscriptionAccent` | Subscribe card gradient bar |

---

## Derived Tokens (Computed, Not Exposed)

These are computed at render time from the base tokens above. They are not settable by the merchant.

| Derived Token | Computation | Used in |
|---|---|---|
| `colors.primarySubtle` | `colors.primary` at 8% opacity | Selected card background fill (purchase mode, schedule, bundle tab) |
| `colors.savingsSubtle` | `colors.savings` at 10% opacity | Discount badge bg, savings meta pill bg |
| `colors.savingsBorder` | `colors.savings` at 30% opacity | Savings meta pill borders |
| `colors.subscriptionAccentSubtle` | `colors.subscriptionAccent` at 10% opacity | Customer-choice tag bg |
| `incentives.tierAt12` | `incentives.tier` at 12% opacity | Tier milestone label tint |
| `incentives.giftAt12` | `incentives.gift` at 12% opacity | Gift count pill tint on schedule cards |
| `incentives.pulseBg` | `incentives.warningSubtle` | Shipping pulse keyframe mid-point color |
| `shape.R` | `shape.radius` | Cards, containers, sections |
| `shape.R_BTN` | `max(6, shape.radius - 2)` | CTA buttons, payment toggle |
| `shape.R_IN` | `max(4, shape.radius - 4)` | Bundle tabs, inputs, steppers |
| `shape.R_SM` | `max(4, shape.radius / 2)` | Meta pills, badges, tags |
| `shadow.subtle` | `0 4px 20px rgba(0,0,0,0.07)` | Chrome shadow preset |
| `shadow.elevated` | `0 8px 40px rgba(0,0,0,0.12)` | Chrome shadow preset |

---

## Total Token Count

| Group | Exposed tokens |
|---|---|
| Brand colors | 3 |
| Surfaces | 3 |
| Borders | 2 |
| Text | 3 |
| Shape | 1 |
| Chrome | 3 |
| Components | 6 |
| Incentives | 9 |
| **Total** | **30** |

**Comparison:** PDP widget = 19 tokens. Flash sale = 30 tokens. Subscription page = 29 tokens. Bundle builder = 30 tokens. The 11 additional tokens over the PDP widget come from the incentives layer (+9) and two new component presets (+2). Same count as the flash sale because the bundle builder's three sub-palettes (tier/gift/warning at 3 tokens each = 9) mirror the flash sale's three sub-palettes (flash/reward/warning = 9). The tier sub-palette replaces flash urgency — tier progress is the bundle builder's equivalent motivator to the flash sale's countdown timer.
