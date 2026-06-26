# Revisit Backlog

Things we noticed but deferred. Add to this list whenever something is parked for later.

## Pending

1. **Logo centralisation required for customer side**
   Portal logo lives in the `portal_modern` metaobject's `header_logo` field. Landing pages don't read from there, so PortalHeader falls back to shop name text on landing. Move the merchant logo to a single shared location (e.g. shop-level setting or its own metaobject) so both portal and every landing page use the same source.

2. **All Orders page — link subscriptions to orders and show dynamic content from DB**
   Current orders page is partially static. Wire it up so each subscription's order history pulls from DB (orders table joined to subscription/bundle ids) and renders accurate dynamic content for status, dates, totals, line items.

3. **Freebies/Rewards on Bundle Landing Page**
   Bundle plan option freebies don't show on the landing page. Liquid template (`landing-page-proxy.server.ts:221-232`) doesn't include `freebies` in the options bootstrap. Metaobject stores freebies as `list.product_reference` (just product GIDs) — `nthOrder` (delivery trigger) is lost during sync. Fix: add `freebies_json` (type: json) field to `$app:subscribe_plan_option` in all 3 TOMLs, sync full JSON in `subscribe-metaobject.server.ts`, add Liquid render in proxy. Frontend already handles it (`transformSchedule` reads `opt.freebies`, `ScheduleCard` renders reward pills).
