/**
 * Bundle Fragment Template
 * Returns Liquid template for fetching bundle data from metaobject.
 * Used by /bundle-fragment endpoint for on-demand loading.
 *
 * Pattern follows portal-drawer-choose-options.ts
 */

/**
 * Returns Liquid template fragment for a bundle.
 * Fetches bundle metaobject by handle and extracts shipping + options data.
 *
 * @param appId - Shopify App ID for metaobject type
 * @param shopHandle - Shop handle (without .myshopify.com)
 */
export function getBundleLiquidFragment(appId: string, shopHandle: string, installId: string = ""): string {
  const bundleType = `app--${appId}--bundle`;
  const installSuffix = installId ? `-${installId}` : "";

  return `
{% comment %} Bundle Fragment - Fetches bundle metaobject data {% endcomment %}
{% assign bundle_handle = '${shopHandle}-bundle-' | append: bundle_code_param | append: '${installSuffix}' %}
{% assign bundle_mo = shop.metaobjects['${bundleType}'][bundle_handle] %}

{% if bundle_mo %}
<script type="application/json" class="drawer-bundle-data">
{
  "bundle_code": {{ bundle_mo.bundle_code.value | default: 0 }},
  "title": {{ bundle_mo.title.value | json }},
  "bundle_type": {{ bundle_mo.bundle_type.value | json }},
  "status": {{ bundle_mo.status.value | json }},
  "moneyFormat": {{ shop.money_format | json }},
  "currency": {{ shop.currency | json }},
  "shipping": {
    "type": {{ bundle_mo.shipping_type.value | default: "free" | json }},
    "countries": {% if bundle_mo.shipping_zones.value %}{{ bundle_mo.shipping_zones.value | json }}{% else %}[]{% endif %},
    "static_rates": {% if bundle_mo.shipping_static_rates.value %}{{ bundle_mo.shipping_static_rates.value | json }}{% else %}[]{% endif %}
  },
  "options": [
    {% for option in bundle_mo.plan_options.value %}
      {% unless forloop.first %},{% endunless %}
      {
        "optionCode": {{ option.option_code.value | default: 0 }},
        "title": {{ option.title.value | json }},
        "planFreq": {
          "value": {{ option.freq_value.value | default: 1 }},
          "unit": {{ option.freq_unit.value | default: "months" | json }}
        },
        "planDuration": {{ option.duration_min.value | default: 1 }},
        "plan_type": {% if option.duration_type.value == "range" %}true{% else %}false{% endif %},
        "duration_min": {{ option.duration_min.value | default: 2 }},
        "duration_max": {{ option.duration_max.value | default: 12 }},
        "discount": {
          "type": {{ option.discount_type.value | default: "none" | json }},
          "value": {{ option.discount_value.value | default: 0 }}
        },
        "subtype": {{ option.subtype.value | default: "prepaid" | json }},
        "subtype_config": {
          "prepaid": {% if option.subtype.value == "prepaid" or option.subtype.value == "both" %}true{% else %}false{% endif %},
          "pay_as_you_go": {% if option.subtype.value == "pay_as_you_go" or option.subtype.value == "both" %}true{% else %}false{% endif %}
        },
        "freebies": [
          {% for fb in option.freebies2.value %}
            {% unless forloop.first %},{% endunless %}
            {% assign fresh = all_products[fb.productHandle] %}
            {
              "productId": {{ fb.productId | json }},
              "variantId": {{ fb.variantId | json }},
              "productTitle": {{ fresh.title | default: fb.productTitle | json }},
              "productHandle": {{ fb.productHandle | json }},
              "productImage": {{ fresh.featured_image.src | default: fb.productImage | json }},
              "nthOrder": {{ fb.nthOrder | default: 1 }}
            }
          {% endfor %}
        ],
        "tag": {{ option.tag.value | default: "" | json }}
      }
    {% endfor %}
  ]
}
</script>
{% else %}
<div class="drawer-bundle-error" data-error="not-found">Bundle not found</div>
{% endif %}
  `.trim();
}
