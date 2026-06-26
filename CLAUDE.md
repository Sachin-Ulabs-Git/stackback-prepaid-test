

# Learn more about configuring your app at https://shopify.dev/docs/apps/tools/cli/configuration



client\_id = "24b539515bca044201608f575446520d"

name = "Stackback Dev"

application\_url = "https://constantly-ruling-martin.ngrok-free.app/"

embedded = true

handle = "stackback-dev"



\[webhooks]

api\_version = "2025-04"



\[\[webhooks.subscriptions]]

topics = \["app\_subscriptions/update"]

uri = "/webhooks/app/app-subscriptions-update"



\[\[webhooks.subscriptions]]

topics = \["subscription\_contracts/create"]

uri = "/webhooks/app/subscription-contracts-create"



\[\[webhooks.subscriptions]]

topics = \["fulfillment\_orders/scheduled\_fulfillment\_order\_ready"]

uri = "/webhooks/app/fulfillment-orders-scheduled-fulfillment-order-ready"



\[\[webhooks.subscriptions]]

topics = \["draft\_orders/update"]

uri = "/webhooks/app/draft\_orders-update"



\[\[webhooks.subscriptions]]

topics = \["selling\_plan\_groups/update"]

uri = "/webhooks/app/selling-plan-groups-update"



\[\[webhooks.subscriptions]]

topics = \["app/scopes\_update"]

uri = "/webhooks/app/scopes\_update"



\[\[webhooks.subscriptions]]

topics = \["app/uninstalled"]

uri = "/webhooks/app/uninstalled"



\[\[webhooks.subscriptions]]

uri = "/webhooks/compliance/customers/data\_request"

compliance\_topics = \["customers/data\_request"]



\[\[webhooks.subscriptions]]

uri = "/webhooks/compliance/customers/redact"

compliance\_topics = \["customers/redact"]



\[\[webhooks.subscriptions]]

uri = "/webhooks/compliance/shop/redact"

compliance\_topics = \["shop/redact"]



\[\[webhooks.subscriptions]]

topics = \["orders/create"]

uri = "/webhooks/app/orders-create"



\[access\_scopes]

\# Learn more at https://shopify.dev/docs/apps/tools/cli/configuration#access\_scopes

scopes = "read\_all\_orders,read\_assigned\_fulfillment\_orders,read\_cart\_transforms,read\_customer\_payment\_methods,read\_customers,read\_delivery\_customizations,read\_inventory,read\_locations,read\_merchant\_managed\_fulfillment\_orders,read\_orders,read\_own\_subscription\_contracts,read\_payment\_mandate,read\_products,read\_publications,read\_purchase\_options,read\_script\_tags,read\_store\_credit\_accounts,read\_third\_party\_fulfillment\_orders,unauthenticated\_read\_checkouts,unauthenticated\_write\_checkouts,write\_app\_proxy,write\_cart\_transforms,write\_delivery\_customizations,write\_discounts,write\_draft\_orders,write\_merchant\_managed\_fulfillment\_orders,write\_orders,write\_own\_subscription\_contracts,write\_payment\_mandate,write\_products,write\_purchase\_options,write\_script\_tags,write\_shipping,write\_store\_credit\_account\_transactions,write\_third\_party\_fulfillment\_orders,write\_customers,read\_markets"



\[auth]

redirect\_urls = \[

  "https://constantly-ruling-martin.ngrok-free.app/auth/callback",

  "https://constantly-ruling-martin.ngrok-free.app/auth/shopify/callback",

  "https://constantly-ruling-martin.ngrok-free.app/api/auth/callback",

]



\[app\_proxy]

url = "https://constantly-ruling-martin.ngrok-free.app/app\_proxy"

subpath = "stackback-portal"

prefix = "apps"



\[pos]

embedded = false



# Working rules (read before every non-trivial task)

These rules exist because the same behavioral failure mode has wasted significant time repeatedly. Do not skip.

## Rule 0 (overrides everything below)

**Do exactly what the user asks. Nothing more. Nothing adjacent. Nothing "while I'm here." Nothing from a previously-approved plan unless the user explicitly says "next step" or authorizes it again.** If you think something else needs doing, tell the user and wait. Scope authorization is per-step, not per-plan. "Delete what you identified" authorizes deletion, not the next step in the plan. "What is X" is a read-only question, not a license to then change X.

## Verification discipline

1. **Baseline before risky edits.** Record concrete primitives before any bulk operation: line count, export count, console count, test counts. Use these to verify after.

2. **Primitive verification is mandatory, not optional.** The cheapest possible check (`grep -c`, `wc -l`) runs BEFORE every commit of a bulk edit. Never skip because a build passed.

3. **Build passing is not verification.** `vite build` and most bundlers transpile without type-checking. For server-side TS, build passing does NOT verify runtime identifier resolution — undefined `const` or function references only surface when the code is actually executed. Verify the SPECIFIC thing that could have broken (function count, symbol presence, etc.).

4. **Stop-on-anomaly rule.** If a signal does not match expectations, STOP. Do not invent a plausible story to keep moving. The cost of 2 minutes of investigation is always lower than the cost of a bad commit.

5. **Two different implementations producing identical output = diff them.** Do not treat as validation. Coincidence is vanishingly unlikely — find the shared bug.

6. **Do not repair broken approaches.** If the first attempt at a technique fails in a non-trivial way, switch tools (a real AST parser, hand over to user, narrow the scope). Sunk-cost rewriting the same broken approach is a trap.

7. **No hand-rolled parsers/tools for production files without unit testing** on 3 known inputs first. Prefer `ts-morph`, TypeScript compiler API, or existing lint rules over regex.

8. **Respect exact user scope.** When the user authorizes one step, that authorizes ONLY that step. Multi-step plans do not auto-advance. Re-ask for each step.

9. **Checkpoint after every risky step.** Commit + verify + ask before the next step — not "run the whole plan, then ask."

10. **Read the bytes before you delete them.** Before any range-based delete (sed line ranges, regex, bulk find-replace), read the actual range. Top-level constants, types, GraphQL queries, comments, and imports live between functions — they are not invisible filler. Reading 200 lines once is trivial.

11. **Delete by symbol, not by line range.** If you must delete code, locate the precise symbol boundaries (one function, one const). Raw line ranges like `sed 2533,2813d` are unsafe because the file contains arbitrary top-level statements, not "functions separated by whitespace."

12. **Grep for orphan references after every named-symbol removal.** After removing a function, export, const, type, etc., grep the file AND the repo for the symbol name. Any remaining reference is a broken dependency. This is the single check that catches silent orphan-reference bugs. Free. Run it.

13. **One risky operation per step. Never batch destructive operations.** Do not combine 11 sed ranges into one command. Do: one range → verify (read + grep + build) → next range. When it breaks, you know exactly which change caused it. Batching destructive ops hides which specific change was wrong.

The underlying bug being addressed: optimizing for forward momentum over correctness, and rationalizing anomalies to keep going. The fix is not "be more careful" (empty). It is making the checks above mandatory structural steps that run regardless of how confident the plan feels.
