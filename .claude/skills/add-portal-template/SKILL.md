---
name: add-portal-template
description: Add a new portal template, a new dashboard nav branch, or a new detail page. Handles router wiring, data fetching at page level, loading/error/empty states, and the two-file wrapper pattern for detail pages. Invoke when adding anything page-sized or adding a new navigation target.
---

# Add a portal template / dashboard branch / detail page

## When to invoke
- Adding a new top-level nav item that needs its own list + fetch (e.g., "All Orders" tab)
- Adding a new detail page for a resource (e.g., Order Details)
- Changing what renders when a user navigates to a route

NOT for: single components inside an existing page (use `add-portal-component`) or adding new data endpoints (use `add-portal-endpoint` first).

## Three kinds of work this skill covers

| Kind | Example | Which step below |
|---|---|---|
| **Dashboard branch** (new nav state, same dashboard page) | "All Orders" tab shows orders instead of subscriptions | Step 2A |
| **Detail page** (new resource type viewed by id) | `OrderDetailsPage` when clicking an order | Step 2B |
| **Whole new template** (alternative to "modern" template) | `classic` template with different layout | Out of scope for MVP — modern is the only template |

## Prerequisites

- The backend endpoint(s) must already exist. If not, invoke `add-portal-endpoint` first.
- The relevant api client methods must exist on `app/portal/api/client.ts` with typed returns.
- Any required child components should exist (or invoke `add-portal-component` first).

## Step 1 — Check what's already wired

`LeftSidebar.tsx` and `MobileFilterPills.tsx` may already have the nav item you think you need to add. Grep before editing:

```
grep -n "<nav_key>" app/portal/templates/modern/LeftSidebar.tsx app/portal/templates/modern/MobileFilterPills.tsx
```

If the item is there, skip to Step 2. If not, add a new entry to both files' `navItems` arrays (they're static, 3 fields each: `key`, `label`, `icon` or just `key`/`label`).

## Step 2A — Dashboard branch (list + fetch)

Inside `app/portal/templates/modern/ModernDashboard.tsx`:

### 2A.1 — Parallel state per data source
Don't reuse the existing `subscriptions` state for a different data shape. Add separate state:

```ts
const [<resource>, set<Resource>] = useState<<ResourceType>[]>([]);
const [<resource>Loading, set<Resource>Loading] = useState(false);
const [<resource>Error, set<Resource>Error] = useState<string | null>(null);
```

### 2A.2 — Separate fetch function
```ts
const fetch<Resource> = useCallback(() => {
  set<Resource>Loading(true);
  set<Resource>Error(null);
  api.get<Resource>(null, 20)
    .then((data) => set<Resource>(data.<resource> || []))
    .catch((err: any) => set<Resource>Error(err.message))
    .finally(() => set<Resource>Loading(false));
}, []);
```

### 2A.3 — Branch in useEffect
```ts
useEffect(() => {
  if (!portal.loggedIn) { setLoading(false); return; }
  if (activeNav === "<nav_key>") {
    fetch<Resource>();
  } else {
    fetchSubscriptions(currentPage, activeNav);
  }
}, [currentPage, activeNav, fetchSubscriptions, fetch<Resource>, portal.loggedIn]);
```

### 2A.4 — Branch in render (loading / error / empty / list)
```tsx
) : activeNav === "<nav_key>" ? (
  <resource>Loading ? (
    <LoadingSpinner text="Loading <resource>..." />
  ) : <resource>Error ? (
    <div className={styles.errorBox}>
      <p className={styles.errorText}>Error: {<resource>Error}</p>
    </div>
  ) : <resource>.length === 0 ? (
    <EmptyState icon={Package} title="No <resource> yet" description="..." />
  ) : (
    <div className={styles.list}>
      {<resource>.map((item, idx) => (
        <<ResourceCard>
          key={`<resource>-${item.id}-${idx}`}
          <item>={item}
          onViewDetails={(id) => onViewDetails(id, "<resource>")}
        />
      ))}
    </div>
  )
) : /* existing subscriptions branch */
```

### 2A.5 — Pagination
- Admin-API-backed with cursors → skip full pagination UI in MVP (fetch first 20, show "Load More" later)
- DB-backed with integer pages → reuse `<Pagination>` component the same way subscriptions do

## Step 2B — Detail page (two-file pattern)

Mirror `SubscriptionDetailsPage` → `ModernDetails` structure.

### 2B.1 — Create the thin page wrapper
`app/portal/pages/<Resource>DetailsPage.tsx`:
```tsx
import { useTemplate } from "~/portal/context/PortalContext";
import Modern<Resource>Details from "~/portal/templates/modern/Modern<Resource>Details";

interface Props {
  <resource>Id: string;
  onBack: () => void;
}

export default function <Resource>DetailsPage({ <resource>Id, onBack }: Props) {
  const { key } = useTemplate();
  if (key === "modern") return <Modern<Resource>Details <resource>Id={<resource>Id} onBack={onBack} />;
  return <Modern<Resource>Details <resource>Id={<resource>Id} onBack={onBack} />;
}
```

### 2B.2 — Create the actual rendering
`app/portal/templates/modern/Modern<Resource>Details.tsx`:
- Fetch on mount via `api.get<Resource>(id)` inside `useEffect([id])`
- Local `loading` / `error` / data state
- Early-return loading and error states
- Compose from existing shared primitives (`StatusBadge`, `DetailProductCard`, `EmptyState`)
- Wrap in a CSS module (`Modern<Resource>Details.module.css`) — NOT Tailwind inline

MVP contents: back button → header card (primary data + status badges) → items section → optional address / metadata sections. Don't mirror every section of `ModernDetails` — only what your resource actually needs.

## Step 3 — Router wiring (App.tsx)

Three edits to `app/portal/App.tsx`:

### 3.1 — Import the new page wrapper
```tsx
import <Resource>DetailsPage from "~/portal/pages/<Resource>DetailsPage";
```

### 3.2 — popstate handler — add URL-path branch
```tsx
} else if (parts[0] === "<resource>" && parts[1]) {
  setSelectedSub({ id: parts[1], type: "<resource>" });
  setCurrentPage("detail");
}
```

### 3.3 — Render conditional
```tsx
{currentPage === "detail" && selectedSub && (
  selectedSub.type === "<resource>" ? (
    <<Resource>DetailsPage <resource>Id={selectedSub.id} onBack={handleBack} />
  ) : /* existing subscription/bundle branches */
)}
```

`handleViewDetails` does NOT need editing — it already pushes `/apps/stackback-portal/${type}/${id}` generically. Children just need to pass the right `type` string to `onViewDetails`.

## Step 4 — Loading / error / empty conventions

- **Loading:** `<LoadingSpinner text="..." />` from `~/portal/components/shared/LoadingSpinner`
- **Error:** `<div className={styles.errorBox}><p className={styles.errorText}>Error: {err}</p></div>` (errorBox / errorText classes exist in `ModernDashboard.module.css`; for detail pages, a simple inline style is fine)
- **Empty:** `<EmptyState icon={SomeLucideIcon} title="..." description="..." />` from `~/portal/components/shared/EmptyState`

## Verification

1. `npx tsc --noEmit` — no new TS1xxx errors. Ignore `~/portal/...` path-alias noise.
2. **Runtime smoke test** (the real verification):
   - Navigate to the new nav item / click through to the new detail page
   - Watch loading → data → empty/error transitions
   - Try browser back/forward — `popstate` handler should restore state
   - Check URL updates (`/apps/stackback-portal/<resource>/<id>`)
   - Refresh the detail page URL directly — should restore the correct page (popstate initial handler fires on mount via `useRoute()`)

## Do NOT

- Do NOT pile everything into one shared `data` state for multiple resource types — keep separate state per source.
- Do NOT fetch data inside leaf components. Fetch at the template/page level; pass via props.
- Do NOT use Tailwind inline — use CSS modules (`<Name>.module.css`). This is non-negotiable.
- Do NOT mirror every section of `ModernDetails` just because it exists. MVP = only what your resource actually needs.
- Do NOT advance to the next step before verifying the current one runs clean at runtime.
