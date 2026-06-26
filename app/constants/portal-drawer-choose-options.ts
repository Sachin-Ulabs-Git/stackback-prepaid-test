/**
 * Choose Options Drawer Template
 * Renders the product selection drawer for customer portal
 * Uses internal namespace format for app proxy Liquid context
 *
 * Updated to use <portal-choose-options> web component for rendering.
 * Component now fetches data on-demand via loadProduct(handle).
 */

/**
 * Returns Liquid template fragment for a single product.
 * Used by /product-fragment endpoint for on-demand loading.
 * Assumes `product` variable is already assigned in the Liquid context.
 */
export function getChooseOptionsLiquidFragment(): string {
  return `
      {% assign current_variant = product.selected_or_first_available_variant %}

      {% comment %} ==================== BUILD PURCHASE OPTIONS DATA ==================== {% endcomment %}
      {% comment %} Build variant data from metaobject references {% endcomment %}
      {% assign has_any_purchase_option = false %}
      {% assign variant_data = '' %}
      {% assign first_item = true %}

      {% for variant in product.variants %}
        {% assign purchase_options_metafield = variant.metafields["{{PURCHASE_OPTIONS_NAMESPACE}}"]["metaobjects"] %}

        {% assign has_subscription = false %}
        {% assign has_bundle = false %}
        {% assign subscriptions_json_array = '' %}
        {% assign first_subscription = true %}
        {% assign bundles_json_array = '' %}
        {% assign first_bundle = true %}
        {% assign variant_serial_number = "001" %}
        {% comment %} Custom-checkout dummyVariants: accumulate across ALL of this
           variant's plans (a variant can be in multiple subscribe plans). {% endcomment %}
        {% assign variant_dummy_entries = '' %}
        {% assign variant_dummy_variants_json = 'null' %}

        {% if purchase_options_metafield != blank %}
          {% for metaobject in purchase_options_metafield.value %}
            {% comment %} Check type using system.type which contains internal format like "app--270384562177--subscribe_plan" {% endcomment %}
            {% assign metaobject_type = metaobject.system.type | downcase %}

            {% if metaobject_type contains "subscribe_plan" %}
              {% if metaobject.active.value == true %}
                {% assign has_subscription = true %}
                {% assign has_any_purchase_option = true %}

                {% comment %} Extract serialNumber + MERGE this plan's dummyVariants into the
                   variant-level accumulator (a variant can belong to multiple plans;
                   each contributes distinct option codes). {% endcomment %}
                {% assign subscribe_products_json = metaobject.products_json.value %}
                {% if subscribe_products_json %}
                  {% for prod_info in subscribe_products_json %}
                    {% assign prod_variant_id = prod_info.variantId | remove: 'gid://shopify/ProductVariant/' %}
                    {% assign current_vid = variant.id | remove: 'gid://shopify/ProductVariant/' %}
                    {% if prod_variant_id == current_vid %}
                      {% assign dv_json = prod_info.dummyVariants | json %}
                      {% if dv_json != 'null' and dv_json != '{}' and dv_json != '' %}
                        {% assign dv_len = dv_json.size | minus: 1 %}
                        {% assign dv_inner = dv_json | slice: 0, dv_len | remove_first: '{' %}
                        {% if variant_dummy_entries != '' %}{% assign variant_dummy_entries = variant_dummy_entries | append: ',' %}{% endif %}
                        {% assign variant_dummy_entries = variant_dummy_entries | append: dv_inner %}
                      {% endif %}
                      {% assign raw_serial = prod_info.serialNumber | plus: 0 %}
                      {% if raw_serial < 10 %}
                        {% assign variant_serial_number = '00' | append: raw_serial %}
                      {% elsif raw_serial < 100 %}
                        {% assign variant_serial_number = '0' | append: raw_serial %}
                      {% else %}
                        {% assign variant_serial_number = raw_serial %}
                      {% endif %}
                      {% break %}
                    {% endif %}
                  {% endfor %}
                {% endif %}

                {% comment %} Build subscription JSON from metaobject fields {% endcomment %}
                {% capture single_subscription_json %}
                  {
                    "active": true,
                    "plan_id": {{ metaobject.plan_id.value | default: 0 }},
                    "subscribe_code": {{ metaobject.subscribe_code.value | default: 0 }},
                    "title": {{ metaobject.title.value | json }},
                    "shipping": {
                      "type": {{ metaobject.shipping_type.value | default: "free" | json }},
                      "countries": {% if metaobject.shipping_zones.value %}{{ metaobject.shipping_zones.value | json }}{% else %}[]{% endif %},
                      "static_rates": {% if metaobject.shipping_static_rates.value %}{{ metaobject.shipping_static_rates.value | json }}{% else %}[]{% endif %}
                    },
                    "options": [
                      {% for option in metaobject.plan_options.value %}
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
                          "subtype_config": {
                            "prepaid": {% if option.subtype.value == "prepaid" or option.subtype.value == "both" %}true{% else %}false{% endif %},
                            "pay_as_you_go": {% if option.subtype.value == "pay_as_you_go" or option.subtype.value == "both" %}true{% else %}false{% endif %}
                          },
                          "tag": {
                            "label": {{ option.tag_label.value | json }},
                            "color": {{ option.tag_color.value | json }}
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
                          "orderIndex": {{ forloop.index0 }}
                        }
                      {% endfor %}
                    ]
                  }
                {% endcapture %}

                {% comment %} Append to subscriptions array {% endcomment %}
                {% unless first_subscription %}
                  {% assign subscriptions_json_array = subscriptions_json_array | append: ',' %}
                {% endunless %}
                {% assign subscriptions_json_array = subscriptions_json_array | append: single_subscription_json %}
                {% assign first_subscription = false %}
              {% endif %}

            {% elsif metaobject_type contains "bundle" %}
              {% comment %} Flash-sale bundles are surfaced only on their flash-sale landing page, never on regular PDPs / portal widgets. {% endcomment %}
              {% if metaobject.active.value == true and metaobject.show_on_pdp.value == true and metaobject.is_flash_sale_bundle.value != true %}
                {% assign has_bundle = true %}
                {% assign has_any_purchase_option = true %}

                {% comment %}
                  Variants are stored as list.variant_reference - Shopify resolves them to variant objects.
                  Each variant has: id, title, price, sku, product (parent product object).
                  products_json contains additional metadata (quantity, required, group).
                  This supports multiple variants of the same product in the bundle.
                {% endcomment %}
                {% assign bundle_variants = metaobject.variants.value %}
                {% assign bundle_products_json = metaobject.products_json.value %}
                {% assign enriched_products = '' %}
                {% assign first_product = true %}

                {% if bundle_variants %}
                  {% if group_bundle_variants and metaobject.bundle_type.value == "mix_and_match" %}
                    {% comment %} GROUPED MODE: one entry per parent product with optionLevels + siblings {% endcomment %}
                    {% assign seen_product_ids = "" %}
                    {% for bundle_variant in bundle_variants %}
                      {% assign parent_product = bundle_variant.product %}
                      {% assign parent_id = parent_product.id | append: "" %}
                      {% assign padded_id = "|" | append: parent_id | append: "|" %}
                      {% unless seen_product_ids contains padded_id %}
                        {% assign seen_product_ids = seen_product_ids | append: padded_id %}

                        {% assign product_metadata = nil %}
                        {% if bundle_products_json %}
                          {% for json_product in bundle_products_json %}
                            {% assign json_variant_id = json_product.variantId | append: '' %}
                            {% assign current_variant_id = bundle_variant.id | append: '' %}
                            {% if json_variant_id contains current_variant_id or current_variant_id contains json_variant_id %}
                              {% assign product_metadata = json_product %}
                              {% break %}
                            {% endif %}
                          {% endfor %}
                        {% endif %}

                        {% unless first_product %}
                          {% assign enriched_products = enriched_products | append: ',' %}
                        {% endunless %}

                        {% assign variant_id_str = bundle_variant.id | append: '' %}
                        {% if variant_id_str contains 'gid://' %}
                          {% assign full_variant_gid = variant_id_str %}
                        {% else %}
                          {% assign full_variant_gid = 'gid://shopify/ProductVariant/' | append: variant_id_str %}
                        {% endif %}

                        {% assign variant_image = bundle_variant.image | default: parent_product.featured_image %}

                        {% comment %} Default variant options {% endcomment %}
                        {% assign variant_options_json = "" %}
                        {% assign first_option = true %}
                        {% for option in parent_product.options_with_values %}
                          {% assign index = option.position | minus: 1 %}
                          {% assign option_value = bundle_variant.options[index] %}
                          {% if option_value and option_value != "Default Title" and option_value != blank %}
                            {% unless first_option %}
                              {% assign variant_options_json = variant_options_json | append: "," %}
                            {% endunless %}
                            {% capture option_entry %}{"name":{{ option.name | json }},"value":{{ option_value | json }}}{% endcapture %}
                            {% assign variant_options_json = variant_options_json | append: option_entry %}
                            {% assign first_option = false %}
                          {% endif %}
                        {% endfor %}

                        {% comment %} Collect siblings (all bundle-configured variants of this parent product) {% endcomment %}
                        {% assign siblings_json = "" %}
                        {% assign first_sibling = true %}
                        {% for sibling_variant in bundle_variants %}
                          {% if sibling_variant.product.id == parent_product.id %}
                            {% assign sib_image = sibling_variant.image | default: parent_product.featured_image %}
                            {% assign sib_id_str = sibling_variant.id | append: '' %}
                            {% if sib_id_str contains 'gid://' %}
                              {% assign sib_full_gid = sib_id_str %}
                            {% else %}
                              {% assign sib_full_gid = 'gid://shopify/ProductVariant/' | append: sib_id_str %}
                            {% endif %}
                            {% assign sib_opts_json = "" %}
                            {% assign first_sib_opt = true %}
                            {% for opt in parent_product.options_with_values %}
                              {% assign idx = opt.position | minus: 1 %}
                              {% assign val = sibling_variant.options[idx] %}
                              {% if val and val != "Default Title" %}
                                {% unless first_sib_opt %}
                                  {% assign sib_opts_json = sib_opts_json | append: "," %}
                                {% endunless %}
                                {% assign val_encoded = val | json %}
                                {% assign sib_opts_json = sib_opts_json | append: val_encoded %}
                                {% assign first_sib_opt = false %}
                              {% endif %}
                            {% endfor %}
                            {% unless first_sibling %}
                              {% assign siblings_json = siblings_json | append: "," %}
                            {% endunless %}
                            {% capture sib_entry %}{"id":{{ sib_full_gid | json }},"price":"{{ sibling_variant.price | money_without_currency | remove: ',' }}","available":{{ sibling_variant.available }},"options":[{{ sib_opts_json }}],"image":"{% if sib_image %}{{ sib_image | image_url: width: 300 }}{% endif %}"}{% endcapture %}
                            {% assign siblings_json = siblings_json | append: sib_entry %}
                            {% assign first_sibling = false %}
                          {% endif %}
                        {% endfor %}

                        {% comment %} Derive optionLevels: distinct values per option position across siblings {% endcomment %}
                        {% assign option_levels_json = "" %}
                        {% assign first_level = true %}
                        {% for option in parent_product.options_with_values %}
                          {% assign idx = option.position | minus: 1 %}
                          {% assign seen_vals = "" %}
                          {% assign values_json = "" %}
                          {% assign first_val = true %}
                          {% for sib_v in bundle_variants %}
                            {% if sib_v.product.id == parent_product.id %}
                              {% assign val = sib_v.options[idx] %}
                              {% if val and val != "Default Title" %}
                                {% assign padded_val = "|" | append: val | append: "|" %}
                                {% unless seen_vals contains padded_val %}
                                  {% assign seen_vals = seen_vals | append: padded_val %}
                                  {% unless first_val %}
                                    {% assign values_json = values_json | append: "," %}
                                  {% endunless %}
                                  {% assign val_encoded = val | json %}
                                  {% assign values_json = values_json | append: val_encoded %}
                                  {% assign first_val = false %}
                                {% endunless %}
                              {% endif %}
                            {% endif %}
                          {% endfor %}
                          {% unless first_level %}
                            {% assign option_levels_json = option_levels_json | append: "," %}
                          {% endunless %}
                          {% capture level_entry %}{"name":{{ option.name | json }},"position":{{ idx }},"values":[{{ values_json }}]}{% endcapture %}
                          {% assign option_levels_json = option_levels_json | append: level_entry %}
                          {% assign first_level = false %}
                        {% endfor %}

                        {% capture product_entry %}
                          {
                            "productId": {{ parent_product.id | json }},
                            "productHandle": {{ parent_product.handle | json }},
                            "productVariantId": {{ full_variant_gid | json }},
                            "productTitle": {{ parent_product.title | json }},
                            "variantOptions": [{{ variant_options_json }}],
                            "productImage": "{% if variant_image %}{{ variant_image | image_url: width: 300 }}{% endif %}",
                            "variantPrice": "{{ bundle_variant.price | money_without_currency | remove: ',' }}",
                            "available": {{ bundle_variant.available }},
                            "quantity": {% if product_metadata %}{{ product_metadata.quantity | default: 1 }}{% else %}1{% endif %},
                            "serialNumber": {% if product_metadata %}{{ product_metadata.serialNumber | default: 1 }}{% else %}1{% endif %},
                            "required": {% if product_metadata %}{{ product_metadata.required | default: true }}{% else %}true{% endif %},
                            "group": {% if product_metadata %}{{ product_metadata.group | json }}{% else %}null{% endif %},
                            "display_only": {% if product_metadata and product_metadata.display_only %}true{% else %}false{% endif %},
                            "dummy_variant_id": {% if product_metadata %}{{ product_metadata.dummy_variant_id | json }}{% else %}null{% endif %},
                            "optionLevels": [{{ option_levels_json }}],
                            "siblings": [{{ siblings_json }}]
                          }
                        {% endcapture %}

                        {% assign enriched_products = enriched_products | append: product_entry %}
                        {% assign first_product = false %}
                      {% endunless %}
                    {% endfor %}
                  {% else %}
                    {% comment %} FLAT MODE: one entry per bundle variant (original behavior) {% endcomment %}
                    {% for bundle_variant in bundle_variants %}
                      {% assign parent_product = bundle_variant.product %}

                      {% assign product_metadata = nil %}
                      {% if bundle_products_json %}
                        {% for json_product in bundle_products_json %}
                          {% assign json_variant_id = json_product.variantId | append: '' %}
                          {% assign current_variant_id = bundle_variant.id | append: '' %}
                          {% if json_variant_id contains current_variant_id or current_variant_id contains json_variant_id %}
                            {% assign product_metadata = json_product %}
                            {% break %}
                          {% endif %}
                        {% endfor %}
                      {% endif %}

                      {% unless first_product %}
                        {% assign enriched_products = enriched_products | append: ',' %}
                      {% endunless %}

                      {% assign variant_id_str = bundle_variant.id | append: '' %}
                      {% if variant_id_str contains 'gid://' %}
                        {% assign full_variant_gid = variant_id_str %}
                      {% else %}
                        {% assign full_variant_gid = 'gid://shopify/ProductVariant/' | append: variant_id_str %}
                      {% endif %}

                      {% assign variant_image = bundle_variant.image | default: parent_product.featured_image %}

                      {% assign variant_options_json = "" %}
                      {% assign first_option = true %}
                      {% for option in parent_product.options_with_values %}
                        {% assign index = option.position | minus: 1 %}
                        {% assign option_value = bundle_variant.options[index] %}
                        {% if option_value and option_value != "Default Title" and option_value != blank %}
                          {% unless first_option %}
                            {% assign variant_options_json = variant_options_json | append: "," %}
                          {% endunless %}
                          {% capture option_entry %}{"name":{{ option.name | json }},"value":{{ option_value | json }}}{% endcapture %}
                          {% assign variant_options_json = variant_options_json | append: option_entry %}
                          {% assign first_option = false %}
                        {% endif %}
                      {% endfor %}

                      {% capture product_entry %}
                        {
                          "productId": {{ parent_product.id | json }},
                          "productHandle": {{ parent_product.handle | json }},
                          "productVariantId": {{ full_variant_gid | json }},
                          "productTitle": {{ parent_product.title | json }},
                          "variantOptions": [{{ variant_options_json }}],
                          "productImage": "{% if variant_image %}{{ variant_image | image_url: width: 300 }}{% endif %}",
                          "variantPrice": "{{ bundle_variant.price | money_without_currency | remove: ',' }}",
                          "available": {{ bundle_variant.available }},
                          "quantity": {% if product_metadata %}{{ product_metadata.quantity | default: 1 }}{% else %}1{% endif %},
                          "serialNumber": {% if product_metadata %}{{ product_metadata.serialNumber | default: 1 }}{% else %}1{% endif %},
                          "required": {% if product_metadata %}{{ product_metadata.required | default: true }}{% else %}true{% endif %},
                          "group": {% if product_metadata %}{{ product_metadata.group | json }}{% else %}null{% endif %},
                          "display_only": {% if product_metadata and product_metadata.display_only %}true{% else %}false{% endif %},
                          "dummy_variant_id": {% if product_metadata %}{{ product_metadata.dummy_variant_id | json }}{% else %}null{% endif %}
                        }
                      {% endcapture %}

                      {% assign enriched_products = enriched_products | append: product_entry %}
                      {% assign first_product = false %}
                    {% endfor %}
                  {% endif %}
                {% endif %}

                {% comment %} Build bundle JSON from metaobject fields {% endcomment %}
                {% capture single_bundle_json %}
                  {
                    "active": true,
                    "show_on_pdp": true,
                    "is_flash_sale_bundle": {% if metaobject.is_flash_sale_bundle.value == true %}true{% else %}false{% endif %},
                    "bundleId": {{ metaobject.bundle_id.value | default: 0 }},
                    "bundle_code": {{ metaobject.bundle_code.value | default: 0 }},
                    "title": {{ metaobject.title.value | json }},
                    "bundle_type": {{ metaobject.bundle_type.value | default: "fixed" | json }},
                    "bundle_config": {{ metaobject.bundle_config.value | json }},
                    "shipping": {
                      "type": {{ metaobject.shipping_type.value | default: "free" | json }},
                      "countries": {% if metaobject.shipping_zones.value %}{{ metaobject.shipping_zones.value | json }}{% else %}[]{% endif %},
                      "static_rates": {% if metaobject.shipping_static_rates.value %}{{ metaobject.shipping_static_rates.value | json }}{% else %}[]{% endif %}
                    },
                    "products": [{{ enriched_products }}],
                    "payment_options": [
                      {% for option in metaobject.plan_options.value %}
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
                          "orderIndex": {{ forloop.index0 }}
                        }
                      {% endfor %}
                    ]
                  }
                {% endcapture %}

                {% comment %} Append to bundles array {% endcomment %}
                {% unless first_bundle %}
                  {% assign bundles_json_array = bundles_json_array | append: ',' %}
                {% endunless %}
                {% assign bundles_json_array = bundles_json_array | append: single_bundle_json %}
                {% assign first_bundle = false %}
              {% endif %}
            {% endif %}
          {% endfor %}
        {% endif %}

        {% comment %} Finalize the merged dummyVariants map (across all of this variant's plans). {% endcomment %}
        {% if variant_dummy_entries != '' %}
          {% assign variant_dummy_variants_json = '{' | append: variant_dummy_entries | append: '}' %}
        {% else %}
          {% assign variant_dummy_variants_json = 'null' %}
        {% endif %}

        {% comment %} Build variant entry if we have any purchase options {% endcomment %}
        {% if has_subscription or has_bundle %}
          {% unless first_item %}
            {% assign variant_data = variant_data | append: ',' %}
          {% endunless %}

          {% capture variant_entry %}
            "{{ variant.id }}": {
              "variant": {
                "id": {{ variant.id }},
                "price": {{ variant.price | divided_by: 100.0 }},
                "title": {{ variant.title | json }},
                "serialNumber": "{{ variant_serial_number }}"
              },
              "dummyVariants": {{ variant_dummy_variants_json }},
              "shipping": null,
              "subscriptions": [{{ subscriptions_json_array }}],
              "bundles": [{{ bundles_json_array }}]
            }
          {% endcapture %}

          {% assign variant_data = variant_data | append: variant_entry %}
          {% assign first_item = false %}
        {% endif %}
      {% endfor %}

      {% comment %} ==================== DATA JSON FOR COMPONENT ==================== {% endcomment %}

      <div class="drawer-choose-options" data-product-handle="{{ product.handle }}" data-product-id="{{ product.id }}" data-variant-id="{{ current_variant.id }}">
        <!-- Product Data JSON (hidden) -->
        <script type="application/json" class="drawer-product-data" style="display:none;">
          {
            "handle": {{ product.handle | json }},
            "productId": {{ product.id | json }},
            "title": {{ product.title | json }},
            "price": {{ current_variant.price | divided_by: 100.0 }},
            "compareAtPrice": {{ current_variant.compare_at_price | default: 0 | divided_by: 100.0 }},
            "image": "{% if product.featured_image %}{{ product.featured_image | image_url: width: 200 }}{% endif %}",
            "variantId": {{ current_variant.id | json }},
            "moneyFormat": {{ shop.money_format | json }},
            "currency": {{ shop.currency | json }},
            "taxesIncluded": {{ cart.taxes_included | default: false }},
            "localeCountry": {{ localization.country.iso_code | default: '' | json }},
            "options": [
              {% for option in product.options_with_values %}
                {
                  "name": {{ option.name | json }},
                  "values": {{ option.values | json }}
                }{% unless forloop.last %},{% endunless %}
              {% endfor %}
            ],
            "variants": [
              {% for variant in product.variants %}
                {
                  "id": {{ variant.id }},
                  "title": {{ variant.title | json }},
                  "price": {{ variant.price | divided_by: 100.0 }},
                  "compare_at_price": {{ variant.compare_at_price | default: 0 | divided_by: 100.0 }},
                  "available": {{ variant.available }},
                  "option1": {{ variant.option1 | json }},
                  "option2": {{ variant.option2 | json }},
                  "option3": {{ variant.option3 | json }}
                }{% unless forloop.last %},{% endunless %}
              {% endfor %}
            ]
          }
        </script>

        <!-- Purchase Options JSON (hidden) -->
        <script type="application/json" class="drawer-purchase-options" style="display:none;">
          { {{ variant_data }} }
        </script>

      </div>
  `;
}

/**
 * Simplified drawer template - only footer needed.
 * Product templates are now loaded on-demand via component.loadProduct()
 */
export const chooseOptionsDrawerTemplate = `
    <!-- Choose Options Footer -->
    <template id="drawer-footer-choose-options">
      <button class="drawer-btn drawer-btn-primary drawer-btn-full" id="drawer-add-product-btn">
        Add To Cart
      </button>
    </template>
`;

