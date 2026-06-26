---
name: add-portal-endpoint
description: Add a new app-proxy endpoint that the portal's React code will consume. Covers the server branch in app_proxy.$.tsx, the typed api client method, and shared response types. Invoke when any new data needs to flow from the server to the portal UI.
---

# Add a portal app-proxy endpoint

## When to invoke
- Portal UI needs data the server doesn't currently expose
- Adding a mutation (POST) the portal triggers via a button / form

## Inputs to gather from user
1. **Path** — e.g. `GET /api/orders`, `POST /confirm-edit`
2. **What data** — brief description of the payload (request + response shape)
3. **Data source** — DB / Admin API / Hybrid (DB + Admin enrichment). See `docs/portal-data-fetching.md` for the existing mix.
4. **Auth model** — session-based (logged-in customer, requires `logged_in_customer_id`) / public / JWT. Defaults to session-based if not specified.

## Step 1 — Decide data source and pagination up front

| Data source | Pagination | When |
|---|---|---|
| DB (local Postgres) | integer `page`/`limit` | subscriptions, bundles, customer table reads |
| Admin API (Shopify GraphQL) | cursor `after`/`endCursor` (GraphQL connection) | orders, products, collections, metaobjects |
| Hybrid (DB + Admin enrichment) | match the DB side (integer) | subscription list with product image enrichment |

## Step 2 — Add the server branch to `app/routes/app_proxy.$.tsx`

Place the new branch near thematically-similar endpoints (e.g., orders near products/trending).

### Authenticated-branch template (session-based)
```ts
if (pathParts[0] === "api" && pathParts[1] === "<resource>") {
  if (!shop || !customerId) return jsonResponse({ error: "Unauthorized" }, 401);

  // parse query params (with validation + sensible defaults)
  const first = Math.min(Math.max(parseInt(url.searchParams.get("first") || "20", 10), 1), 50);
  const after = url.searchParams.get("after");
  const customerGid = `gid://shopify/Customer/${customerId}`;

  try {
    const { admin } = await unauthenticated.admin(shop);
    const response = await admin.graphql(
      `#graphql
      query (...) { ... }`,
      { variables: { ... } }
    );
    const data = await response.json();

    // MANDATORY: log GraphQL errors explicitly, don't return empty silently
    if (data?.errors) {
      console.error("[api/<resource>] GraphQL errors:", JSON.stringify(data.errors));
      return jsonResponse({ error: "GraphQL query failed", details: data.errors }, 500);
    }

    // Transform raw edges/nodes into flat consumer-friendly shape
    const result = (data?.data?.root?.edges || []).map((e: any) => { ... });

    return jsonResponse({ success: true, <resource>: result, pageInfo: { ... } });
  } catch (error) {
    console.error("[api/<resource>] Error:", error);
    return jsonResponse({ error: "Failed to fetch <resource>" }, 500);
  }
}
```

### Cross-resource security check (detail endpoints)
When the endpoint returns a specific resource by ID, verify it belongs to the logged-in customer:
```ts
if (order.customer?.id !== customerGid) {
  return jsonResponse({ error: "Not authorized for this order" }, 403);
}
```
Without this, a logged-in customer can fetch another customer's resource by guessing the ID.

### Response envelope
- Success: `{ success: true, <payload> }`
- Error: `{ error: "message", details?: {...} }` + appropriate HTTP status

## Step 3 — URL and ID conventions

- **Pass numeric IDs in URLs, not GIDs.** Example: `?id=12345`, not `?id=gid%3A%2F%2Fshopify%2FOrder%2F12345`.
- **Build GIDs server-side inline** before calling Admin:
  ```ts
  const orderGid = orderIdParam.startsWith("gid://") ? orderIdParam : `gid://shopify/Order/${orderIdParam}`;
  ```
- **Strip GIDs to numeric before returning:** `id: String(n.id).split("/").pop() || n.id`
- No generic `buildGid` helper exists; just inline. `normalizeGid` in `app/portal/utils/shopify.ts` is ProductVariant-only.
- `gidToNumeric()` in `app/portal/utils/cart.ts` is client-side.

## Step 4 — GraphQL pitfalls (Shopify Admin October25)

- `LineItem.image` is deprecated/unreliable. Use `variant { image { url } }`.
- `LineItem.variantTitle` exists but `variant { title }` is the safer path.
- Money fields — always as `somePriceSet { shopMoney { amount currencyCode } }`. Keep amounts as **strings** all the way to the client (precision). Parse with `parseFloat()` at render time only.
- GraphQL connection shape — flatten `{edges: [{node: X}]}` to `X[]` server-side; don't expose edges to the client.

## Step 5 — Add the response type to `app/portal/api/types.ts`

```ts
export interface <ResourceListItem> {
  id: string;                  // Numeric ID as string
  // ... fields matching what the transformer returns
}

export interface <ResourceListResponse> {
  success: boolean;
  <resource>: <ResourceListItem>[];
  pageInfo: {
    hasNextPage: boolean;
    endCursor: string | null;
  };
}
```

Per-component types stay inline with their component. Shared API response types live in this one file.

## Step 6 — Add the typed method to `app/portal/api/client.ts`

```ts
import type { <ResourceListResponse> } from "./types";

// In the api object:
get<Resource>s: (after: string | null = null, first = 20): Promise<<ResourceListResponse>> => {
  const params = new URLSearchParams();
  params.set("first", String(first));
  if (after) params.set("after", after);
  return portalFetch<<ResourceListResponse>>(`api/<resource>s?${params.toString()}`);
},
```

## Verification

1. `npx tsc --noEmit` — check for new TS1xxx (syntax) errors. Ignore pre-existing `~/portal/...` path-alias errors and their implicit-any cascades (tsconfig debt, Vite resolves at runtime).
2. **Runtime smoke test** (primary verification — tsc can't validate Shopify field names or auth flow):
   - Hit the URL as a logged-in customer: `https://<shop>.myshopify.com/apps/stackback-portal/api/<resource>`
   - Expect a `{ success: true, ... }` JSON
   - If empty when it shouldn't be, check dev-app logs for `[api/<resource>]` — the mandatory GraphQL error logger will have captured the issue.

## Common failures

| Symptom | Cause | Fix |
|---|---|---|
| Endpoint returns empty array silently | `data.data` is null because GraphQL has errors | Add the `if (data?.errors)` logger + 500 response |
| `Unexpected field 'image'` on LineItem | Deprecated field at LineItem level | Use `variant { image { url } }` |
| 401 for all requests | `logged_in_customer_id` not in query | App proxy config issue, not code |
| 500 "not authorized" on detail endpoint | Cross-resource check firing correctly | Verify the requesting customer actually owns the resource |

## Do NOT

- Do NOT expose full GIDs in URLs
- Do NOT return raw GraphQL `{edges: [{node: ...}]}` to the client
- Do NOT swallow `data.errors` silently (always log + return 500)
- Do NOT mix data sources in one endpoint unless genuinely needed (DB + Admin enrichment)
