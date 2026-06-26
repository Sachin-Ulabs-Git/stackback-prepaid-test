# StackBack Subscription Page — Design Token Customisation Spec

This document defines the complete set of design tokens exposed to merchants via the StackBack app's subscription page template customisation panel. The subscription page inherits the PDP widget's core visual language (Groups 1–6) and adapts Group 7 (Component Presets) for subscription-specific UI patterns. Group 8 (Rewards & Alerts) replaces the flash sale's urgency layer with a subscription-appropriate reward and shipping gate layer.

---

## Relationship to the PDP Widget Token Spec

The subscription page shares Groups 1–6 with the PDP widget spec identically. Group 7 carries over with subscription-page-specific additions replacing the flash sale's day-tab, product-card, and locked-day presets. Group 8 is rewritten — the flash sale's time-pressure urgency tokens are replaced with reward and shipping-gate tokens appropriate to a subscription conversion context.

Merchants who have already configured their PDP widget tokens will see those values inherited as defaults. They then only need to review Group 7 additions and configure Group 8.

---

## Token Groups

### Group 1 — Brand Colors

The three core action colors. Identical to the PDP widget spec.

| Token | Label | Description | Default |
|---|---|---|---|
| `colors.primary` | Primary | CTA buttons (Subscribe), selected card borders, payment toggle active state, selected variant ring, sticky bar button, plan selector active border | `#0f172a` |
| `colors.subscriptionAccent` | Subscription accent | Customer-choice plan tag color, "Flexible" tag tint, custom delivery stepper accent | `#7c3aed` |
| `colors.savings` | Savings color | Discount "% OFF" badges on schedule cards, savings text in pricing breakdown, selected plan tag ("Best Value"), reward pill active state | `#16a34a` |

**Derived automatically — not exposed:**

| Derived | Computation | Used in |
|---|---|---|
| `colors.primarySubtle` | `colors.primary` at 8% opacity | Selected card background fill |
| `colors.savingsSubtle` | `colors.savings` at 10% opacity | Discount badge backgrounds |
| `colors.subscriptionAccentSubtle` | `colors.subscriptionAccent` at 10% opacity | Customer-choice tag background |

---

### Group 2 — Surfaces

Controls all background and fill colors. Identical to the PDP widget spec.

| Token | Label | Description | Default |
|---|---|---|---|
| `surfaces.pageBackground` | Page background | Full page background, sticky bar background, cart drawer background, modal backgrounds | `#ffffff` |
| `surfaces.mutedSurface` | Muted surface | Payment toggle container, quantity stepper inactive buttons, How It Works strip background, FAQ section background, pricing breakdown expanded panel | `#f8fafc` |
| `surfaces.inputBackground` | Input background | Variant selector chips, shipping estimator inputs (country, state, pincode), quantity stepper display | `#ffffff` |

---

### Group 3 — Borders & Strokes

One system of stroke weights. Identical to the PDP widget spec.

| Token | Label | Description | Default |
|---|---|---|---|
| `borders.default` | Default border | Unselected plan cards, unselected variant chips, payment toggle container border, How It Works dividers, FAQ accordion borders, sticky bar top border, pricing summary border, shipping estimator input borders | `#e2e8f0` |
| `borders.strong` | Selected border | Selected plan card border, selected variant chip border, active payment toggle border, quantity stepper active buttons | `#0f172a` |

> Note: `borders.strong` defaults to match `colors.primary`. They can be set independently.

---

### Group 4 — Text

Three levels of text hierarchy. Identical to the PDP widget spec.

| Token | Label | Description | Default |
|---|---|---|---|
| `text.primary` | Primary text | Product title, plan card titles, prices (current), section headings, sticky bar product name, Subscribe button text, pricing breakdown totals | `#0f172a` |
| `text.secondary` | Secondary text | Plan card frequency/delivery line, variant labels, "Why subscribe" descriptions, FAQ answers, pricing breakdown row labels, sticky bar plan details | `#334155` |
| `text.muted` | Muted text | Original strikethrough prices, "How It Works" step labels, delivery range hints on customer-choice cards, section caps, disabled stepper buttons | `#94a3b8` |

> Note: `text.secondary` defaults to `#334155` (slate-700) on the subscription page rather than `#64748b` (slate-500) used in the PDP widget, for improved readability on plan cards. Merchants can override to match their PDP widget if desired.

---

### Group 5 — Shape

Single master control. Identical to the PDP widget spec.

| Token | Label | Description | Default |
|---|---|---|---|
| `shape.radius` | Corner radius | Applied to: plan selector cards, variant chips, payment toggle container, quantity stepper, CTA buttons, pricing summary card, shipping rate cards, FAQ accordion, product media container, reward section, How It Works strip | `12` (px) |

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
| `R` | `shape.radius` | Plan cards, reward section, pricing summary, product media |
| `R_BTN` | `shape.radius - 2` (min 6) | CTA buttons, payment toggle container |
| `R_IN` | `shape.radius - 4` (min 4) | Inputs, variant chips, stepper, shipping inputs |
| `R_SM` | `shape.radius / 2` (min 4) | Tag badges, discount pills, reward trigger badges |

---

### Group 6 — Page Chrome

Controls the subscription page's outer presentation. Adapted from the PDP widget spec for the full-page context.

| Token | Label | Description | Default |
|---|---|---|---|
| `chrome.borderVisible` | Outer border | Show or hide the outer border of the configurator container. Relevant when the page is embedded inside an existing storefront frame via iframe | `false` |
| `chrome.borderColor` | Border color | Color of the outer border when visible. Defaults to `borders.default` | `#e2e8f0` |
| `chrome.shadow` | Shadow | Controls elevation of the configurator container. Three presets: None, Subtle, Elevated | `none` |

**Shadow preset values:**

| Preset | CSS value |
|---|---|
| None | `none` |
| Subtle | `0 4px 20px rgba(0,0,0,0.07)` |
| Elevated | `0 8px 40px rgba(0,0,0,0.12)` |

---

### Group 7 — Component Style Presets

Behavior-level style switches. Inherits the PDP widget's core presets and adds subscription-page-specific ones.

| Token | Label | Options | Default |
|---|---|---|---|
| `components.ctaButton` | CTA button style | `solid`, `outline` | `solid` |
| `components.discountBadge` | Discount badge style | `filled`, `pill-outline`, `minimal` | `filled` |
| `components.selectedCardState` | Selected card state | `border-only`, `border-and-fill` | `border-and-fill` |
| `components.planCardLayout` | Plan card density | `compact`, `comfortable` | `compact` |
| `components.variantSelector` | Variant selector style | `chip`, `image-chip`, `dropdown` | `image-chip` |
| `components.pricingSummaryPosition` | Pricing summary (desktop) | `inline`, `floating-card` | `floating-card` |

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

**New — subscription-page-specific:**

**`planCardLayout` — two options:**
- `compact` — tight padding (14px), single-line frequency/delivery text, inline customer-choice stepper. Optimised for 4+ schedule cards (current default)
- `comfortable` — larger padding (20px), frequency and delivery count on separate lines, stepper has more breathing room. Better for 2–3 schedule cards

**`variantSelector` — three options:**
- `chip` — text-only chips with color swatch dot (lightweight, good for few variants)
- `image-chip` — image thumbnail + label in a bordered card (current default, best when product images exist per variant)
- `dropdown` — compact dropdown select (saves vertical space when many variants exist)

**`pricingSummaryPosition` — two options (desktop only, mobile always inline):**
- `inline` — pricing summary expands inline within the sticky bar, pushing content up
- `floating-card` — pricing summary renders as a floating card anchored above the sticky bar (current default, `width: 384px`, positioned `bottom: 100%` from the bar)

---

### Group 8 — Rewards & Alerts

The subscription page's action-driving layer. Replaces the flash sale's urgency group. Controls reward visibility, shipping gate styling, and plan tag theming.

| Token | Label | Description | Default |
|---|---|---|---|
| `alerts.reward` | Reward color | Subscriber reward section heading text, gift icon accent, reward trigger "Delivery N" badge text, gift count indicator on plan cards | `#b45309` |
| `alerts.rewardSubtle` | Reward subtle | Reward section background fill, gift trigger badge background, reward pill background | `#fffbeb` |
| `alerts.rewardBorder` | Reward border | Reward section border, trigger badge border, gift count pill border | `#fde68a` |
| `alerts.warning` | Warning color | Shipping "Required" label text, "Add location" prompt text, "Pending" total label in pricing breakdown | `#d97706` |
| `alerts.warningSubtle` | Warning subtle | "Required" badge background, shipping estimator pulse animation highlight color | `#fef3c7` |
| `alerts.warningBorder` | Warning border | "Required" badge border, pulse animation border highlight | `#fde68a` |
| `alerts.tagPopular` | Popular tag | "Popular" plan tag text and tinted background | `#2563eb` |
| `alerts.tagFlexible` | Flexible tag | "Flexible" / customer-choice plan tag. Also drives customer-choice stepper accent | `#7c3aed` |

> Note: "Best Value" tag color is derived from `colors.savings` (green) and is not a separate token. Merchants who want custom tag colors per schedule can override via the schedule-level `tagColor` field in the selling plan admin — these tokens serve as fallback defaults.

**Why three sub-palettes?**

- **Reward** (amber/gold) — drives delight and incentive. Subscriber gifts, milestone triggers, gift count indicators.
- **Warning** (amber) — drives action and completion. Shipping gate that blocks checkout until location is provided.
- **Tags** (blue/purple) — drives differentiation. Visual labels on plan cards that help users compare schedules at a glance.

**Derived automatically — not exposed:**

| Derived Token | Computation | Used in |
|---|---|---|
| `alerts.rewardAt12` | `alerts.reward` at 12% opacity | Gift count pill tint on plan cards |
| `alerts.tagPopularSubtle` | `alerts.tagPopular` at 10% opacity | "Popular" tag background fill |
| `alerts.tagFlexibleSubtle` | `alerts.tagFlexible` at 10% opacity | "Flexible" tag background fill |
| `alerts.pulseBg` | `alerts.warningSubtle` | Shipping estimator pulse keyframe mid-point color |

---

## Element-to-Token Mapping

How every visible element on the subscription page maps back to the token system.

### Header

| Element | Token(s) |
|---|---|
| Header background | `surfaces.pageBackground` |
| Header bottom border | `borders.default` |
| Logo text | `text.primary` |
| "GO TO SHOP" button border | `borders.default` |
| Cart icon badge | `colors.primary` bg, white text |

### Product Media

| Element | Token(s) |
|---|---|
| Main image container radius | `shape.R` |
| Thumbnail strip border (selected) | `borders.strong` |
| Thumbnail strip border (unselected) | `borders.default` |

### Variant Selectors (Flavor / Size)

| Element | Token(s) |
|---|---|
| Chip border (selected) | `borders.strong` (2px) |
| Chip border (unselected) | `borders.default` (2px) |
| Chip background (selected) | `colors.primarySubtle` |
| Chip image container | `surfaces.inputBackground` |
| Chip label | `text.primary` |
| Chip radius | `shape.R_IN` |

### Quantity Stepper

| Element | Token(s) |
|---|---|
| Stepper button (active) | `surfaces.mutedSurface` bg, `text.primary` text |
| Stepper button (disabled) | `text.muted` |
| Count display | `text.primary`, font-bold |
| Container border | `borders.default` |

### Payment Toggle

| Element | Token(s) |
|---|---|
| Container background | `surfaces.mutedSurface` |
| Container border | `borders.default` |
| Active pill | `colors.primary` bg, white text |
| Inactive pill | `text.muted` |
| Container radius | `shape.R_BTN` |

### Plan Selector Cards

| Element | Token(s) |
|---|---|
| Card border (selected) | `borders.strong` (2px) |
| Card border (unselected) | `borders.default` (2px) |
| Card background (selected) | `colors.primarySubtle` |
| Card radius | `shape.R` |
| Plan title | `text.primary`, font-bold |
| Frequency + delivery line | `text.secondary` |
| Current price | `text.primary`, font-extrabold |
| Original price (strikethrough) | `text.muted`, line-through |
| Discount badge | `colors.savings` text, `colors.savingsSubtle` bg |
| Tag badge ("Best Value") | `colors.savings` text, derived subtle bg |
| Tag badge ("Popular") | `alerts.tagPopular` text, derived subtle bg |
| Tag badge ("Flexible") | `alerts.tagFlexible` text, derived subtle bg |
| Gift count indicator | `alerts.reward` text |
| Customer-choice stepper buttons | `text.primary` (active), `text.muted` (disabled) |
| Customer-choice stepper border | `borders.default` |
| Customer-choice count | `text.primary`, font-bold |

### Subscriber Rewards Section

| Element | Token(s) |
|---|---|
| Section background | `alerts.rewardSubtle` |
| Section border | `alerts.rewardBorder` |
| Section radius | `shape.R` |
| Heading text | `alerts.reward` |
| Gift icon | `alerts.reward` |
| Reward item name | `text.primary` |
| Reward item variant | `text.secondary` |
| Delivery trigger badge | `alerts.reward` text, `alerts.rewardSubtle` bg, `alerts.rewardBorder` border |

### How It Works Strip

| Element | Token(s) |
|---|---|
| Icon color | `text.muted` |
| Step title | `text.primary` (10px, semibold) |
| Vertical dividers | `borders.default` |

### Why Subscribe Cards

| Element | Token(s) |
|---|---|
| Card background | `surfaces.pageBackground` |
| Card border | `borders.default` |
| Icon | `colors.primary` |
| Title | `text.primary` |
| Description | `text.secondary` |

### Sticky Bottom Bar

| Element | Token(s) |
|---|---|
| Bar background | `surfaces.pageBackground` |
| Top border / shadow | `borders.default`, `0 -4px 20px rgba(0,0,0,0.08)` |
| Product name | `text.primary` |
| Plan summary text | `text.secondary` |
| Subscribe button | `colors.primary` bg, white text |
| Subscribe button radius | `shape.R_BTN` |
| Chevron arrow | `text.primary` |

### Pricing Summary (Collapsible)

| Element | Token(s) |
|---|---|
| Panel background | `surfaces.pageBackground` |
| Panel border (desktop floating) | `borders.default` |
| Panel shadow (desktop floating) | `0 -8px 30px rgba(0,0,0,0.12)` |
| Panel radius | `shape.R` |
| MRP row (strikethrough) | `text.muted`, line-through |
| Discount row | `colors.savings` |
| Per delivery row (bold) | `text.primary` |
| Dashed divider | `borders.default`, dashed |
| Multiplier row | `text.secondary` |
| Shipping/tax rows | `text.secondary` |
| Total row | `text.primary`, font-bold |

### Shipping Estimator

| Element | Token(s) |
|---|---|
| Input backgrounds | `surfaces.inputBackground` |
| Input borders | `borders.default` |
| Input text | `text.primary` |
| Input placeholder | `text.muted` |
| "Get Rates" button | `colors.primary` bg, white text |
| Pulse animation bg | `alerts.warningSubtle` |
| Pulse animation (keyframe) | transparent → `alerts.warningSubtle` → transparent |
| Shipping rate card border (selected) | `borders.strong` |
| Shipping rate card border (unselected) | `borders.default` |
| Rate title | `text.primary` |
| Estimated days | `text.secondary` |
| Rate price | `text.primary` |
| Check icon (selected) | `colors.savings` |

### FAQ Accordion

| Element | Token(s) |
|---|---|
| Container border | `borders.default` |
| Question text | `text.primary` |
| Answer text | `text.secondary` |
| Chevron icon | `text.muted` |

### Footer

| Element | Token(s) |
|---|---|
| Footer background | `surfaces.mutedSurface` |
| Footer text | `text.muted` |
| Link text | `text.secondary` |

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
    "muted": "#94a3b8"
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
    "planCardLayout": "compact",
    "variantSelector": "image-chip",
    "pricingSummaryPosition": "floating-card"
  },
  "alerts": {
    "reward": "#b45309",
    "rewardSubtle": "#fffbeb",
    "rewardBorder": "#fde68a",
    "warning": "#d97706",
    "warningSubtle": "#fef3c7",
    "warningBorder": "#fde68a",
    "tagPopular": "#2563eb",
    "tagFlexible": "#7c3aed"
  }
}
```

---

## Derived Tokens (Computed, Not Exposed)

These are computed at render time from the base tokens above. They are not settable by the merchant.

| Derived Token | Computation | Used in |
|---|---|---|
| `colors.primarySubtle` | `colors.primary` at 8% opacity | Selected card background, selected variant chip fill |
| `colors.savingsSubtle` | `colors.savings` at 10% opacity | Discount badge bg, "Best Value" tag bg |
| `colors.subscriptionAccentSubtle` | `colors.subscriptionAccent` at 10% opacity | Customer-choice stepper accent bg |
| `alerts.rewardAt12` | `alerts.reward` at 12% opacity | Gift count pill tint on plan cards |
| `alerts.tagPopularSubtle` | `alerts.tagPopular` at 10% opacity | "Popular" tag background |
| `alerts.tagFlexibleSubtle` | `alerts.tagFlexible` at 10% opacity | "Flexible" tag background |
| `alerts.pulseBg` | `alerts.warningSubtle` | Shipping pulse keyframe color |
| `shape.R` | `shape.radius` | Cards, containers, media |
| `shape.R_BTN` | `max(6, shape.radius - 2)` | CTA buttons, payment toggle |
| `shape.R_IN` | `max(4, shape.radius - 4)` | Inputs, variant chips, steppers |
| `shape.R_SM` | `max(4, shape.radius / 2)` | Badges, tags, pills |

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
| Rewards & Alerts | 8 |
| **Total** | **29** |

**Comparison:** PDP widget = 19 tokens. Flash sale = 30 tokens. Subscription page = 29 tokens. The 10 additional tokens over the PDP widget come from the alerts layer (+8) and two new component presets (+2). One fewer than the flash sale because the subscription page doesn't need the flash/urgency sub-palette (3 tokens saved), but adds tag color tokens (+2).
