### Problem Statement

In a specific Tiered pricing bundle if i add it from Bundle builder landing page, this is happening, duaration is not being picked up, pricing is wrong and timeline doesnt get products, if I add it via purchanse Option widget it works, I am pasting relevant data from both widgets

## Bundle Builder page



Cart transform Input


      {
  "presentmentCurrencyRate": "1.0",
  "cart": {
    "lines": [
      {
        "id": "gid:\/\/shopify\/CartLine\/a4ee7ca8-8bd5-4603-bd4e-346ebb293d19",
        "sb": {
          "value": "{\"po\":\"bundle\",\"mc\":1008,\"pbv\":1,\"pt\":\"subscription\",\"oc\":\"1019\",\"pay\":\"prepaid\"}"
        },
        "sbShip": {
          "value": "{\"svc\":\"Mumbai\",\"ppd\":\"7000\"}"
        },
        "sbEdit": null,
        "selectedProducts": {
          "value": "{\"51531148001576\":[2,136,\"A2 HIGH PROTEIN PANEER\",\"200 GMS\"],\"51531207999784\":[1,1784.15,\"A2 DESI COW GHEE (BILONA METHOD) - SINGLE SUBSCRIPTION\",\"500 ML x 2\"]}"
        },
        "cost": {
          "amountPerQuantity": {
            "currencyCode": "INR"
          }
        },
        "merchandise": {
          "id": "gid:\/\/shopify\/ProductVariant\/51531148001576",
          "plansConfig": {
            "value": "{\"po\":{\"v\":2,\"B\":{\"1008\":{\"t\":\"M&M Bundle - Tiered\",\"bt\":\"mix_and_match\",\"bc\":{\"pt\":\"tiered\",\"mn\":2,\"mx\":10},\"o\":[{\"oc\":1019,\"pf\":{\"u\":\"mins\",\"v\":25},\"d\":{\"t\":\"percentage\",\"v\":10}},{\"oc\":1020,\"pf\":{\"u\":\"months\",\"v\":8},\"pd\":14,\"d\":{\"t\":\"percentage\",\"v\":15}}]}},\"S\":{\"1001\":{\"o\":[{\"oc\":1005,\"pt\":true,\"pf\":{\"u\":\"months\",\"v\":1},\"d\":{\"t\":\"percentage\",\"v\":15}}]}}}}"
          }
        }
      }
    ]
  },
  "shop": {
    "futureDeliveriesProduct": {
      "value": "gid:\/\/shopify\/ProductVariant\/51531207803176"
    }
  }
}


Cart trasform Output


      {
  "presentmentCurrencyRate": "1.0",
  "cart": {
    "lines": [
      {
        "id": "gid:\/\/shopify\/CartLine\/a4ee7ca8-8bd5-4603-bd4e-346ebb293d19",
        "sb": {
          "value": "{\"po\":\"bundle\",\"mc\":1008,\"pbv\":1,\"pt\":\"subscription\",\"oc\":\"1019\",\"pay\":\"prepaid\"}"
        },
        "sbShip": {
          "value": "{\"svc\":\"Mumbai\",\"ppd\":\"7000\"}"
        },
        "sbEdit": null,
        "selectedProducts": {
          "value": "{\"51531148001576\":[2,136,\"A2 HIGH PROTEIN PANEER\",\"200 GMS\"],\"51531207999784\":[1,1784.15,\"A2 DESI COW GHEE (BILONA METHOD) - SINGLE SUBSCRIPTION\",\"500 ML x 2\"]}"
        },
        "cost": {
          "amountPerQuantity": {
            "currencyCode": "INR"
          }
        },
        "merchandise": {
          "id": "gid:\/\/shopify\/ProductVariant\/51531148001576",
          "plansConfig": {
            "value": "{\"po\":{\"v\":2,\"B\":{\"1008\":{\"t\":\"M&M Bundle - Tiered\",\"bt\":\"mix_and_match\",\"bc\":{\"pt\":\"tiered\",\"mn\":2,\"mx\":10},\"o\":[{\"oc\":1019,\"pf\":{\"u\":\"mins\",\"v\":25},\"d\":{\"t\":\"percentage\",\"v\":10}},{\"oc\":1020,\"pf\":{\"u\":\"months\",\"v\":8},\"pd\":14,\"d\":{\"t\":\"percentage\",\"v\":15}}]}},\"S\":{\"1001\":{\"o\":[{\"oc\":1005,\"pt\":true,\"pf\":{\"u\":\"months\",\"v\":1},\"d\":{\"t\":\"percentage\",\"v\":15}}]}}}}"
          }
        }
      }
    ]
  },
  "shop": {
    "futureDeliveriesProduct": {
      "value": "gid:\/\/shopify\/ProductVariant\/51531207803176"
    }
  }
}


Timeline

[null,{"payment_method":"prepaid","products":[],"plan_option_code":"1019","taxAmount":0,"shippingCost":70,"taxRate":0,"taxesIncluded":true,"currency":"INR","subtotalAmount":0,"totalAmount":70,"taxTitles":["IGST"],"shippingTitles":["Mumbai"],"bundle_code":"1008","bundle_type":"mix_and_match","bundle_config":{"tiers":[{"max":2,"min":1,"price":49,"min_quantity":"2","discount_type":"percentage","discount_value":"15"},{"max":4,"min":3,"price":89,"min_quantity":"5","discount_type":"percentage","discount_value":"20"},{"max":5,"min":5,"price":119,"min_quantity":"7","discount_type":"percentage","discount_value":"25"}],"max_products":10,"min_products":2,"pricing_type":"tiered","static_price":null,"percentage_off":null},"datetime":"2026-04-26T12:53:44+05:30","deliveryNumber":1,"status":0,"orderName":"","freebieIds":[],"first_payment":true}]



### Purchase option widget drawer

Cart transform Input


      {
  "presentmentCurrencyRate": "1.0",
  "cart": {
    "lines": [
      {
        "id": "gid:\/\/shopify\/CartLine\/df62a9ef-b7f1-4291-b34a-c49471231656",
        "sb": {
          "value": "{\"po\":\"bundle\",\"mc\":1008,\"pbv\":1,\"pt\":\"subscription\",\"oc\":\"1019\",\"pay\":\"prepaid\",\"cd\":\"6\"}"
        },
        "sbShip": {
          "value": "{\"svc\":\"Mumbai\",\"ppd\":\"7000\",\"tincl\":\"1\"}"
        },
        "sbEdit": null,
        "selectedProducts": {
          "value": "{\"gid:\/\/shopify\/ProductVariant\/51531150983464\":[2,559.2,\"A2 DESI COW GHEE (BILONA METHOD)\",\"250 ML\"],\"gid:\/\/shopify\/ProductVariant\/51531155112232\":[2,1680,\"24k GOLD ACACIA HONEY\",\"200 GMS\"],\"gid:\/\/shopify\/ProductVariant\/51531151016232\":[2,1080,\"A2 DESI COW GHEE (BILONA METHOD)\",\"500 ML\"]}"
        },
        "cost": {
          "amountPerQuantity": {
            "currencyCode": "INR"
          }
        },
        "merchandise": {
          "id": "gid:\/\/shopify\/ProductVariant\/51531150983464",
          "plansConfig": {
            "value": "{\"po\":{\"v\":2,\"B\":{\"1001\":{\"t\":\"Fixed Bundle - Sum of Products\",\"bt\":\"fixed\",\"bc\":{\"pt\":\"sum_of_products\"},\"o\":[{\"oc\":1015,\"pf\":{\"u\":\"months\",\"v\":1},\"pd\":6,\"d\":{\"t\":\"percentage\",\"v\":10}}]},\"1002\":{\"t\":\"Fixed Bundle - Static Price\",\"bt\":\"fixed\",\"bc\":{\"pt\":\"static\"},\"o\":[{\"oc\":1014,\"pf\":{\"u\":\"months\",\"v\":1},\"pd\":4}]},\"1003\":{\"t\":\"Fixed Bundle - Buy X Get Y\",\"bt\":\"fixed\",\"bc\":{\"pt\":\"buy_x_get_y\"},\"o\":[{\"oc\":1016,\"pf\":{\"u\":\"months\",\"v\":1},\"pd\":6}]},\"1004\":{\"t\":\"Fixed Bundle - Percentage Off\",\"bt\":\"fixed\",\"bc\":{\"pt\":\"percentage_off\"},\"o\":[{\"oc\":1012,\"pf\":{\"u\":\"weeks\",\"v\":2},\"pd\":8,\"d\":{\"t\":\"percentage\",\"v\":15}}]},\"1005\":{\"t\":\"M&M Bundle - Sum of Products\",\"bt\":\"mix_and_match\",\"bc\":{\"pt\":\"sum_of_products\",\"mn\":2,\"mx\":4},\"o\":[{\"oc\":1011,\"pf\":{\"u\":\"months\",\"v\":1},\"pd\":6,\"d\":{\"t\":\"percentage\",\"v\":15}}]},\"1006\":{\"t\":\"M&M Bundle - Static Price\",\"bt\":\"mix_and_match\",\"bc\":{\"pt\":\"static\",\"mn\":2,\"mx\":5},\"o\":[{\"oc\":1010,\"pf\":{\"u\":\"months\",\"v\":1},\"pd\":4}]},\"1007\":{\"t\":\"M&M Bundle - Percentage Off\",\"bt\":\"mix_and_match\",\"bc\":{\"pt\":\"percentage_off\",\"mn\":1,\"mx\":7},\"o\":[{\"oc\":1017,\"pf\":{\"u\":\"mins\",\"v\":25},\"d\":{\"t\":\"percentage\",\"v\":10}},{\"oc\":1018,\"pf\":{\"u\":\"mins\",\"v\":30},\"pd\":10,\"d\":{\"t\":\"percentage\",\"v\":15}}]},\"1008\":{\"t\":\"M&M Bundle - Tiered\",\"bt\":\"mix_and_match\",\"bc\":{\"pt\":\"tiered\",\"mn\":2,\"mx\":10},\"o\":[{\"oc\":1019,\"pf\":{\"u\":\"mins\",\"v\":25},\"d\":{\"t\":\"percentage\",\"v\":10}},{\"oc\":1020,\"pf\":{\"u\":\"months\",\"v\":8},\"pd\":14,\"d\":{\"t\":\"percentage\",\"v\":15}}]},\"1009\":{\"t\":\"PA--Pa-para\",\"bt\":\"mix_and_match\",\"bc\":{\"pt\":\"sum_of_products\",\"mn\":1,\"mx\":11},\"o\":[{\"oc\":1021,\"pf\":{\"u\":\"months\",\"v\":1},\"pd\":5,\"d\":{\"t\":\"percentage\",\"v\":10}},{\"oc\":1022,\"pf\":{\"u\":\"months\",\"v\":5},\"pd\":12}]}},\"S\":{\"1001\":{\"o\":[{\"oc\":1005,\"pt\":true,\"pf\":{\"u\":\"months\",\"v\":1},\"d\":{\"t\":\"percentage\",\"v\":15}}]}}}}"
          }
        }
      }
    ]
  },
  "shop": {
    "futureDeliveriesProduct": {
      "value": "gid:\/\/shopify\/ProductVariant\/51531207803176"
    }
  }
}


Cart Transform Output


      {
  "operations": [
    {
      "lineExpand": {
        "cartLineId": "gid:\/\/shopify\/CartLine\/df62a9ef-b7f1-4291-b34a-c49471231656",
        "title": "M&M Bundle - Tiered",
        "expandedCartItems": [
          {
            "merchandiseId": "gid:\/\/shopify\/ProductVariant\/51531207803176",
            "quantity": 6,
            "price": {
              "adjustment": {
                "fixedPricePerUnit": {
                  "amount": "6044.56"
                }
              }
            },
            "attributes": [
              {
                "key": "_sb_subscription",
                "value": "true"
              },
              {
                "key": "_payment_method",
                "value": "prepaid"
              },
              {
                "key": "_bundle_code",
                "value": "1008"
              },
              {
                "key": "_bundle_plan_option",
                "value": "1019"
              },
              {
                "key": "_bundle_duration",
                "value": "6"
              },
              {
                "key": "_selected_products",
                "value": "{\"gid:\/\/shopify\/ProductVariant\/51531150983464\":[2,559.2,\"A2 DESI COW GHEE (BILONA METHOD)\",\"250 ML\"],\"gid:\/\/shopify\/ProductVariant\/51531155112232\":[2,1680,\"24k GOLD ACACIA HONEY\",\"200 GMS\"],\"gid:\/\/shopify\/ProductVariant\/51531151016232\":[2,1080,\"A2 DESI COW GHEE (BILONA METHOD)\",\"500 ML\"]}"
              },
              {
                "key": "Info",
                "value": "Every 25 mins for 6 deliveries"
              },
              {
                "key": "_sb_plan_title",
                "value": "M&M Bundle - Tiered"
              },
              {
                "key": "Contains",
                "value": "6 products"
              },
              {
                "key": "  A2 DESI COW GHEE (BILONA METHOD) - 250 ML",
                "value": "× 2 = INR 1006.56"
              },
              {
                "key": "  24k GOLD ACACIA HONEY - 200 GMS",
                "value": "× 2 = INR 3024.00"
              },
              {
                "key": "  A2 DESI COW GHEE (BILONA METHOD) - 500 ML",
                "value": "× 2 = INR 1944.00"
              },
              {
                "key": "_sb_shipping_per_delivery",
                "value": "7000"
              },
              {
                "key": "Includes Shipping per delivery",
                "value": "INR 70.00"
              },
              {
                "key": "_sb_shipping_service",
                "value": "Mumbai"
              }
            ]
          }
        ]
      }
    }
  ]
}


Timeline

[null,{"payment_method":"prepaid","products":[{"variantId":"gid://shopify/ProductVariant/51531155112232","productId":"gid://shopify/Product/10182576046376","productTitle":"24k GOLD ACACIA HONEY","originalPrice":2100,"price":1512,"quantity":2,"taxable":true,"taxLines":[]},{"variantId":"gid://shopify/ProductVariant/51531150983464","productId":"gid://shopify/Product/10182573490472","productTitle":"A2 DESI COW GHEE (BILONA METHOD)","originalPrice":699,"price":503.28,"quantity":2,"taxable":true,"taxLines":[]},{"variantId":"gid://shopify/ProductVariant/51531151016232","productId":"gid://shopify/Product/10182573490472","productTitle":"A2 DESI COW GHEE (BILONA METHOD)","originalPrice":1350,"price":972,"quantity":2,"taxable":true,"taxLines":[]}],"plan_option_code":"1019","taxAmount":0,"shippingCost":70,"taxRate":0,"taxesIncluded":true,"currency":"INR","subtotalAmount":5974.5599999999995,"totalAmount":6044.5599999999995,"taxTitles":["IGST"],"shippingTitles":["Mumbai"],"bundle_code":"1008","bundle_type":"mix_and_match","bundle_config":{"tiers":[{"max":2,"min":1,"price":49,"min_quantity":"2","discount_type":"percentage","discount_value":"15"},{"max":4,"min":3,"price":89,"min_quantity":"5","discount_type":"percentage","discount_value":"20"},{"max":5,"min":5,"price":119,"min_quantity":"7","discount_type":"percentage","discount_value":"25"}],"max_products":10,"min_products":2,"pricing_type":"tiered","static_price":null,"percentage_off":null},"datetime":"2026-04-26T12:59:52+05:30","deliveryNumber":1,"status":1,"orderName":"#1251","freebieIds":[],"first_payment":true,"jobId":"zwigato-5.myshopify.com-delivery-bun-10044-1","orderNumber":"gid://shopify/Order/7426302804264","processedAt":"2026-04-26T07:30:10.723Z","orderInfo":{"totalAmount":6044.5599999999995,"lineItemsCount":3,"hasFreebies":false,"hasAdditionalProducts":false,"mainProductQuantity":3},"finalOrderSummary":{"mainProductIncluded":true,"freebiesIncluded":0,"additionalProductsIncluded":0,"totalOrderValue":6044.5599999999995}},{"payment_method":"prepaid","products":[{"variantId":"gid://shopify/ProductVariant/51531155112232","productId":"gid://shopify/Product/10182576046376","productTitle":"24k GOLD ACACIA HONEY","originalPrice":2100,"price":1512,"quantity":2,"taxable":true,"taxLines":[]},{"variantId":"gid://shopify/ProductVariant/51531150983464","productId":"gid://shopify/Product/10182573490472","productTitle":"A2 DESI COW GHEE (BILONA METHOD)","originalPrice":699,"price":503.28,"quantity":2,"taxable":true,"taxLines":[]},{"variantId":"gid://shopify/ProductVariant/51531151016232","productId":"gid://shopify/Product/10182573490472","productTitle":"A2 DESI COW GHEE (BILONA METHOD)","originalPrice":1350,"price":972,"quantity":2,"taxable":true,"taxLines":[]}],"plan_option_code":"1019","taxAmount":0,"shippingCost":70,"taxRate":0,"taxesIncluded":true,"currency":"INR","subtotalAmount":5974.5599999999995,"totalAmount":6044.5599999999995,"taxTitles":["IGST"],"shippingTitles":["Mumbai"],"bundle_code":"1008","bundle_type":"mix_and_match","bundle_config":{"tiers":[{"max":2,"min":1,"price":49,"min_quantity":"2","discount_type":"percentage","discount_value":"15"},{"max":4,"min":3,"price":89,"min_quantity":"5","discount_type":"percentage","discount_value":"20"},{"max":5,"min":5,"price":119,"min_quantity":"7","discount_type":"percentage","discount_value":"25"}],"max_products":10,"min_products":2,"pricing_type":"tiered","static_price":null,"percentage_off":null},"datetime":"2026-04-26T07:55:02.976Z","deliveryNumber":2,"status":0,"orderName":"","freebieIds":[],"first_payment":true,"jobId":"zwigato-5.myshopify.com-delivery-bun-10044-2"},{"payment_method":"prepaid","products":[{"variantId":"gid://shopify/ProductVariant/51531155112232","productId":"gid://shopify/Product/10182576046376","productTitle":"24k GOLD ACACIA HONEY","originalPrice":2100,"price":1512,"quantity":2,"taxable":true,"taxLines":[]},{"variantId":"gid://shopify/ProductVariant/51531150983464","productId":"gid://shopify/Product/10182573490472","productTitle":"A2 DESI COW GHEE (BILONA METHOD)","originalPrice":699,"price":503.28,"quantity":2,"taxable":true,"taxLines":[]},{"variantId":"gid://shopify/ProductVariant/51531151016232","productId":"gid://shopify/Product/10182573490472","productTitle":"A2 DESI COW GHEE (BILONA METHOD)","originalPrice":1350,"price":972,"quantity":2,"taxable":true,"taxLines":[]}],"plan_option_code":"1019","taxAmount":0,"shippingCost":70,"taxRate":0,"taxesIncluded":true,"currency":"INR","subtotalAmount":5974.5599999999995,"totalAmount":6044.5599999999995,"taxTitles":["IGST"],"shippingTitles":["Mumbai"],"bundle_code":"1008","bundle_type":"mix_and_match","bundle_config":{"tiers":[{"max":2,"min":1,"price":49,"min_quantity":"2","discount_type":"percentage","discount_value":"15"},{"max":4,"min":3,"price":89,"min_quantity":"5","discount_type":"percentage","discount_value":"20"},{"max":5,"min":5,"price":119,"min_quantity":"7","discount_type":"percentage","discount_value":"25"}],"max_products":10,"min_products":2,"pricing_type":"tiered","static_price":null,"percentage_off":null},"datetime":"2026-04-26T08:20:02.976Z","deliveryNumber":3,"status":0,"orderName":"","freebieIds":[],"first_payment":true,"jobId":"zwigato-5.myshopify.com-delivery-bun-10044-3"},{"payment_method":"prepaid","products":[{"variantId":"gid://shopify/ProductVariant/51531155112232","productId":"gid://shopify/Product/10182576046376","productTitle":"24k GOLD ACACIA HONEY","originalPrice":2100,"price":1512,"quantity":2,"taxable":true,"taxLines":[]},{"variantId":"gid://shopify/ProductVariant/51531150983464","productId":"gid://shopify/Product/10182573490472","productTitle":"A2 DESI COW GHEE (BILONA METHOD)","originalPrice":699,"price":503.28,"quantity":2,"taxable":true,"taxLines":[]},{"variantId":"gid://shopify/ProductVariant/51531151016232","productId":"gid://shopify/Product/10182573490472","productTitle":"A2 DESI COW GHEE (BILONA METHOD)","originalPrice":1350,"price":972,"quantity":2,"taxable":true,"taxLines":[]}],"plan_option_code":"1019","taxAmount":0,"shippingCost":70,"taxRate":0,"taxesIncluded":true,"currency":"INR","subtotalAmount":5974.5599999999995,"totalAmount":6044.5599999999995,"taxTitles":["IGST"],"shippingTitles":["Mumbai"],"bundle_code":"1008","bundle_type":"mix_and_match","bundle_config":{"tiers":[{"max":2,"min":1,"price":49,"min_quantity":"2","discount_type":"percentage","discount_value":"15"},{"max":4,"min":3,"price":89,"min_quantity":"5","discount_type":"percentage","discount_value":"20"},{"max":5,"min":5,"price":119,"min_quantity":"7","discount_type":"percentage","discount_value":"25"}],"max_products":10,"min_products":2,"pricing_type":"tiered","static_price":null,"percentage_off":null},"datetime":"2026-04-26T08:45:02.976Z","deliveryNumber":4,"status":0,"orderName":"","freebieIds":[],"first_payment":true,"jobId":"zwigato-5.myshopify.com-delivery-bun-10044-4"},{"payment_method":"prepaid","products":[{"variantId":"gid://shopify/ProductVariant/51531155112232","productId":"gid://shopify/Product/10182576046376","productTitle":"24k GOLD ACACIA HONEY","originalPrice":2100,"price":1512,"quantity":2,"taxable":true,"taxLines":[]},{"variantId":"gid://shopify/ProductVariant/51531150983464","productId":"gid://shopify/Product/10182573490472","productTitle":"A2 DESI COW GHEE (BILONA METHOD)","originalPrice":699,"price":503.28,"quantity":2,"taxable":true,"taxLines":[]},{"variantId":"gid://shopify/ProductVariant/51531151016232","productId":"gid://shopify/Product/10182573490472","productTitle":"A2 DESI COW GHEE (BILONA METHOD)","originalPrice":1350,"price":972,"quantity":2,"taxable":true,"taxLines":[]}],"plan_option_code":"1019","taxAmount":0,"shippingCost":70,"taxRate":0,"taxesIncluded":true,"currency":"INR","subtotalAmount":5974.5599999999995,"totalAmount":6044.5599999999995,"taxTitles":["IGST"],"shippingTitles":["Mumbai"],"bundle_code":"1008","bundle_type":"mix_and_match","bundle_config":{"tiers":[{"max":2,"min":1,"price":49,"min_quantity":"2","discount_type":"percentage","discount_value":"15"},{"max":4,"min":3,"price":89,"min_quantity":"5","discount_type":"percentage","discount_value":"20"},{"max":5,"min":5,"price":119,"min_quantity":"7","discount_type":"percentage","discount_value":"25"}],"max_products":10,"min_products":2,"pricing_type":"tiered","static_price":null,"percentage_off":null},"datetime":"2026-04-26T09:10:02.976Z","deliveryNumber":5,"status":0,"orderName":"","freebieIds":[],"first_payment":true,"jobId":"zwigato-5.myshopify.com-delivery-bun-10044-5"},{"payment_method":"prepaid","products":[{"variantId":"gid://shopify/ProductVariant/51531155112232","productId":"gid://shopify/Product/10182576046376","productTitle":"24k GOLD ACACIA HONEY","originalPrice":2100,"price":1512,"quantity":2,"taxable":true,"taxLines":[]},{"variantId":"gid://shopify/ProductVariant/51531150983464","productId":"gid://shopify/Product/10182573490472","productTitle":"A2 DESI COW GHEE (BILONA METHOD)","originalPrice":699,"price":503.28,"quantity":2,"taxable":true,"taxLines":[]},{"variantId":"gid://shopify/ProductVariant/51531151016232","productId":"gid://shopify/Product/10182573490472","productTitle":"A2 DESI COW GHEE (BILONA METHOD)","originalPrice":1350,"price":972,"quantity":2,"taxable":true,"taxLines":[]}],"plan_option_code":"1019","taxAmount":0,"shippingCost":70,"taxRate":0,"taxesIncluded":true,"currency":"INR","subtotalAmount":5974.5599999999995,"totalAmount":6044.5599999999995,"taxTitles":["IGST"],"shippingTitles":["Mumbai"],"bundle_code":"1008","bundle_type":"mix_and_match","bundle_config":{"tiers":[{"max":2,"min":1,"price":49,"min_quantity":"2","discount_type":"percentage","discount_value":"15"},{"max":4,"min":3,"price":89,"min_quantity":"5","discount_type":"percentage","discount_value":"20"},{"max":5,"min":5,"price":119,"min_quantity":"7","discount_type":"percentage","discount_value":"25"}],"max_products":10,"min_products":2,"pricing_type":"tiered","static_price":null,"percentage_off":null},"datetime":"2026-04-26T09:35:02.976Z","deliveryNumber":6,"status":0,"orderName":"","freebieIds":[],"first_payment":true,"jobId":"zwigato-5.myshopify.com-delivery-bun-10044-6"}]