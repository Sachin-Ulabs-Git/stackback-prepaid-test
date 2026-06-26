## Pre Deleting landing metobject def

# List of all metaobject
{
  "data": {
    "metaobjectDefinitions": {
      "nodes": [
        {
          "id": "gid://shopify/MetaobjectDefinition/17275322664",
          "type": "app--270384562177--subscribe_plan_option",
          "name": "Subscription Plan Option",
          "metaobjectsCount": 26,
          "capabilities": {
            "publishable": {
              "enabled": true
            }
          }
        },
        {
          "id": "gid://shopify/MetaobjectDefinition/17275355432",
          "type": "app--270384562177--subscribe_plan",
          "name": "Subscription Plan",
          "metaobjectsCount": 10,
          "capabilities": {
            "publishable": {
              "enabled": true
            }
          }
        },
        {
          "id": "gid://shopify/MetaobjectDefinition/17275388200",
          "type": "app--270384562177--bundle",
          "name": "Bundle",
          "metaobjectsCount": 11,
          "capabilities": {
            "publishable": {
              "enabled": true
            }
          }
        },
        {
          "id": "gid://shopify/MetaobjectDefinition/17275420968",
          "type": "app--270384562177--portal_banner_slide",
          "name": "Portal Banner Slide",
          "metaobjectsCount": 3,
          "capabilities": {
            "publishable": {
              "enabled": true
            }
          }
        },
        {
          "id": "gid://shopify/MetaobjectDefinition/17275453736",
          "type": "app--270384562177--portal_modern",
          "name": "Portal Settings - Modern",
          "metaobjectsCount": 1,
          "capabilities": {
            "publishable": {
              "enabled": true
            }
          }
        },
        {
          "id": "gid://shopify/MetaobjectDefinition/17421795624",
          "type": "shopify--flavor",
          "name": "Flavor",
          "metaobjectsCount": 3,
          "capabilities": {
            "publishable": {
              "enabled": false
            }
          }
        },
        {
          "id": "gid://shopify/MetaobjectDefinition/18158092584",
          "type": "app--270384562177--landing_og_subscription",
          "name": "Landing - OG Subscription",
          "metaobjectsCount": 6,
          "capabilities": {
            "publishable": {
              "enabled": true
            }
          }
        },
        {
          "id": "gid://shopify/MetaobjectDefinition/18189025576",
          "type": "app--270384562177--landing_bundle_builder",
          "name": "Landing - Bundle Builder",
          "metaobjectsCount": 4,
          "capabilities": {
            "publishable": {
              "enabled": true
            }
          }
        }
      ]
    }
  },
  "extensions": {
    "cost": {
      "requestedQueryCost": 23,
      "actualQueryCost": 6,
      "throttleStatus": {
        "maximumAvailable": 4000,
        "currentlyAvailable": 3994,
        "restoreRate": 200
      }
    }
  }
}

# Bundle Builder Def

{
  "data": {
    "metaobjectDefinitionByType": {
      "id": "gid://shopify/MetaobjectDefinition/18189025576",
      "type": "app--270384562177--landing_bundle_builder",
      "name": "Landing - Bundle Builder",
      "fieldDefinitions": [
        {
          "key": "bundle_ref",
          "name": "Bundle",
          "type": {
            "name": "metaobject_reference"
          }
        }
      ],
      "capabilities": {
        "publishable": {
          "enabled": true
        }
      },
      "metaobjectsCount": 4
    }
  },
  "extensions": {
    "cost": {
      "requestedQueryCost": 5,
      "actualQueryCost": 5,
      "throttleStatus": {
        "maximumAvailable": 4000,
        "currentlyAvailable": 3995,
        "restoreRate": 200
      }
    }
  }
}

# OG Subscription def

{
  "data": {
    "metaobjectDefinitionByType": {
      "id": "gid://shopify/MetaobjectDefinition/18158092584",
      "type": "app--270384562177--landing_og_subscription",
      "name": "Landing - OG Subscription",
      "fieldDefinitions": [
        {
          "key": "product",
          "name": "Product",
          "type": {
            "name": "product_reference"
          }
        },
        {
          "key": "banner_one",
          "name": "Banner 1",
          "type": {
            "name": "metaobject_reference"
          }
        },
        {
          "key": "banner_two",
          "name": "Banner 2",
          "type": {
            "name": "metaobject_reference"
          }
        },
        {
          "key": "product_details",
          "name": "Product Details",
          "type": {
            "name": "json"
          }
        },
        {
          "key": "faq",
          "name": "FAQ",
          "type": {
            "name": "json"
          }
        }
      ],
      "capabilities": {
        "publishable": {
          "enabled": true
        }
      },
      "metaobjectsCount": 6
    }
  },
  "extensions": {
    "cost": {
      "requestedQueryCost": 5,
      "actualQueryCost": 5,
      "throttleStatus": {
        "maximumAvailable": 4000,
        "currentlyAvailable": 3995,
        "restoreRate": 200
      }
    }
  }
}


# Landing Bundle Builder Instances

{
  "data": {
    "metaobjects": {
      "nodes": [
        {
          "id": "gid://shopify/Metaobject/218310246696",
          "handle": "b1008-b1d0118a",
          "type": "app--270384562177--landing_bundle_builder",
          "updatedAt": "2026-04-16T14:53:48Z",
          "definition": {
            "id": "gid://shopify/MetaobjectDefinition/18189025576",
            "type": "app--270384562177--landing_bundle_builder"
          }
        },
        {
          "id": "gid://shopify/Metaobject/218323484968",
          "handle": "b1007-b1d0118a",
          "type": "app--270384562177--landing_bundle_builder",
          "updatedAt": "2026-04-16T17:09:12Z",
          "definition": {
            "id": "gid://shopify/MetaobjectDefinition/18189025576",
            "type": "app--270384562177--landing_bundle_builder"
          }
        },
        {
          "id": "gid://shopify/Metaobject/218323583272",
          "handle": "b1004-b1d0118a",
          "type": "app--270384562177--landing_bundle_builder",
          "updatedAt": "2026-04-16T17:10:30Z",
          "definition": {
            "id": "gid://shopify/MetaobjectDefinition/18189025576",
            "type": "app--270384562177--landing_bundle_builder"
          }
        },
        {
          "id": "gid://shopify/Metaobject/218691502376",
          "handle": "b1009-b1d0118a",
          "type": "app--270384562177--landing_bundle_builder",
          "updatedAt": "2026-04-19T21:35:02Z",
          "definition": {
            "id": "gid://shopify/MetaobjectDefinition/18189025576",
            "type": "app--270384562177--landing_bundle_builder"
          }
        }
      ],
      "pageInfo": {
        "hasNextPage": false,
        "endCursor": "eyJsYXN0X2lkIjoyMTg2OTE1MDIzNzYsImxhc3RfdmFsdWUiOiIyMTg2OTE1MDIzNzYifQ=="
      }
    }
  },
  "extensions": {
    "cost": {
      "requestedQueryCost": 16,
      "actualQueryCost": 4,
      "throttleStatus": {
        "maximumAvailable": 4000,
        "currentlyAvailable": 3996,
        "restoreRate": 200
      }
    }
  }
}

# OG subscription instances

{
  "data": {
    "metaobjects": {
      "nodes": [
        {
          "id": "gid://shopify/Metaobject/218020282664",
          "handle": "10182573490472-b1d0118a",
          "type": "app--270384562177--landing_og_subscription",
          "updatedAt": "2026-04-23T09:01:36Z",
          "definition": {
            "id": "gid://shopify/MetaobjectDefinition/18158092584",
            "type": "app--270384562177--landing_og_subscription"
          }
        },
        {
          "id": "gid://shopify/Metaobject/218146898216",
          "handle": "10182607110440-b1d0118a",
          "type": "app--270384562177--landing_og_subscription",
          "updatedAt": "2026-04-16T05:30:42Z",
          "definition": {
            "id": "gid://shopify/MetaobjectDefinition/18158092584",
            "type": "app--270384562177--landing_og_subscription"
          }
        },
        {
          "id": "gid://shopify/Metaobject/218168459560",
          "handle": "10182576046376-b1d0118a",
          "type": "app--270384562177--landing_og_subscription",
          "updatedAt": "2026-04-16T11:49:14Z",
          "definition": {
            "id": "gid://shopify/MetaobjectDefinition/18158092584",
            "type": "app--270384562177--landing_og_subscription"
          }
        },
        {
          "id": "gid://shopify/Metaobject/221727949096",
          "handle": "10274976235816-b1d0118a",
          "type": "app--270384562177--landing_og_subscription",
          "updatedAt": "2026-05-08T13:50:26Z",
          "definition": {
            "id": "gid://shopify/MetaobjectDefinition/18158092584",
            "type": "app--270384562177--landing_og_subscription"
          }
        },
        {
          "id": "gid://shopify/Metaobject/222231363880",
          "handle": "10182607569192-b1d0118a",
          "type": "app--270384562177--landing_og_subscription",
          "updatedAt": "2026-05-12T10:37:17Z",
          "definition": {
            "id": "gid://shopify/MetaobjectDefinition/18158092584",
            "type": "app--270384562177--landing_og_subscription"
          }
        },
        {
          "id": "gid://shopify/Metaobject/222231396648",
          "handle": "10182571262248-b1d0118a",
          "type": "app--270384562177--landing_og_subscription",
          "updatedAt": "2026-05-12T10:37:18Z",
          "definition": {
            "id": "gid://shopify/MetaobjectDefinition/18158092584",
            "type": "app--270384562177--landing_og_subscription"
          }
        }
      ],
      "pageInfo": {
        "hasNextPage": false,
        "endCursor": "eyJsYXN0X2lkIjoyMjIyMzEzOTY2NDgsImxhc3RfdmFsdWUiOiIyMjIyMzEzOTY2NDgifQ=="
      }
    }
  },
  "extensions": {
    "cost": {
      "requestedQueryCost": 16,
      "actualQueryCost": 4,
      "throttleStatus": {
        "maximumAvailable": 4000,
        "currentlyAvailable": 3996,
        "restoreRate": 200
      }
    }
  }
}

# Target By Handle Bundle

{
  "data": {
    "metaobjectByHandle": {
      "id": "gid://shopify/Metaobject/218310246696",
      "handle": "b1008-b1d0118a",
      "type": "app--270384562177--landing_bundle_builder",
      "updatedAt": "2026-04-16T14:53:48Z",
      "definition": {
        "id": "gid://shopify/MetaobjectDefinition/18189025576",
        "type": "app--270384562177--landing_bundle_builder"
      },
      "fields": [
        {
          "key": "bundle_ref",
          "value": "gid://shopify/Metaobject/198423773480",
          "type": "metaobject_reference"
        }
      ]
    }
  },
  "extensions": {
    "cost": {
      "requestedQueryCost": 3,
      "actualQueryCost": 3,
      "throttleStatus": {
        "maximumAvailable": 4000,
        "currentlyAvailable": 3997,
        "restoreRate": 200
      }
    }
  }
}

# Target by handle OG subscription

{
  "data": {
    "metaobjectByHandle": {
      "id": "gid://shopify/Metaobject/218020282664",
      "handle": "10182573490472-b1d0118a",
      "type": "app--270384562177--landing_og_subscription",
      "updatedAt": "2026-04-23T09:01:36Z",
      "definition": {
        "id": "gid://shopify/MetaobjectDefinition/18158092584",
        "type": "app--270384562177--landing_og_subscription"
      },
      "fields": [
        {
          "key": "product",
          "value": "gid://shopify/Product/10182573490472",
          "type": "product_reference"
        },
        {
          "key": "banner_one",
          "value": "gid://shopify/Metaobject/219169095976",
          "type": "metaobject_reference"
        },
        {
          "key": "banner_two",
          "value": null,
          "type": "metaobject_reference"
        },
        {
          "key": "product_details",
          "value": "[{\"order\":1,\"title\":\"How To Use\",\"content\":\"Mix 1 scoop with 200-250ml cold water or milk. Shake well for 20 seconds. Best consumed within 30 minutes post-workout or as a meal supplement.\"},{\"order\":2,\"title\":\"Nutrition Facts\",\"content\":\"Per scoop (33g): 25g protein, 1g fat, 2g carbs, 120 calories. Contains all essential amino acids including 5.5g BCAAs and 4g Glutamine per serving\"},{\"order\":3,\"title\":\"Ingredients\",\"content\":\"Whey Protein Isolate (90%), Cocoa Powder (chocolate variant), Natural Flavoring, Sunflower Lecithin, Stevia Extract, Salt. Manufactured in a facility that processes milk, soy, and eggs.\"}]",
          "type": "json"
        },
        {
          "key": "faq",
          "value": "[{\"order\":1,\"answer\":\"Pick a plan and pay for the whole duration upfront (prepaid) or per delivery (pay as you go). We deliver your chosen product on schedule. Modify, skip, or cancel anytime from your portal.\",\"question\":\"How Subscription Works\"},{\"order\":2,\"answer\":\"Yes\",\"question\":\"Is Shipping free for subscribers?\"},{\"order\":3,\"answer\":\"OINLNLNKNKLSCS\",\"question\":\"PIMPLE\"}]",
          "type": "json"
        }
      ]
    }
  },
  "extensions": {
    "cost": {
      "requestedQueryCost": 3,
      "actualQueryCost": 3,
      "throttleStatus": {
        "maximumAvailable": 4000,
        "currentlyAvailable": 3997,
        "restoreRate": 200
      }
    }
  }
}


# Target By Id Bundle

{
  "data": {
    "metaobject": {
      "id": "gid://shopify/Metaobject/218310246696",
      "handle": "b1008-b1d0118a",
      "type": "app--270384562177--landing_bundle_builder",
      "definition": {
        "id": "gid://shopify/MetaobjectDefinition/18189025576",
        "type": "app--270384562177--landing_bundle_builder"
      },
      "fields": [
        {
          "key": "bundle_ref",
          "value": "gid://shopify/Metaobject/198423773480"
        }
      ]
    }
  },
  "extensions": {
    "cost": {
      "requestedQueryCost": 3,
      "actualQueryCost": 3,
      "throttleStatus": {
        "maximumAvailable": 4000,
        "currentlyAvailable": 3997,
        "restoreRate": 200
      }
    }
  }
}

# Target By ID OG subscription

{
  "data": {
    "metaobject": {
      "id": "gid://shopify/Metaobject/218020282664",
      "handle": "10182573490472-b1d0118a",
      "type": "app--270384562177--landing_og_subscription",
      "definition": {
        "id": "gid://shopify/MetaobjectDefinition/18158092584",
        "type": "app--270384562177--landing_og_subscription"
      },
      "fields": [
        {
          "key": "product",
          "value": "gid://shopify/Product/10182573490472"
        },
        {
          "key": "banner_one",
          "value": "gid://shopify/Metaobject/219169095976"
        },
        {
          "key": "banner_two",
          "value": null
        },
        {
          "key": "product_details",
          "value": "[{\"order\":1,\"title\":\"How To Use\",\"content\":\"Mix 1 scoop with 200-250ml cold water or milk. Shake well for 20 seconds. Best consumed within 30 minutes post-workout or as a meal supplement.\"},{\"order\":2,\"title\":\"Nutrition Facts\",\"content\":\"Per scoop (33g): 25g protein, 1g fat, 2g carbs, 120 calories. Contains all essential amino acids including 5.5g BCAAs and 4g Glutamine per serving\"},{\"order\":3,\"title\":\"Ingredients\",\"content\":\"Whey Protein Isolate (90%), Cocoa Powder (chocolate variant), Natural Flavoring, Sunflower Lecithin, Stevia Extract, Salt. Manufactured in a facility that processes milk, soy, and eggs.\"}]"
        },
        {
          "key": "faq",
          "value": "[{\"order\":1,\"answer\":\"Pick a plan and pay for the whole duration upfront (prepaid) or per delivery (pay as you go). We deliver your chosen product on schedule. Modify, skip, or cancel anytime from your portal.\",\"question\":\"How Subscription Works\"},{\"order\":2,\"answer\":\"Yes\",\"question\":\"Is Shipping free for subscribers?\"},{\"order\":3,\"answer\":\"OINLNLNKNKLSCS\",\"question\":\"PIMPLE\"}]"
        }
      ]
    }
  },
  "extensions": {
    "cost": {
      "requestedQueryCost": 3,
      "actualQueryCost": 3,
      "throttleStatus": {
        "maximumAvailable": 4000,
        "currentlyAvailable": 3997,
        "restoreRate": 200
      }
    }
  }
}


# Upsert Bundle

{
  "data": {
    "metaobjectUpsert": {
      "metaobject": {
        "id": "gid://shopify/Metaobject/218310246696",
        "handle": "b1008-b1d0118a",
        "definition": {
          "id": "gid://shopify/MetaobjectDefinition/18189025576",
          "type": "app--270384562177--landing_bundle_builder"
        }
      },
      "userErrors": []
    }
  },
  "extensions": {
    "cost": {
      "requestedQueryCost": 11,
      "actualQueryCost": 11,
      "throttleStatus": {
        "maximumAvailable": 4000,
        "currentlyAvailable": 3989,
        "restoreRate": 200
      }
    }
  }
}


# Upsert OGB Subscription
{
  "data": {
    "metaobjectUpsert": {
      "metaobject": {
        "id": "gid://shopify/Metaobject/218020282664",
        "handle": "10182573490472-b1d0118a",
        "definition": {
          "id": "gid://shopify/MetaobjectDefinition/18158092584",
          "type": "app--270384562177--landing_og_subscription"
        }
      },
      "userErrors": []
    }
  },
  "extensions": {
    "cost": {
      "requestedQueryCost": 11,
      "actualQueryCost": 11,
      "throttleStatus": {
        "maximumAvailable": 4000,
        "currentlyAvailable": 3989,
        "restoreRate": 200
      }
    }
  }
}


## Post removing and adding back definitions

# List all metaobject definitions
{
  "data": {
    "metaobjectDefinitions": {
      "nodes": [
        {
          "id": "gid://shopify/MetaobjectDefinition/17275322664",
          "type": "app--270384562177--subscribe_plan_option",
          "name": "Subscription Plan Option",
          "metaobjectsCount": 26,
          "capabilities": {
            "publishable": {
              "enabled": true
            }
          }
        },
        {
          "id": "gid://shopify/MetaobjectDefinition/17275355432",
          "type": "app--270384562177--subscribe_plan",
          "name": "Subscription Plan",
          "metaobjectsCount": 10,
          "capabilities": {
            "publishable": {
              "enabled": true
            }
          }
        },
        {
          "id": "gid://shopify/MetaobjectDefinition/17275388200",
          "type": "app--270384562177--bundle",
          "name": "Bundle",
          "metaobjectsCount": 11,
          "capabilities": {
            "publishable": {
              "enabled": true
            }
          }
        },
        {
          "id": "gid://shopify/MetaobjectDefinition/17275420968",
          "type": "app--270384562177--portal_banner_slide",
          "name": "Portal Banner Slide",
          "metaobjectsCount": 3,
          "capabilities": {
            "publishable": {
              "enabled": true
            }
          }
        },
        {
          "id": "gid://shopify/MetaobjectDefinition/17275453736",
          "type": "app--270384562177--portal_modern",
          "name": "Portal Settings - Modern",
          "metaobjectsCount": 1,
          "capabilities": {
            "publishable": {
              "enabled": true
            }
          }
        },
        {
          "id": "gid://shopify/MetaobjectDefinition/17421795624",
          "type": "shopify--flavor",
          "name": "Flavor",
          "metaobjectsCount": 3,
          "capabilities": {
            "publishable": {
              "enabled": false
            }
          }
        },
        {
          "id": "gid://shopify/MetaobjectDefinition/19597164840",
          "type": "app--270384562177--landing_og_subscription",
          "name": "Landing - OG Subscription",
          "metaobjectsCount": 6,
          "capabilities": {
            "publishable": {
              "enabled": true
            }
          }
        },
        {
          "id": "gid://shopify/MetaobjectDefinition/19597197608",
          "type": "app--270384562177--landing_bundle_builder",
          "name": "Landing - Bundle Builder",
          "metaobjectsCount": 4,
          "capabilities": {
            "publishable": {
              "enabled": true
            }
          }
        }
      ]
    }
  },
  "extensions": {
    "cost": {
      "requestedQueryCost": 23,
      "actualQueryCost": 6,
      "throttleStatus": {
        "maximumAvailable": 4000,
        "currentlyAvailable": 3994,
        "restoreRate": 200
      }
    }
  }
}


# Def by type bundle

{
  "data": {
    "metaobjectDefinitionByType": {
      "id": "gid://shopify/MetaobjectDefinition/19597197608",
      "type": "app--270384562177--landing_bundle_builder",
      "name": "Landing - Bundle Builder",
      "fieldDefinitions": [
        {
          "key": "bundle_ref",
          "name": "Bundle",
          "type": {
            "name": "metaobject_reference"
          }
        }
      ],
      "capabilities": {
        "publishable": {
          "enabled": true
        }
      },
      "metaobjectsCount": 4
    }
  },
  "extensions": {
    "cost": {
      "requestedQueryCost": 5,
      "actualQueryCost": 5,
      "throttleStatus": {
        "maximumAvailable": 4000,
        "currentlyAvailable": 3995,
        "restoreRate": 200
      }
    }
  }
}


# Def by type OG Subscription
{
  "data": {
    "metaobjectDefinitionByType": {
      "id": "gid://shopify/MetaobjectDefinition/19597164840",
      "type": "app--270384562177--landing_og_subscription",
      "name": "Landing - OG Subscription",
      "fieldDefinitions": [
        {
          "key": "product",
          "name": "Product",
          "type": {
            "name": "product_reference"
          }
        },
        {
          "key": "banner_one",
          "name": "Banner 1",
          "type": {
            "name": "metaobject_reference"
          }
        },
        {
          "key": "banner_two",
          "name": "Banner 2",
          "type": {
            "name": "metaobject_reference"
          }
        },
        {
          "key": "product_details",
          "name": "Product Details",
          "type": {
            "name": "json"
          }
        },
        {
          "key": "faq",
          "name": "FAQ",
          "type": {
            "name": "json"
          }
        }
      ],
      "capabilities": {
        "publishable": {
          "enabled": true
        }
      },
      "metaobjectsCount": 6
    }
  },
  "extensions": {
    "cost": {
      "requestedQueryCost": 5,
      "actualQueryCost": 5,
      "throttleStatus": {
        "maximumAvailable": 4000,
        "currentlyAvailable": 3995,
        "restoreRate": 200
      }
    }
  }
}

# Bundle Instances

{
  "data": {
    "metaobjects": {
      "nodes": [],
      "pageInfo": {
        "hasNextPage": false,
        "endCursor": null
      }
    }
  },
  "extensions": {
    "cost": {
      "requestedQueryCost": 16,
      "actualQueryCost": 9,
      "throttleStatus": {
        "maximumAvailable": 4000,
        "currentlyAvailable": 3991,
        "restoreRate": 200
      }
    }
  }
}

# OG Subscription Instances

{
  "data": {
    "metaobjects": {
      "nodes": [],
      "pageInfo": {
        "hasNextPage": false,
        "endCursor": null
      }
    }
  },
  "extensions": {
    "cost": {
      "requestedQueryCost": 16,
      "actualQueryCost": 9,
      "throttleStatus": {
        "maximumAvailable": 4000,
        "currentlyAvailable": 3991,
        "restoreRate": 200
      }
    }
  }
}

# Target by type and handle bundle

{
  "data": {
    "metaobjectByHandle": null
  },
  "extensions": {
    "cost": {
      "requestedQueryCost": 3,
      "actualQueryCost": 1,
      "throttleStatus": {
        "maximumAvailable": 4000,
        "currentlyAvailable": 3999,
        "restoreRate": 200
      }
    }
  }
}

# Target by type handle og Subscription

{
  "data": {
    "metaobjectByHandle": null
  },
  "extensions": {
    "cost": {
      "requestedQueryCost": 3,
      "actualQueryCost": 1,
      "throttleStatus": {
        "maximumAvailable": 4000,
        "currentlyAvailable": 3999,
        "restoreRate": 200
      }
    }
  }
}

# Target by ID Bundle
{
  "data": {
    "metaobject": null
  },
  "extensions": {
    "cost": {
      "requestedQueryCost": 3,
      "actualQueryCost": 1,
      "throttleStatus": {
        "maximumAvailable": 4000,
        "currentlyAvailable": 3999,
        "restoreRate": 200
      }
    }
  }
}

# Target by id og subscription
{
  "data": {
    "metaobject": null
  },
  "extensions": {
    "cost": {
      "requestedQueryCost": 3,
      "actualQueryCost": 1,
      "throttleStatus": {
        "maximumAvailable": 4000,
        "currentlyAvailable": 3999,
        "restoreRate": 200
      }
    }
  }
}

# Upsert bundle

{
  "data": {
    "metaobjectUpsert": {
      "metaobject": null,
      "userErrors": [
        {
          "field": [
            "handle",
            "type"
          ],
          "message": "No metaobject definition exists for type \"app--270384562177--landing_bundle_builder\"",
          "code": "UNDEFINED_OBJECT_TYPE"
        }
      ]
    }
  },
  "extensions": {
    "cost": {
      "requestedQueryCost": 11,
      "actualQueryCost": 10,
      "throttleStatus": {
        "maximumAvailable": 4000,
        "currentlyAvailable": 3990,
        "restoreRate": 200
      }
    }
  }
}