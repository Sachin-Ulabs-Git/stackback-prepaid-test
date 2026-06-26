# Skill Learnings — Running Log

Informal notes captured per phase while building the orders view. Consolidated into `.claude/skills/*/SKILL.md` after Phase 4.

---

## Phase 1 — Backend + API client (adding a proxy endpoint)

### Adding a proxy endpoint
- New branches go into `app/routes/app_proxy.$.tsx` catch-all loader, ordered near thematically-similar endpoints (e.g., orders near products/trending).
- Auth guard at top of each authenticated branch: `if (!shop || !customerId) return jsonResponse({ error: "Unauthorized" }, 401);`
- Admin client: `const { admin } = await unauthenticated.admin(shop);` then `admin.graphql(query, { variables })`.
- Cross-resource security check for detail endpoints — verify ownership (`order.customer?.id !== customerGid → 403`). Without this, any logged-in customer can read another's data by guessing IDs.
- Response envelope: `{ success: boolean, <payload> }`. Errors: `{ error: "..." }` + HTTP status.

### URL and ID conventions
- Pass **numeric IDs** in URLs, not GIDs. Build GIDs server-side inline.
- Pattern: ``id.startsWith('gid://') ? id : `gid://shopify/${Resource}/${id}` ``
- When returning IDs from GraphQL to the client, strip to numeric: `String(id).split("/").pop()`.
- No generic `buildGid` helper exists — just inline. `normalizeGid` in `app/portal/utils/shopify.ts` is ProductVariant-only.
- `gidToNumeric` exists in `app/portal/utils/cart.ts` for the client side.

### Types
- Shared API response types live at `app/portal/api/types.ts` (new location established in Phase 1).
- Per-component types stay inline with the component that uses them.

### API client (`app/portal/api/client.ts`)
- Methods return `Promise<TypedResponse>`.
- Use `URLSearchParams` for multi-param URLs, template literal with `encodeURIComponent()` for single-param.

### Pagination — first fork in the decision tree
- **Admin-API-backed reads** → cursor-based (`after`/`endCursor`), matches Shopify GraphQL connection shape.
- **DB-backed reads** → integer `page`/`limit`.
- Skill must make this an explicit decision point when planning an endpoint.

### GraphQL response shape
- Transform raw GraphQL `{edges: [{node: ...}]}` into consumer-friendly flat arrays server-side. Don't expose the edges/nodes wrapping to the client.
- Keep money values as strings from `shopMoney.amount` to preserve precision.

### Verification
- `npx tsc --noEmit` is the right runtime-adjacent check for server TS (not `vite build` — that's client-only).
- Pre-existing type errors in unrelated files shouldn't block merging your changes. Verify by stashing your edits, re-running, and confirming the error existed before.
- Runtime smoke test is the definitive check for GraphQL queries — static type checking can't validate Shopify field names against the API version.

---

## Phase 2 — Reuse evaluation (product-card for orders)

### Decision: reuse `DetailProductCard` as-is. Zero new files.

### Mapping from `OrderLineItem` → `DetailProductCard` props
| Order field (API) | Component prop | Transform |
|---|---|---|
| `title` | `title` | direct |
| `variantTitle \| null` | `variant` | `\|\| undefined` |
| `quantity` | `qty` | rename only |
| `image` | `image` | direct |
| `originalUnitPrice` (string) | `originalPrice` (number) | `parseFloat()` |
| `discountedUnitPrice` (string) | `price` (number) | `parseFloat()` |
| `currencyCode` | `currency` | rename only |
| — | `discount` | component auto-computes |
| — | `action`/`actionLabel`/`unpaid`/`isFreebie`/swap-* | not used for orders |

### Learnings (reuse-first discipline)
1. **Reuse-first is verifiable.** Concrete steps:
   a. Grep `docs/modern-template-map.md` for role match.
   b. Read the candidate's prop interface.
   c. Mentally map inputs to outputs.
   d. Identify mismatches.
   e. Decide if caller-side adaptation is small.
   - Small adaptation (rename + parse) → reuse.
   - Structural mismatch (different internal state, different rendering) → new component justified.
2. **Caller-side adaptation over forking.** Renaming fields and parsing strings at the call site is cheap; forking doubles maintenance. Project convention.
3. **Composite components are NOT product-card candidates.** `DeliverySection` *uses* `DetailProductCard` — it's a consumer pattern, not the reuse target. Easy to confuse; read the prop list to distinguish.
4. **Strict strings server-side, parse at render.** Money values stay as strings through the API for precision; components needing `Intl.NumberFormat` get numbers via `parseFloat` at the call site. Don't push number conversion into the server response.
5. **A "reuse phase" that produces zero files is a success, not a failure.** The output is a documented decision + the rejected alternatives explained.

## Phase 3 — List view end-to-end (OrderListCard + ModernDashboard branching)

### Check existing wiring BEFORE adding
`LeftSidebar` and `MobileFilterPills` already had the `all_orders` nav item. Grep for the nav key first. Saves needless edits, avoids duplication.

### Dashboard branching pattern
When a template page renders different list types depending on nav state:
- Keep state PER data source (don't mash into one `any[]`).
- Branch in both `useEffect` (for the fetch) AND in the render JSX.
- Return early for the non-matching case so the else-branches stay untouched.

```tsx
// State
const [orders, setOrders] = useState<OrderListItem[]>([]);
const [ordersLoading, setOrdersLoading] = useState(false);

// Fetch branch
useEffect(() => {
  if (activeNav === "all_orders") fetchOrders();
  else fetchSubscriptions(currentPage, activeNav);
}, [...]);

// Render branch
{activeNav === "all_orders" ? (
  ordersLoading ? <Spinner /> :
  ordersError ? <Error /> :
  orders.length === 0 ? <Empty /> :
  <OrderList orders={orders} />
) : (
  // existing subscriptions branch
)}
```

### Pagination pattern depends on data source
- DB-backed (`/api/subscriptions`) → integer `page`/`limit` + numbered pagination UI
- Admin-API-backed (`/api/orders`) → cursor `after`/`endCursor` → "Load More" button or infinite scroll
- For MVP: okay to skip pagination UI entirely (fetch first N, done). Add pagination as follow-up.

### List cards use INLINE compact product rendering, not DetailProductCard
- Phase 2's "reuse DetailProductCard" decision applies to the DETAIL view.
- LIST cards need denser, smaller product rows — inline them (see `SubscriptionListCard`'s `ProductItem` helper function).
- `OrderListCard` follows this pattern: inline image + title + variant + qty + price row.
- Reuse target differs by consumer: **list = inline compact**, **detail = `DetailProductCard`**.

### View-details wrapper pattern
ModernDashboard exposes `onViewDetails: (id, type) => void` to all list cards. OrderListCard takes `(id) => void` and the parent wraps:
```tsx
<OrderListCard onViewDetails={(id) => onViewDetails(id, "order")} />
```
Keeps child cards simple; type dispatch lives in the parent.

### Style convention: DO NOT diverge from CSS modules for "spec fidelity"
- Most portal components use CSS modules (`Component.module.css`).
- Spec is a DESIGN DOC using Tailwind for author convenience. That's not a code convention.
- **Phase 3 mistake:** I chose inline Tailwind for OrderListCard citing "matches spec exactly, fewer files". The classes (`w-14`, `flex-1`, `text-xs`, `line-clamp-2`) did not apply at runtime — either Tailwind's `@source "../../portal"` scanner missed the new file, or portal CSS doesn't fully include Tailwind utilities at component level. Result: images rendered at natural size, text collapsed vertically, completely unusable.
- **Fix:** converted OrderListCard to CSS module (`OrderListCard.module.css`) matching SubscriptionListCard's pattern. Worked immediately.
- **Rule:** Match the nearest neighbor's style convention. Don't cite the spec as justification to diverge — specs are for design intent, not coding convention.

### TSC is noisy for portal code; don't trust its output blindly
- `tsconfig.json` has `baseUrl: "."` but NO `paths` entry. The `~/` alias works at runtime via Vite, not tsc.
- Result: ~30+ pre-existing TS2307 errors for `~/portal/...` imports, plus cascading TS7006 implicit-any.
- Signal worth trusting for portal code: **TS1xxx (real syntax errors)**. Everything else is noise.
- Real verification for portal code = **dev-server smoke test**. tsc is secondary.

### Phase 4 gap is acceptable
If Phase 3's click target (View Details) routes to a page Phase 4 builds, DON'T add placeholder routing just to plug the gap. Keep Phase 3 scope tight, ship it broken-at-the-edge, Phase 4 closes the loop.

## Phase 4 — Details page (OrderDetailsPage + ModernOrderDetails + router wiring)

### Details page two-file pattern
Portal convention for detail pages splits into two files:
- `app/portal/pages/<ResourceDetails>Page.tsx` — thin template picker wrapper (uses `useTemplate()`, delegates to the right template)
- `app/portal/templates/modern/Modern<Resource>Details.tsx` — actual rendering, data fetch, loading/error state

Mirror this split even if there's only one template today. `SubscriptionDetailsPage.tsx` → `ModernDetails.tsx` is the established pattern; `OrderDetailsPage.tsx` → `ModernOrderDetails.tsx` follows it.

### Reuse pays off (Phase 2 decision validated)
`DetailProductCard` was chosen as the reuse target in Phase 2. In the details page, the `OrderLineItem → DetailProductCard` adapter is 7 lines per item. Zero new component files. Exactly what Phase 2 predicted.

### Router changes for a new detail type
Three places in `App.tsx` need touching when adding a new detail type:
1. **Import** the new page wrapper.
2. **popstate handler** — add a URL-path branch (`parts[0] === "order"`).
3. **Render conditional** — branch on `selectedSub.type`: `type === "order"` → `<OrderDetailsPage />`, else existing `<SubscriptionDetailsPage />`.

The `handleViewDetails` callback doesn't need a change — it already pushes `/apps/stackback-portal/${type}/${id}` which works for any type.

### Don't rebuild plumbing you don't need
MVP order details page does NOT need:
- Timeline (user decision)
- Edit/pause/resume actions (no such flows for orders)
- Focus bar, payment-due banner, info section (subscription-specific)
Just: back button → header (number/date/total/badges) → items list → address blocks. That's it. Resist the urge to mirror every section of `ModernDetails`.

### CSS module default — no Tailwind temptation this time
Applied the Phase 3 learning directly: created `ModernOrderDetails.module.css` from the start. No Tailwind inline experiment. Zero layout bugs.

### Final skill shape
After Phase 4, `add-portal-component` and `add-portal-template` skills should capture:
- **Reuse-first checklist** (Phase 2)
- **CSS module convention** (Phase 3 fix)
- **Proxy endpoint + types + api wrapper** flow (Phase 1)
- **Dashboard branching pattern** (Phase 3)
- **Detail page two-file pattern + router wiring** (Phase 4)
- **tsc is noisy for portal — runtime smoke test is primary verification** (all phases)
- **Rule 0 discipline — no scope creep, one phase at a time, no commits until told**
