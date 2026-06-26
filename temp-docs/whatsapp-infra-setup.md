# StackBack WhatsApp — Meta / BSP Setup Notes

Operational/setup state for the WhatsApp integration. Companion to the implementation spec — this covers the human-side work (Meta dashboard, BSP dashboards, merchant onboarding, env vars, gating) that the code spec doesn't.

## Meta setup state (current)

- **Meta App**: created on personal FB account, attached to StackBack Business Portfolio.
- **App type**: Business app, "Connect to customers via WhatsApp" use case.
- **Integration mode**: "Integrate with API" (not "Become a Partner" yet).
- **Sandbox WABA**: auto-provisioned. Test number `+1 555 657-7944`. `PHONE_NUMBER_ID` + `WABA_ID` saved.
- **Tokens**: temporary token for dev experimentation; long-lived System User token for `.env`.
- **U.LABS Business Verification**: required for App Review. Start at `business.facebook.com → Security Center`. 3–10 business days.
- **App Review**: not yet submitted. Required to take Cloud API merchants beyond Testers.
- **Tech Provider status**: not yet applied for. Deferred to post-Path-A launch.

## BSP scope (v1)

All four adapters built in v1: Cloud API, Wati, Interakt, Gupshup. Drives UI planning up front so we don't rework per provider.

| Provider | List templates | Create templates via API | Webhook URL configured by |
|---|---|---|---|
| Cloud API | ✓ | ✓ | Us (app-level, once) |
| Gupshup | ✓ | ✓ | Merchant (BSP dashboard) |
| Wati | ✓ | ✗ (dashboard only) | Merchant (BSP dashboard) |
| Interakt | ✓ | ✗ (dashboard only) | Merchant (BSP dashboard) |

UI implication: the **"Create new template"** action only renders for Cloud API + Gupshup. For Wati/Interakt the template mapping UI is dropdown-only, with help text directing merchants to create templates in their BSP dashboard first.

## Per-provider credentials (drives onboarding UI fields)

Single onboarding page with provider picker at top, credential fields below switching based on selection.

### Cloud API
- Access Token (system user token from merchant's Meta Business Manager)
- Phone Number ID
- WABA ID
- Default language

### Wati
- API Key (Wati dashboard → API → bearer token)
- Tenant ID (visible in dashboard URL: `app.wati.io/teams/{tenantId}/...`)
- Default language

### Interakt
- API Key (Interakt dashboard → Developer Settings → Secret Key, base64-encoded)
- Default language

### Gupshup
- API Key (Gupshup dashboard → My Apps → API Key)
- App Name (their identifier for the WhatsApp app)
- Source phone number (E.164 without `+`)
- Default language

## Onboarding flow per provider

```
Settings → WhatsApp → Connect
    1. Pick provider
    2. Credential fields appear (per provider)
    3. "How to get these" → expand inline guide (provider-specific)
    4. [Verify and connect] → adapter.verifyConnection()
                              → encrypt + store creds
                              → return display name + phone for confirmation
    5. → routed to Template Mapping page
    6. (BSP only) → also shown the webhook URL to paste into BSP dashboard
                    Cloud API skips this — webhooks already flow (see below)
```

Template Mapping page (same UI for all providers):
- For each StackBack event key:
  - Dropdown from `listTemplates()` (status = APPROVED only)
  - Variable mapper: `{{1}}, {{2}}, ...` → StackBack context fields
  - [Send test] button
  - [Enable] toggle
- For Cloud API + Gupshup only: `[ + Create new template ]` button at the top.

## Webhook architecture

Webhooks = how the provider tells StackBack about message status, customer replies, template approvals, quality changes. Without them, StackBack is fire-and-forget — no delivery confirmations, no reply handling, no STOP keyword processing.

**Two patterns, depending on provider:**

### Cloud API — single app-level URL, configured by us once

```
URL: https://app.stackback.io/webhooks/whatsapp/cloud_api
```

Configured **one time** in `Meta App Dashboard → WhatsApp → Configuration → Webhook`. Verify token = `META_WEBHOOK_VERIFY_TOKEN`. Subscribed fields: `messages`, `message_template_status_update`, `account_update`.

When a merchant grants StackBack's app access to their WABA (via system user token in Path A), their WABA automatically starts firing events to that single URL. **Merchant does no webhook configuration.** StackBack identifies which merchant by parsing `entry[].id` (the WABA ID) from the payload and looking up `whatsappConfigs.wabaId`.

Implication: when adding a Cloud API merchant, there's no "paste this URL into Meta" step. Token grant alone is sufficient.

### Wati / Interakt / Gupshup — per-shop URL, pasted by merchant

```
URL: https://app.stackback.io/webhooks/whatsapp/{provider}/{shopToken}
```

`shopToken` = HMAC-SHA256(`shop`, `WHATSAPP_WEBHOOK_SIGNING_SECRET`), base64url-encoded. StackBack generates this URL during onboarding (after credentials verify) and shows it to the merchant with instructions like:

- **Wati**: "Go to your Wati dashboard → Webhooks → Add Webhook → paste this URL"
- **Interakt**: "Go to Developer Settings → Webhook URL → paste this URL"
- **Gupshup**: "In your Gupshup app settings → Callback URL → paste this URL"

shopToken in the path identifies the merchant; provider in the path tells StackBack which adapter's webhook parser to use.

### Code implication

Two Remix routes:
- `app/routes/webhooks.whatsapp.cloud_api.tsx` — Cloud API only, no path params. Looks up shop from payload's WABA ID.
- `app/routes/webhooks.whatsapp.$provider.$shopToken.tsx` — BSPs only. Resolves shop from token.

## Env vars

Deploy env (production, staging, dev):

```
META_APP_ID=...
META_APP_SECRET=...                       # webhook signature verification (Cloud API)
META_WEBHOOK_VERIFY_TOKEN=...             # any random string
WHATSAPP_WEBHOOK_SIGNING_SECRET=...       # for per-shop URL token (BSPs)
WHATSAPP_MASTER_KEY=...                   # 32-byte base64; credential encryption

# Sandbox/dev only:
META_WA_DEV_ACCESS_TOKEN=...
META_WA_DEV_PHONE_ID=...
META_WA_DEV_WABA_ID=...
```

Generate keys:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # MASTER_KEY
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"      # verify/signing tokens
```

No env vars for Wati/Interakt/Gupshup — all credentials are per-merchant, stored in `whatsappConfigs.credentials`.

## What App Review unblocks (Cloud API path only)

| Without App Review | After approval |
|---|---|
| Only Testers can grant Cloud API token access | Any merchant can grant token access |
| Sandbox WABA only for end-to-end testing | Production sends from real merchant WABAs |
| 5 verified test recipients per number | Standard tier limits per merchant phone number |
| Cloud API app invisible in merchants' system user app picker | App appears in their picker for token generation |

**Wati / Interakt / Gupshup paths unaffected** — those work without Meta App Review since the BSP holds the Meta-side authorization.

## What Tech Provider status unblocks (later)

- Embedded Signup for Cloud API path (one-click "Connect WhatsApp")
- Programmatic per-WABA webhook subscription (`POST /{wabaId}/subscribed_apps`)
- Multi-tenant token management at scale

Apply post-Path-A launch. Not blocking v1.

## Test recipients (Cloud API sandbox only)

Sandbox WABA only sends to verified test numbers. Add via `WhatsApp → API Setup → Manage phone number list`. Up to 5: Shubham, Rohan, Jash, Shubhi, + 1 reserve for pilot.

Wati / Interakt / Gupshup don't have this restriction.

## Pilot before App Review

- **Cloud API**: add 3–5 friendly merchants as Testers on the Meta App (`App Roles → Testers`). They accept via Facebook notifications, then run Path A against their real WABA.
- **Wati / Interakt / Gupshup**: no Tester gating. BSP credentials work immediately. Pilot in parallel.

## Open decisions

1. Cloud API webhook auto-subscribe via `subscribed_apps` post App Review — implement immediately or stay on the automatic app-level subscription forever?
2. Default country code per shop: `IN` schema default; expose in admin UI for non-IN shops?
3. Tester FB accounts on the Meta app: all four founders, or just Shubham?
4. Embedded Signup timeline: immediately after Path A ships, or after N paying customers?
5. BSP picker default in onboarding UI: Cloud API (cleanest), or no default to force conscious choice?