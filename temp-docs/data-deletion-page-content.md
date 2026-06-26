# Data Deletion — page content (source of truth)

Copy for the public data-deletion pages. Split across two locations:
- **Instructions** → host on the **main website** at `https://stackback.ai/data-deletion`
  (this is Meta's **Data Deletion Instructions URL**). Content below.
- **Status** → served by **this app** at `https://app.stackback.ai/data-deletion/status`
  (route `app/routes/data-deletion_.status.tsx`) — the page the **Data Deletion Callback**
  (`app/routes/webhooks.facebook.data-deletion.tsx`) points users to.

---

## Instructions page (`/data-deletion`)

**StackBack — Data Deletion**

StackBack sends WhatsApp notifications on behalf of Shopify merchants. We process merchant account
data and end-customer contact data (phone numbers and WhatsApp message logs).

**To request deletion of your data:**

1. Email **privacy@stackback.ai** with the subject "Data Deletion Request" and the phone number or
   store associated with your data, **or**
2. If you are a merchant, uninstall StackBack from your Shopify admin — this triggers deletion of
   your store's data.

**What we delete:** stored WhatsApp credentials, contact phone numbers, and message event logs.

**Timeline:** within 30 days of the request.

**Status:** we reply with a confirmation code; check the status of your request at
`https://app.stackback.ai/data-deletion/status`.

---

## Status page (`/data-deletion/status`)

**Data Deletion Request Status**

- With `?code=<code>`: "Request **{code}** — received and processing. Your data will be deleted
  within 30 days. Questions? Email privacy@stackback.ai with your confirmation code."
- Without a code: "Enter the confirmation code from your deletion request, or email
  privacy@stackback.ai. Back to [Data Deletion instructions](/data-deletion)."

---

## Contact
`privacy@stackback.ai` — ensure this inbox exists / is monitored before submitting App Review.
