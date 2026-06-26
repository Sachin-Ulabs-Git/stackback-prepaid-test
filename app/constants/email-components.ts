/**
 * Email Component System — string builder functions for composing email templates.
 *
 * Each function returns an HTML string with Handlebars variables as literals.
 * Templates are composed at seed time, stored as full HTML in DB, rendered with Handlebars at send time.
 *
 * Styles from docs/new-email-spec.md — all inconsistencies standardized.
 */

// ── 1. emailShell ──
// Outer wrapper: HTML boilerplate, brand logo header, merchant footer.
// Used by all 14 templates.
export function emailShell(title: string, content: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
</head>
<body style="margin:0;padding:0;background:#f6f7fb;font-family:Arial,Helvetica,sans-serif;color:#111;">
<div style="max-width:640px;margin:0 auto;background:#fff;">
<div style="padding:20px 24px;border-bottom:1px solid #eee;">
{{#if brand_logo_url}}<img src="{{brand_logo_url}}" alt="{{shop_name}}" style="height:28px;vertical-align:middle;">{{else}}<strong>{{shop_name}}</strong>{{/if}}
</div>
<div style="padding:24px;">
${content}
</div>
<div style="padding:20px 24px;color:#666;font-size:12px;">
<p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">This is a transactional message related to your purchase with {{shop_name}}.</p>
<p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">{{merchant_name}} &bull; {{shop_domain}}<br>{{merchant_address_line1}} {{merchant_address_line2}} {{merchant_city}} {{merchant_state}} {{merchant_postcode}} {{merchant_country}}</p>
<p style="color:#666;font-size:13px;margin:0;line-height:1.5;">Powered by <a href="https://www.stackback.ai" style="color:#666;text-decoration:none;font-weight:600;">StackBack</a></p>
</div>
</div>
</body>
</html>`;
}

// ── 2. heading ──
export function heading(text: string): string {
  return `<h1 style="font-size:18px;margin:0 0 8px;">${text}</h1>`;
}

// ── 3. paragraph ──
export function paragraph(html: string, variant: "normal" | "muted" = "normal"): string {
  if (variant === "muted") {
    return `<p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">${html}</p>`;
  }
  return `<p style="margin:0 0 14px;line-height:1.5;">${html}</p>`;
}

// ── 4. ctaButton ──
// Always wrapped in <div> for consistent spacing.
export function ctaButton(label: string, href: string): string {
  return `<div style="margin:18px 0 4px;"><a href="${href}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 16px;background:{{brand_primary_color}};color:#fff!important;text-decoration:none;border-radius:6px;font-weight:bold;">${label}</a></div>`;
}

// ── 5. card ──
export function card(content: string): string {
  return `<div style="border:1px solid #eee;border-radius:8px;padding:16px;margin:16px 0;">${content}</div>`;
}

// ── 6. cardHeading ──
export function cardHeading(text: string): string {
  return `<h2 style="font-size:16px;margin:0 0 8px;">${text}</h2>`;
}

// ── 7. metadataPills ──
export function metadataPills(pills: string[]): string {
  const pillsHtml = pills.map(p =>
    `<span style="display:inline-block;padding:2px 8px;border:1px solid #eee;border-radius:999px;font-size:12px;color:#444;margin-right:6px;">${p}</span>`
  ).join("");
  return `<div style="margin-bottom:8px;">${pillsHtml}</div>`;
}

// ── 8. itemsTable ──
// Renders {{#each items}} block. showPrice controls the Price column.
export function itemsTable(showPrice: boolean = true): string {
  const priceHeader = showPrice ? `<th style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;width:100px;">Price</th>` : "";
  const priceCell = showPrice ? `<td style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;width:100px;">{{price}} {{../currency}}</td>` : "";

  return `<table role="presentation" aria-label="Items" style="width:100%;border-collapse:collapse;">
<thead><tr>
<th style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">Item</th>
<th style="text-align:right;padding:8px 4px;border-bottom:1px solid #f0f0f0;font-size:14px;width:60px;">Qty</th>
${priceHeader}
</tr></thead>
<tbody>
{{#each items}}<tr>
<td style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">{{title}}{{#if variant}} &mdash; {{variant}}{{/if}}</td>
<td style="text-align:right;padding:8px 4px;border-bottom:1px solid #f0f0f0;font-size:14px;width:60px;">{{qty}}</td>
${priceCell}
</tr>{{/each}}
</tbody>
</table>`;
}

// ── 9. freebiesSection ──
// Two modes: "standalone" (own card with heading + thead) or "inline" (inside existing card).
export function freebiesSection(mode: "standalone" | "inline" = "standalone"): string {
  if (mode === "inline") {
    return `{{#if freebies.length}}
<div style="margin-top:8px;">
<p style="color:#666;font-size:13px;margin:0 0 6px;"><strong>Freebies in this delivery</strong></p>
<table role="presentation" aria-label="Freebies" style="width:100%;border-collapse:collapse;">
<tbody>
{{#each freebies}}<tr>
<td style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">{{title}}{{#if delivery_number}} (Delivery #{{delivery_number}}){{/if}}</td>
<td style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">{{qty}}</td>
</tr>{{/each}}
</tbody>
</table>
</div>
{{/if}}`;
  }

  // Standalone: own card with heading + thead
  return `{{#if freebies.length}}
${card(
  cardHeading("Freebies included") +
  `<table role="presentation" aria-label="Freebies" style="width:100%;border-collapse:collapse;">
<thead><tr>
<th style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">Freebie</th>
<th style="text-align:right;padding:8px 4px;border-bottom:1px solid #f0f0f0;font-size:14px;width:60px;">Qty</th>
</tr></thead>
<tbody>
{{#each freebies}}<tr>
<td style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">{{title}}{{#if delivery_number}} (Delivery #{{delivery_number}}){{/if}}</td>
<td style="text-align:right;padding:8px 4px;border-bottom:1px solid #f0f0f0;font-size:14px;width:60px;">{{qty}}</td>
</tr>{{/each}}
</tbody>
</table>`
)}
{{/if}}`;
}

// ── 10. changesBlock ──
// Renders {{#each changes}} with type-based rendering.
export function changesBlock(): string {
  return `{{#if changes.length}}
${card(
  cardHeading("What changed") +
  `{{#each changes}}
{{#if (eq type "product_swap")}}<p style="display:block;margin:6px 0;">Product swapped: <strong>{{from_product.title}}</strong> &rarr; <strong>{{to_product.title}}</strong></p>{{/if}}
{{#if (eq type "bundle_product_swap")}}<p style="display:block;margin:6px 0;">Product swapped: <strong>{{from_product.title}}</strong> &rarr; <strong>{{to_product.title}}</strong></p>{{/if}}
{{#if (eq type "add_products")}}{{#each products}}<p style="display:block;margin:6px 0;">Added: <strong>{{title}}</strong> x {{quantity}} ({{price}} {{../../currency}})</p>{{/each}}{{/if}}
{{#if (eq type "remove_products")}}{{#each products}}<p style="display:block;margin:6px 0;">Removed: <strong>{{title}}</strong> x {{quantity}}</p>{{/each}}{{/if}}
{{#if (eq type "quantity_change")}}{{#each products}}<p style="display:block;margin:6px 0;">Quantity changed: <strong>{{title}}</strong> &mdash; {{oldQuantity}} &rarr; {{newQuantity}}</p>{{/each}}{{/if}}
{{/each}}`
)}
{{/if}}`;
}

// ── 11. paymentDueNotice ──
// Conditional: only renders when net_delta > 0.
export function paymentDueNotice(): string {
  return `{{#if (gt net_delta 0)}}
${paragraph("An additional payment is required to complete these changes.", "muted")}
${ctaButton("Pay additional {{amount_due}} {{currency}}", "{{invoice_link_url}}")}
{{/if}}`;
}

// ── 12. storeCreditNotice ──
// Conditional: only renders when net_delta < 0.
export function storeCreditNotice(): string {
  return `{{#if (lt net_delta 0)}}
${card(
  cardHeading("Store credit issued") +
  `<p style="color:#666;font-size:13px;margin:0;line-height:1.5;">We've added <strong>{{store_credit_amount}} {{currency}}</strong> as store credit to your account for future use.</p>`
)}
{{/if}}`;
}

// ── 13. paymentBreakdown ──
// Subtotal / Shipping / Tax / Total rows. Used inside the summary card of
// PAYG invoice + payment-success emails so the customer can see the
// shipping (and tax, when shop is tax-exclusive) baked into the total.
//
// Each row renders only when the underlying value is set. The Total row
// is always rendered.
export function paymentBreakdown(): string {
  const row = (label: string, valueExpr: string) =>
    `<tr><td style="padding:6px 0;font-size:13px;color:#666;">${label}</td>` +
    `<td style="padding:6px 0;font-size:13px;color:#666;text-align:right;">${valueExpr}</td></tr>`;
  const totalRow = (label: string, valueExpr: string) =>
    `<tr><td style="padding:8px 0;border-top:1px solid #eee;font-size:14px;font-weight:bold;">${label}</td>` +
    `<td style="padding:8px 0;border-top:1px solid #eee;font-size:14px;font-weight:bold;text-align:right;">${valueExpr}</td></tr>`;

  return `<table role="presentation" aria-label="Totals" style="width:100%;border-collapse:collapse;margin-top:8px;">
<tbody>
{{#if subtotal}}${row("Subtotal", "{{subtotal}} {{currency}}")}{{/if}}
{{#if shipping_cost}}${row("Shipping", "{{shipping_cost}} {{currency}}")}{{/if}}
{{#if tax_amount}}${row("Tax", "{{tax_amount}} {{currency}}")}{{/if}}
${totalRow("Total", "{{amount_due}} {{currency}}")}
</tbody>
</table>`;
}
