---
name: add-portal-component
description: Add a new React component under app/portal/. Enforces reuse-first (check the map before building), CSS modules (not Tailwind inline), caller-side prop adaptation (not forking). Invoke for any new portal UI element that is NOT a whole template or page.
---

# Add a portal React component

## When to invoke
- Building a new UI element that renders inside an existing template/page
- NOT for: whole templates (use `add-portal-template`), new data endpoints (use `add-portal-endpoint`)

## Step 0 — Reuse check (STOP HERE if a match exists)

**Do not skip.** Before typing any component code:

1. Open `docs/modern-template-map.md`. Search by role (e.g., "product card", "status badge") for matches and near-misses.
2. If the **Matched** table lists a component that fits the role → **reuse it**. Adapt prop names at the caller with inline field renames / `parseFloat()` / etc. Done.
3. If the **Near-misses** table lists a similar component → read its props. If the mismatch is **naming or value shape** (string vs number, field renames), caller-side adaptation still wins. If the mismatch is **structural** (different internal state, different rendering, different interactivity), a new component is justified.
4. If nothing matches → proceed to Step 1.

**Pattern that wins every time:** rename fields + `parseFloat()` string money at the caller, pass to the existing component.
**Pattern that ALWAYS costs more:** copy-paste the component and tweak it. Doubles maintenance. Refuse unless Step 3 structural mismatch is real.

## Step 1 — File location

- **`app/portal/components/shared/<Name>.tsx`** — primitives and reusable atoms (StatusBadge, QuantityStepper, ProductCard, etc.)
- **`app/portal/templates/modern/<Name>.tsx`** — template-specific composites (OrderListCard, SubscriptionListCard, DeliverySection)
- **`app/portal/components/global/<Name>.tsx`** — app-wide global chrome (AnnouncementBar, PortalHeader)

If unclear, default to `templates/modern/` and only move to `shared/` once a second consumer appears.

## Step 2 — Prop interface (inline, typed)

```ts
interface Props {
  // Data field — pass typed shape, NOT the full api response envelope
  <item>: <ItemType>;   // import from ~/portal/api/types for shared types
  // Callbacks — narrow signatures; don't accept (id, type) in a list card if type is always the same
  onViewDetails: (id: string) => void;
}
```

Component-local types stay inline. Shared API response types live in `app/portal/api/types.ts`.

## Step 3 — CSS MODULE (hard rule)

**Every portal component uses a CSS module. Do NOT use Tailwind inline.**

- Create `<Name>.module.css` alongside the `.tsx`.
- Import: `import styles from "./<Name>.module.css";`
- Use: `<div className={styles.card}>`

### Why not Tailwind even though the spec uses it?
The spec is a design doc. Spec classes like `w-14`, `flex-1`, `line-clamp-2` may or may not be scanned by Tailwind's `@source "../../portal"` scanner in the current dev build. I've observed classes silently not applying. **CSS modules are 100% reliable.** Mirror `SubscriptionListCard.module.css`, `DetailProductCard.module.css`, etc.

### Port mapping (Tailwind → CSS)
- `w-14 h-14` → `width: 56px; height: 56px;`
- `flex-1 min-w-0` → `flex: 1 1 0%; min-width: 0;`
- `text-xs` → `font-size: 12px;`
- `text-[10px]` → `font-size: 10px;`
- `line-clamp-2` → `display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;`
- `grid grid-cols-1 sm:grid-cols-2 gap-3` → `display: grid; grid-template-columns: 1fr; gap: 12px;` + `@media (min-width: 640px) { grid-template-columns: 1fr 1fr; }`
- Tailwind colors use hex: `text-slate-900` → `#0f172a`, `text-slate-500` → `#64748b`, `bg-slate-50` → `#f8fafc`, `border-slate-200` → `#e2e8f0`

## Step 4 — Compose existing primitives; don't duplicate

Before adding inline styling for repeating UI fragments, check for an existing primitive:
- **Status badge?** Use `~/portal/components/shared/StatusBadge`. Accepts lowercased status strings (`paid`, `fulfilled`, `paused`, etc.).
- **Empty state?** Use `~/portal/components/shared/EmptyState` (takes `icon`, `title`, `description`).
- **Loading spinner?** Use `~/portal/components/shared/LoadingSpinner`.
- **Product detail row?** Use `~/portal/templates/modern/DetailProductCard` for detail views. For compact list-card rendering, inline it (see `SubscriptionListCard`'s internal `ProductItem`).

## Step 5 — Data dependency (props in, no fetch inside)

Components RECEIVE data via props. They do NOT fetch. Parent templates/pages handle fetching.

If the parent's data has different field names than the component expects, **adapt at the caller**:
```tsx
<DetailProductCard
  title={item.title}
  variant={item.variantTitle || undefined}
  qty={item.quantity}
  originalPrice={parseFloat(item.originalUnitPrice) || 0}
  price={parseFloat(item.discountedUnitPrice) || 0}
  currency={item.currencyCode}
/>
```

## Step 6 — List vs detail density

- **List card** context (many rows, cramped): inline compact rendering. 56×56 thumbs, `text-xs` titles, one-line variant, small price row. See `SubscriptionListCard`'s `ProductItem`.
- **Detail page** context (one page, plenty of room): use `DetailProductCard` which has larger, fuller product display.
- Don't use `DetailProductCard` inside a list card — too much density per row.

## Verification

1. `npx tsc --noEmit` — confirm no NEW TS1xxx syntax errors. Pre-existing `~/portal/...` alias noise is baseline, ignore it. tsc is secondary for portal code.
2. **Runtime smoke test** (primary):
   - Load the page that consumes the component
   - Inspect rendering: correct fonts, sizes, spacing, alignment
   - Check responsive (mobile width): grid collapses, text wraps properly
   - Check empty/loading states by toggling data
3. If layout is wrong (oversized image, text collapsed vertically, missing content): your CSS module classes aren't wiring up. Check class names match between `.tsx` and `.module.css`.

## Do NOT

- Do NOT use Tailwind classes inline for portal components
- Do NOT fork a similar existing component — adapt at the caller
- Do NOT fetch data inside the component — take props
- Do NOT cite the design spec as justification for diverging from the CSS-module convention
- Do NOT auto-create a new component without running the reuse check in Step 0
