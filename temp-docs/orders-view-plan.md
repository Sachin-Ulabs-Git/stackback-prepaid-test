# Orders View — Build Plan + Skill Extraction

## Purpose
Add the "All Orders" view to the portal (designed in `Specs/templates/modern-template-full.md`, not yet implemented). Do it manually in phases so we can distill the steps into reusable skills (`add-portal-component`, `add-portal-template`) as we go.

This is the first skill-building exercise in the project. The goal is **correctness over speed**. No bulk edits, no risky shortcuts, no committing between phases unless user explicitly says so.

## Working rules for this exercise
Honor the existing CLAUDE.md rules. In particular:
- **Rule 0** — do exactly what's asked, nothing adjacent, no auto-advance between phases.
- **Rule 10-13** — read before editing, no raw line-range deletions, one risky op at a time, grep for orphan references after every symbol change.
- **Rule 3** — `vite build` is not enough for server-side TS; use `tsc --noEmit` for syntax, actual dev server + smoke test for runtime.
- **User override** — no commits until explicitly told.

Each phase ends with verification primitives listed in the phase; then stop and wait.

---

## Resolved decisions

1. **No order timeline.** The details page does not use `OrderTimeline`. It shows a header + status badges + a **product list** (reusing an existing component — most likely `DetailProductCard` from subscription details, or the products grid used inside `DeliverySection`) + summary. The spec's `OrderTimeline` (L3150) is dropped for v1. Component-reuse decision locked in Phase 4 after reading the candidates.

2. **Linked-subscription pill on `OrderListCard`** → deferred to v2.

3. **Scope = MVP.** List + details + basic Shopify statuses. No sort/filter, no mobile CTAs, no linked-sub pill, no timeline.

---

## Phase 1 — Backend + API client (endpoint + types)

### What this phase produces
- `app/routes/app_proxy.$.tsx` — two new branches:
  - `GET /api/orders?after=cursor&first=N` → list customer's orders via Shopify Admin `customer.orders` connection
  - `GET /api/order/:id` → single order detail via Admin `order(id:)` query
- `app/portal/api/client.ts` — `api.getOrders(after?, first?)` and `api.getOrder(id)`
- Types file: `app/portal/types/order.ts` — shape matching what both server handlers return

### Design decisions baked into this phase
- **Data source: Admin API.** Orders are not persisted locally. Each read goes to Shopify Admin. (Consistent with `/api/trending`, `/api/products`.)
- **Cursor pagination** — new for this codebase. List endpoint returns `{edges, pageInfo: {hasNextPage, endCursor}}`. Consumer sends `after=<cursor>`. Document this in the skill.
- **Auth** — `logged_in_customer_id` session pattern, same as existing endpoints. Server derives `gid://shopify/Customer/${logged_in_customer_id}`.
- **Admin client** — use `unauthenticated.admin(shop)` pattern already in place for trending/products.

### Verification for Phase 1
- `npx tsc --noEmit` — no new errors in the touched files
- Hit `/apps/stackback-portal/api/orders` in a browser as a logged-in test customer → valid JSON with `edges` and `pageInfo`
- Hit `/apps/stackback-portal/api/order/gid://shopify/Order/...` → valid JSON with the single-order shape
- grep: no orphan references to removed symbols (if any are removed/renamed)

### Skill extraction after Phase 1
Capture in a temp note (not yet in the skill file):
- How to add a new app-proxy branch (auth check, customer-id extraction, admin client acquisition, GraphQL query call, error handling)
- When to choose DB vs Admin vs Hybrid as the data source
- How to write the matching `api.<method>()` wrapper
- Where types live, naming conventions

**Stop at end of Phase 1. Wait for user approval to move to Phase 2.**

---

## Phase 2 — Pick a product-card reuse target (no new component unless forced)

### What this phase produces
Zero new files by default. A decision + proof:
- Read the two candidate components: `app/portal/templates/modern/DetailProductCard.tsx` and the products-grid rendering inside `app/portal/templates/modern/DeliverySection.tsx`.
- Compare their prop shapes against the order-line-item shape from Phase 1 types.
- **Decide:** can one of them be used as-is for order products in the list view and the details view? Can it be used with a small prop-adaptation at the caller side?
- If yes → proceed to Phase 3 with the reuse choice documented.
- **Only if no existing component fits** → create a new `OrderProductCard` as a minimal variant, and justify why reuse failed.

### Why this before the list card
Locks in the reuse decision. Skill content becomes "how to evaluate reuse" — which is the real discipline the user wants enforced.

### Verification for Phase 2
- A short written decision (inside `temp-docs/orders-view-plan.md` or a separate note) saying: "Product rendering for orders will use `<ComponentName>`. Prop adaptation: <none | these fields remapped>. No new component created."
- If a new component IS created: `tsc --noEmit` clean + mock render + justification of why existing components didn't fit.

### Skill extraction after Phase 2
First real content for `.claude/skills/add-portal-component/SKILL.md`:
- **Reuse-first checklist** — before creating anything new:
  1. Grep `docs/modern-template-map.md` for role match
  2. Read the candidate component(s)
  3. Compare props to the incoming data shape
  4. If minor mismatch → adapt at caller, do not fork
  5. Only create new if genuinely different shape/behavior
- File location rules (only if a new component is needed)
- Naming + prop-interface conventions
- Styling pattern — copy from the closest existing component

**Stop at end of Phase 2. Wait for user approval.**

---

## Phase 3 — List view end-to-end

### What this phase produces
- `OrderListCard` React component — reuses `StatusBadge` + `OrderProductCard`
- Nav integration:
  - `LeftSidebar` — add "All Orders" item
  - `MobileFilterPills` — add same
- `ModernDashboard` — branch on `activeNav === "all_orders"` to render orders list (data via `api.getOrders()`)
- App router/state — support `"all_orders"` in `currentPage` enum

### First user-visible slice
Click the "All Orders" tab → see orders list.

### Verification for Phase 3
- `tsc --noEmit` clean
- Dev server running
- Log in as a test customer with orders in that shop
- Click "All Orders" → loading → list renders with correct data, correct status badges, correct product cards
- Click "Subscriptions" back → returns to subscriptions list
- No console errors

### Skill extraction after Phase 3
Second real content for `add-portal-component/SKILL.md`:
- How to integrate a component into a template's nav-state branching
- Data-fetching pattern at the list level (useEffect + api + local state)
- Loading + error UI conventions

First real content for `add-portal-template/SKILL.md`:
- Where nav items live (`LeftSidebar`, `MobileFilterPills`)
- How app router state maps to rendered variants

**Stop at end of Phase 3. Wait.**

---

## Phase 4 — Details view

### What this phase produces
- `OrderDetailsPage` — composes header + status badges + **product list (reusing an existing component — `DetailProductCard` from subscription details, or the products grid used inside `DeliverySection`)** + summary
- No new timeline component. No linked-subscription pill (deferred per MVP scope).
- Router wiring: `onViewOrderDetails(order)` → navigate to order detail page
- Data: `api.getOrder(id)` on mount

### Component-reuse decision
At the start of this phase, read `docs/modern-template-map.md` + the candidate files (`DetailProductCard.tsx`, `DeliverySection.tsx`) and pick the best reuse target. Document the choice in the skill. If the existing component takes props that don't quite match an order's product shape, adapt inputs at the page level — do not fork the component.

### Verification for Phase 4
- `tsc --noEmit` clean
- From list, click "View Details" → details page renders correctly with reused product cards
- Back navigation returns to the list (list state intact)
- No console errors
- `grep -n OrderProductCard\\|DetailProductCard` in the new page confirms reuse (not duplicated code)

### Skill extraction after Phase 4
Final content for `add-portal-template/SKILL.md`:
- New page wrapper pattern
- **Component reuse checklist** — before creating anything new, grep the map doc and the existing `app/portal/components/shared/` + `app/portal/templates/modern/` for a match. Only create new when reuse is genuinely impossible.
- Data fetching on mount for a detail page
- Router wiring conventions

---

## After all 4 phases
- Both skills (`add-portal-component/SKILL.md` and `add-portal-template/SKILL.md`) have real, tested content.
- `portal-builder/AGENT.md` conventions section gets filled in.
- **Validation step:** invoke the skill on a smaller, unrelated addition (e.g., the `TabBar` primitive flagged in `docs/modern-template-map.md` Spec → no impl list). If it works without me re-deciding steps, skills are good. If not, fix them.

## Out of scope for this exercise
- Commits (user decides when)
- v2 features (linked-subscription pill, filters, sort, mobile CTAs for orders)
- Persisting orders locally (future optimization; right now Admin query on every read)
- Replacing the existing `SubscriptionListCard` or touching subscription flows

## Files that will be touched (total expected)
- `app/routes/app_proxy.$.tsx` — 2 new branches
- `app/portal/api/client.ts` — 2 new methods
- `app/portal/types/order.ts` — NEW file
- `app/portal/components/shared/OrderProductCard.tsx` OR `app/portal/templates/modern/OrderProductCard.tsx` — NEW (location decided in Phase 2)
- `app/portal/templates/modern/OrderListCard.tsx` — NEW
- `app/portal/pages/OrderDetailsPage.tsx` — NEW (matches existing `SubscriptionDetailsPage` location). Product rendering REUSES existing component (`DetailProductCard` or `DeliverySection` products grid) — no new timeline or product-card file.
- `app/portal/templates/modern/LeftSidebar.tsx` — add nav item
- `app/portal/templates/modern/MobileFilterPills.tsx` — add nav item
- `app/portal/templates/modern/ModernDashboard.tsx` — branch on `activeNav`
- `app/portal/App.tsx` or equivalent router — add `"all_orders"` + detail routing
- `.claude/skills/add-portal-component/SKILL.md` — updated Phases 2, 3
- `.claude/skills/add-portal-template/SKILL.md` — updated Phases 3, 4
- `.claude/agents/portal-builder/AGENT.md` — updated after Phase 4

All other files: **do not touch.**
